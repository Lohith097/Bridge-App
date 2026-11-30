// Wires the mic to the state machine: tap -> recognise (final results only) -> parse -> dispatch -> orchestrator runs effects.
//
//   const voice = createVoiceController({ orchestrator, recognizer, speaker, tones, getSettings, timers });
//   voice.tapMic()            mic button: ALWAYS resets failures, leaves tap-only mode and starts listening right away
//   voice.press(event)        a button tap: dispatches the event and turns voice back on
//   voice.setHandsFree(bool)  always-listening mode
//   voice.getSnapshot() / voice.subscribe(fn)   { mic, heard, slotPrompt, banner, buttonsOnly, handsFree, language, supported }
//        heard      = { text (raw, exactly what Chrome returned), alternatives: [raw strings], confidence, interim? }
//        slotPrompt = { intent, role, number, question } while Bridge waits for "Which operator? Say 1 to 4" (the UI shows 1-4 buttons)
//   voice.destroy()
//
// Rules this file enforces:
//   * Bridge never listens while it is speaking, and waits ~250 ms after speech ends so "Yes" is not clipped.
//   * During CONFIRMING the mic is kept open (restarted on no-speech / end) until the 8 s timer decides; silence = NO only then.
//   * "call operator" with no number is held for a short grace window so a late "one" can complete it.
//   * Hands-free: restarts on end, pauses while speaking, ignores low-confidence or long casual speech.
//   * While a slot question is open, any 1-4 (digit, word or sound-alike) is accepted at once: it bypasses the hands-free gate
//     and a stable interim result (300 ms unchanged) is accepted without waiting for isFinal.
//   * Bridge's own speech picked up by the mic ("If no answer I will try...") is ignored.

import { STATES as S, EVENTS as E, INTENTS as I } from '../core/states.js';
import { parseAlternatives, contextFromSnapshot, normalize } from './commandParser.js';
import { initialFallback, recordFailure, recordSuccess, classifyError, languageFor, BANNERS } from './fallback.js';

export const LISTEN_DELAY_MS = 250; // after speech ends, before the mic opens
export const RESTART_DELAY_MS = 250; // between keep-alive restarts
export const HANDS_FREE_RESTART_MS = 400;
export const GRACE_MS = 800; // wait for the number after "call operator"
export const GRACE_MAX_MS = 3000;
export const HANDS_FREE_MIN_SCORE = 0.85;
export const HANDS_FREE_MAX_WORDS = 6;
export const STABLE_INTERIM_MS = 300; // slot prompts only
const FOLLOWUP_TTL_MS = 15000;

const BLOCKED_SPEECH = {
  'need-two-calls': 'Nothing to merge. Call a second person first.',
  'nothing-to-hold': 'Nothing to hold.',
  'nothing-on-hold': 'Nothing is on hold.',
  'no-one-on-line': 'No one is on the line.',
  'finish-logging': 'Finish logging first. Say skip to skip.',
  'nothing-to-retry': 'Nothing to retry.',
  // Stray yes/no, feeder words outside logging, nothing-to-cancel: stay quiet.
};

const defaultTimers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h), now: () => Date.now() };

export function createVoiceController({
  orchestrator, recognizer, speaker, tones,
  getSettings = () => ({ language: 'en-IN', handsFree: false }),
  timers = defaultTimers,
}) {
  const now = () => (timers.now ? timers.now() : Date.now());
  let fb = initialFallback();
  let handsFree = !!getSettings().handsFree;
  let followUp = null;
  let followUpTimer = null;
  let followUpQuestion = '';
  let stable = null; // { text, timer } for a stable interim during a slot prompt
  let pendingListen = null; // { auto, immediate, quiet } while waiting for the speaker to finish
  let autoStarted = false;
  let quietNext = false;
  let suppressRestart = false;
  let listening = false;
  let speaking = speaker.isSpeaking();
  let heard = null;
  let banner = null;
  let forcedButtons = false; // set by mic/network errors; cleared when listening starts or a button/mic is tapped
  let lastKey = null;
  let armedEpisode = -1;
  let restartHandle = null;
  // Grace buffer for an incomplete "call operator".
  let held = null;
  let graceTimer = null;
  let graceStartedAt = 0;
  let reopenForGrace = false;
  const listeners = new Set();

  const language = () => languageFor(fb, getSettings().language);
  const snapNow = () => orchestrator.getSnapshot();
  const canVoice = () => !fb.buttonsOnly && !forcedButtons;

  // A state in which Bridge has asked something and waits for the answer.
  function waitingKey(snap) {
    if (snap.state === S.CONFIRMING || snap.state === S.ERROR) return snap.state;
    if (snap.state === S.LOGGING) return `LOGGING:${snap.ctx.logDraft.step}`;
    if (snap.state === S.CONNECTED && snap.ctx.calls.filter((c) => c.state !== 'ringing').length >= 2) return 'MERGE_PROMPT';
    return null;
  }

  // Should the mic be reopened by itself after it closes?
  function keepAlive(snap = snapNow()) {
    if (!recognizer.supported || forcedButtons) return false;
    if (handsFree) return true;
    return snap.state === S.CONFIRMING && !fb.buttonsOnly;
  }

  let snapshot = null;
  const build = () => ({
    mic: !recognizer.supported ? 'disabled' : speaking ? 'speaking' : listening ? 'listening' : 'idle',
    heard,
    slotPrompt: followUp ? { intent: followUp.intent, role: followUp.role || null, number: followUp.number || null, question: followUpQuestion } : null,
    banner,
    buttonsOnly: fb.buttonsOnly || forcedButtons,
    handsFree,
    language: language(),
    supported: recognizer.supported,
  });
  const emit = () => {
    snapshot = build();
    listeners.forEach((l) => l());
  };

  const clearRestart = () => { if (restartHandle !== null) { timers.clearTimeout(restartHandle); restartHandle = null; } };
  const setFollowUp = (fu, question = '') => {
    followUp = fu;
    followUpQuestion = fu ? question : '';
    if (followUpTimer !== null) timers.clearTimeout(followUpTimer);
    followUpTimer = fu ? timers.setTimeout(() => { followUp = null; followUpTimer = null; followUpQuestion = ''; emit(); }, FOLLOWUP_TTL_MS) : null;
  };
  const clearStable = () => { if (stable) { timers.clearTimeout(stable.timer); stable = null; } };
  const closeMic = () => {
    if (recognizer.isActive()) {
      suppressRestart = true;
      recognizer.abort();
    }
  };

  // ----- listening, never while speaking -----

  function begin(auto, opts = {}) {
    if (!recognizer.supported || recognizer.isActive() || speaker.isSpeaking()) return false;
    autoStarted = auto;
    suppressRestart = false;
    quietNext = !!opts.quiet;
    return recognizer.start(language());
  }

  // Open the mic after a pause (used after speech and for keep-alive restarts).
  function scheduleBegin(auto, quiet, delay) {
    clearRestart();
    restartHandle = timers.setTimeout(() => {
      restartHandle = null;
      if (speaker.isSpeaking()) { pendingListen = { auto, quiet }; return; }
      if (!recognizer.isActive()) begin(auto, { quiet });
    }, delay);
  }

  function requestListen(auto) {
    if (!recognizer.supported || recognizer.isActive()) return;
    if (speaker.isSpeaking()) { pendingListen = { auto }; return; }
    begin(auto);
  }

  const offSpeaking = speaker.onSpeakingChange((isSpeaking) => {
    speaking = isSpeaking;
    tones.duck(isSpeaking);
    if (isSpeaking) {
      clearRestart();
      if (recognizer.isActive()) {
        // Bridge started talking while the mic was open: close it so it does not hear itself, reopen afterwards.
        if (autoStarted || keepAlive()) pendingListen = { auto: true, quiet: handsFree };
        closeMic();
      }
    } else {
      const p = pendingListen;
      pendingListen = null;
      const snap = snapNow();
      const want = p ? (p.immediate || !p.auto || (waitingKey(snap) !== null && canVoice()) || !!followUp || keepAlive(snap)) : keepAlive(snap);
      if (want) {
        if (p && p.immediate) begin(p.auto, { quiet: p.quiet });
        else scheduleBegin(p ? p.auto : true, handsFree, LISTEN_DELAY_MS); // ~250 ms so the first word is not clipped
      }
    }
    emit();
  });

  // ----- reacting to the call flow -----

  const offOrch = orchestrator.subscribe(() => {
    const snap = snapNow();
    if (snap.state !== S.RINGING) tones.stopRing();
    const key = waitingKey(snap);
    if (key !== null && key !== lastKey && canVoice()) requestListen(true);
    if (key === null && listening && autoStarted && !followUp && !handsFree) closeMic();
    lastKey = key;
    emit();
  });

  // ----- recogniser events -----

  const offs = [
    recognizer.on('start', () => {
      listening = true;
      banner = null;
      forcedButtons = false;
      if (!quietNext) tones.play('listenStart');
      quietNext = false;
      const snap = snapNow();
      // The 8 s silence countdown starts when the mic first opens for this confirmation. Keep-alive restarts do not extend it.
      if (snap.state === S.CONFIRMING && snap.confirmEpisode !== armedEpisode) {
        armedEpisode = snap.confirmEpisode;
        orchestrator.restartTimer('confirm', snap.ctx.confirmMs);
      }
      emit();
    }),
    recognizer.on('interim', ({ transcript }) => {
      heard = { text: transcript, alternatives: [], confidence: null, interim: true }; // shown raw
      if (held && graceTimer !== null) extendGrace();
      if (followUp) watchStable(transcript);
      emit();
    }),
    recognizer.on('end', () => {
      listening = false;
      if (reopenForGrace) {
        reopenForGrace = false;
        begin(autoStarted, { quiet: true });
      } else if (suppressRestart) {
        suppressRestart = false;
      } else if (keepAlive()) {
        // Chrome closes the mic after silence or a stray end. Keep going until the confirm timer (or the user) decides.
        if (speaker.isSpeaking()) pendingListen = { auto: true, quiet: true };
        else scheduleBegin(true, true, handsFree ? HANDS_FREE_RESTART_MS : RESTART_DELAY_MS);
      }
      emit();
    }),
    recognizer.on('error', ({ type }) => {
      const info = classifyError(type);
      if (info.ignore) return;
      if (info.noSpeech) { fail({ type: 'no-speech' }); return; }
      banner = info.banner || BANNERS.noMic;
      forcedButtons = !!info.buttonsOnly;
      if (info.tone) tones.play(info.tone);
      listening = false;
      emit();
    }),
    recognizer.on('result', (r) => handleFinal(r, false)),
  ];

  function fail(failure) {
    const snap = snapNow();
    if (handsFree) return; // background noise is not a failure
    // While confirming (or offering a merge) silence is not an error: the timer / the user decides.
    if (failure.type === 'no-speech' && (snap.state === S.CONFIRMING || waitingKey(snap) === 'MERGE_PROMPT')) return;
    const out = recordFailure(fb, failure);
    fb = out.fb;
    tones.play('notUnderstood');
    speaker.speak(out.line);
    if (!fb.buttonsOnly && waitingKey(snap) !== null) requestListen(true);
    emit();
  }

  // ----- slot prompt: accept a stable interim (unchanged for 300 ms) without waiting for isFinal -----

  function watchStable(text) {
    if (stable && stable.text === text) return; // same words again: let the running timer finish
    clearStable();
    const parsed = parseAlternatives([{ transcript: text, confidence: 0.9 }], contextFromSnapshot(snapNow(), { followUp }));
    if (parsed.kind !== 'command' || !parsed.slot) return;
    stable = {
      text,
      timer: timers.setTimeout(() => {
        stable = null;
        if (!followUp) return;
        closeMic(); // the final result is no longer needed
        handleFinal({ transcript: text, confidence: 0.9, alternatives: [{ transcript: text, confidence: 0.9 }] }, true);
      }, STABLE_INTERIM_MS),
    };
  }

  // ----- grace buffer for "call operator" + late number -----

  function extendGrace() {
    if (now() - graceStartedAt >= GRACE_MAX_MS) return;
    timers.clearTimeout(graceTimer);
    graceTimer = timers.setTimeout(finalizeGrace, GRACE_MS);
  }

  function startGrace(r) {
    held = r;
    graceStartedAt = now();
    graceTimer = timers.setTimeout(finalizeGrace, GRACE_MS);
    heard = { text: r.transcript, alternatives: [], confidence: null, interim: true };
    if (recognizer.isActive()) reopenForGrace = true; // reopen as soon as this session ends
    else begin(autoStarted, { quiet: true });
    emit();
  }

  function finalizeGrace() {
    graceTimer = null;
    const r = held;
    held = null;
    reopenForGrace = false;
    closeMic();
    if (r) handleFinal(r, true);
  }

  const clearGrace = () => {
    if (graceTimer !== null) timers.clearTimeout(graceTimer);
    graceTimer = null; held = null; reopenForGrace = false;
  };

  // Is the recogniser just hearing Bridge's own voice?
  function isEcho(text) {
    const t = normalize(text);
    if (t.split(' ').length < 3) return false;
    return (speaker.recentLines ? speaker.recentLines() : []).some((l) => normalize(l).includes(t));
  }

  // Hands-free only acts on clear, short commands.
  function confidentEnough(parsed, r) {
    if (followUp) return parsed.kind === 'command'; // Bridge asked "Which operator? Say 1 to 4": take any valid answer
    if (r.transcript.trim().split(/\s+/).length > HANDS_FREE_MAX_WORDS) return false;
    if (parsed.kind === 'command') return parsed.confidence >= HANDS_FREE_MIN_SCORE;
    if ((parsed.kind === 'ask' && parsed.reason !== 'low-confidence') || parsed.kind === 'disambiguate') return (r.confidence || 0.85) >= 0.7;
    return false;
  }

  // ----- a final transcript -----

  function handleFinal(r0, fromGrace) {
    let r = r0;
    let graceDone = fromGrace;
    if (held) {
      // The number arrived inside the grace window: join it to "call operator".
      timers.clearTimeout(graceTimer);
      graceTimer = null;
      r = {
        transcript: `${held.transcript} ${r.transcript}`.trim(),
        confidence: Math.min(held.confidence || 1, r.confidence || 1),
      };
      r.alternatives = [{ transcript: r.transcript, confidence: r.confidence }];
      held = null;
      reopenForGrace = false;
      graceDone = true;
    }
    clearStable();
    if (isEcho(r.transcript)) { emit(); return; }

    const snap = snapNow();
    const parsed = parseAlternatives(r.alternatives, contextFromSnapshot(snap, { followUp }));
    // Show exactly what Chrome returned (raw text plus every alternative) so it can be checked on a real phone.
    heard = {
      text: r.transcript,
      alternatives: (r.alternatives || []).map((a) => a.transcript),
      confidence: parsed.kind === 'command' ? parsed.confidence : r.confidence || 0,
    };
    const incompleteRole = parsed.kind === 'ask' && parsed.reason === 'missing-number'
      && (parsed.intent === I.CALL || parsed.intent === I.ADD) && !followUp;
    if (incompleteRole && !graceDone) { startGrace(r); return; }
    if (handsFree && !confidentEnough(parsed, r)) { emit(); return; }

    const waiting = waitingKey(snap) !== null;

    switch (parsed.kind) {
      case 'command':
        fb = recordSuccess(fb);
        forcedButtons = false;
        setFollowUp(null);
        tones.play('heard');
        orchestrator.dispatch({ type: E.VOICE_COMMAND, intent: parsed.intent, slot: parsed.slot, feeder: parsed.feeder, status: parsed.status });
        // "feeder 3 tripped" in one breath: the machine takes one event at a time.
        if (parsed.intent === I.FEEDER && parsed.status) {
          orchestrator.dispatch({ type: E.VOICE_COMMAND, intent: I.STATUS, status: parsed.status });
        }
        break;
      case 'ask':
        if (parsed.reason === 'low-confidence') {
          fail({ type: 'low-confidence', heard: r.transcript });
        } else {
          setFollowUp(parsed.followUp || null, parsed.question);
          tones.play('notUnderstood');
          speaker.speak(parsed.question);
          requestListen(true);
        }
        break;
      case 'disambiguate':
        setFollowUp(parsed.followUp || null, parsed.question);
        speaker.speak(parsed.question);
        requestListen(true);
        break;
      case 'blocked':
        tones.play('notUnderstood');
        if (BLOCKED_SPEECH[parsed.reason]) speaker.speak(BLOCKED_SPEECH[parsed.reason]);
        if (waiting && !fb.buttonsOnly) requestListen(true);
        break;
      default:
        fail(r.transcript ? { type: 'low-confidence', heard: r.transcript } : { type: 'no-speech' });
    }
    emit();
  }

  snapshot = build();

  return {
    // Always resets the failure count, leaves tap-only mode, and starts listening immediately.
    tapMic() {
      tones.unlock();
      fb = recordSuccess(fb);
      forcedButtons = false;
      clearGrace();
      clearStable();
      clearRestart();
      pendingListen = null;
      if (!recognizer.supported) {
        banner = BANNERS.unsupported;
        emit();
        return;
      }
      closeMic(); // a stale or half-dead session is replaced by a fresh one
      if (speaker.isSpeaking()) {
        // Skip the rest of the speech and listen the moment the speaker reports idle (no extra delay: the user tapped).
        pendingListen = { auto: false, immediate: true };
        speaker.cancel();
        emit();
        return;
      }
      begin(false);
      emit();
    },
    press(event) {
      tones.unlock();
      fb = recordSuccess(fb);
      forcedButtons = false;
      setFollowUp(null);
      clearGrace();
      clearStable();
      orchestrator.dispatch(event);
      emit();
    },
    setHandsFree(on) {
      handsFree = !!on;
      clearRestart();
      if (handsFree) {
        fb = recordSuccess(fb);
        forcedButtons = false;
        if (recognizer.supported && !recognizer.isActive() && !speaker.isSpeaking()) begin(true);
      } else if (listening && autoStarted && waitingKey(snapNow()) === null) {
        closeMic();
      }
      emit();
    },
    getSnapshot: () => snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy() {
      offSpeaking();
      offOrch();
      offs.forEach((off) => off());
      clearGrace();
      clearStable();
      clearRestart();
      if (followUpTimer !== null) timers.clearTimeout(followUpTimer);
      listeners.clear();
    },
  };
}
