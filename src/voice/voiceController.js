// Wires the mic to the state machine: tap -> recognise -> parse -> dispatch events -> (orchestrator runs effects).
//
//   const voice = createVoiceController({ orchestrator, recognizer, speaker, tones, getSettings });
//   voice.tapMic()          mic button
//   voice.press(event)      a button tap: dispatches the event and turns voice back on after failures
//   voice.getSnapshot() / voice.subscribe(fn)   { mic, heard, banner, buttonsOnly, language, supported }   (useSyncExternalStore)
//   voice.destroy()
//
// Rules this file enforces:
//   * Bridge never listens while it is speaking (listening is deferred until the speaker goes idle).
//   * After a question (CONFIRMING, LOGGING, ERROR, or a follow-up question) it listens again by itself.
//   * Failures follow fallback.js: say again, rotate language, then buttons only.

import { STATES as S, EVENTS as E, INTENTS as I } from '../core/states.js';
import { parseAlternatives, contextFromSnapshot } from './commandParser.js';
import { initialFallback, recordFailure, recordSuccess, classifyError, languageFor, BANNERS } from './fallback.js';

const BLOCKED_SPEECH = {
  'need-two-calls': 'Nothing to merge. Call a second person first.',
  'nothing-to-hold': 'Nothing to hold.',
  'nothing-on-hold': 'Nothing is on hold.',
  'no-one-on-line': 'No one is on the line.',
  'finish-logging': 'Finish logging first. Say skip to skip.',
  'nothing-to-retry': 'Nothing to retry.',
  // Stray yes/no, feeder words outside logging, nothing-to-cancel: stay quiet, just a low tone.
};

export function createVoiceController({ orchestrator, recognizer, speaker, tones, getSettings = () => ({ language: 'auto' }) }) {
  let fb = initialFallback();
  let followUp = null;
  let pendingListen = null; // { auto } while waiting for the speaker to finish
  let autoStarted = false;
  let listening = false;
  let speaking = speaker.isSpeaking();
  let heard = null;
  let banner = null;
  let forcedButtons = false; // set by mic/network errors, cleared when listening starts or a button is tapped
  let lastKey = null;
  const listeners = new Set();

  const language = () => languageFor(fb, getSettings().language);
  const snapNow = () => orchestrator.getSnapshot();

  // A state in which Bridge has asked something and waits for the answer.
  function waitingKey(snap) {
    if (snap.state === S.CONFIRMING || snap.state === S.ERROR) return snap.state;
    if (snap.state === S.LOGGING) return `LOGGING:${snap.ctx.logDraft.step}`;
    return null;
  }

  let snapshot = null;
  const build = () => ({
    mic: !recognizer.supported ? 'disabled' : speaking ? 'speaking' : listening ? 'listening' : 'idle',
    heard,
    banner,
    buttonsOnly: fb.buttonsOnly || forcedButtons,
    language: language(),
    supported: recognizer.supported,
  });
  const emit = () => {
    snapshot = build();
    listeners.forEach((l) => l());
  };

  // ----- listening, never while speaking -----

  function begin(auto) {
    if (!recognizer.supported || recognizer.isActive() || speaker.isSpeaking()) return;
    autoStarted = auto;
    recognizer.start(language());
  }

  function requestListen(auto) {
    if (!recognizer.supported || recognizer.isActive()) return;
    if (speaker.isSpeaking()) {
      pendingListen = { auto };
      return;
    }
    begin(auto);
  }

  const offSpeaking = speaker.onSpeakingChange((isSpeaking) => {
    speaking = isSpeaking;
    tones.duck(isSpeaking);
    if (isSpeaking && recognizer.isActive()) {
      // Bridge started talking while the mic was open: close the mic so it does not hear itself.
      if (autoStarted) pendingListen = { auto: true };
      recognizer.abort();
    }
    if (!isSpeaking && pendingListen) {
      const p = pendingListen;
      pendingListen = null;
      if (!p.auto || (waitingKey(snapNow()) !== null && !fb.buttonsOnly && !forcedButtons) || followUp) begin(p.auto);
    }
    emit();
  });

  // ----- reacting to the call flow -----

  const offOrch = orchestrator.subscribe(() => {
    const snap = snapNow();
    if (snap.state !== S.RINGING) tones.stopRing();
    const key = waitingKey(snap);
    if (key !== null && key !== lastKey && !fb.buttonsOnly && !forcedButtons) requestListen(true);
    if (key === null && listening && autoStarted && !followUp) recognizer.abort();
    lastKey = key;
    emit();
  });

  // ----- recogniser events -----

  const offs = [
    recognizer.on('start', () => {
      listening = true;
      banner = null;
      forcedButtons = false;
      tones.play('listenStart');
      const snap = snapNow();
      if (snap.state === S.CONFIRMING) orchestrator.restartTimer('confirm', snap.ctx.confirmMs);
      emit();
    }),
    recognizer.on('end', () => {
      listening = false;
      emit();
    }),
    recognizer.on('error', ({ type }) => {
      const info = classifyError(type);
      if (info.ignore) return;
      if (info.noSpeech) { fail({ type: 'no-speech' }); return; }
      if (info.rotate) { fb = { ...fb, langIndex: fb.langIndex + 1 }; emit(); return; }
      banner = info.banner || BANNERS.noMic;
      forcedButtons = !!info.buttonsOnly;
      if (info.tone) tones.play(info.tone);
      listening = false;
      emit();
    }),
    recognizer.on('result', (r) => handleResult(r)),
  ];

  function fail(failure) {
    const snap = snapNow();
    // While confirming, silence means NO: the confirm timer decides, so stay quiet.
    if (failure.type === 'no-speech' && snap.state === S.CONFIRMING) return;
    const out = recordFailure(fb, failure, getSettings().language);
    fb = out.fb;
    tones.play('notUnderstood');
    speaker.speak(out.line);
    if (!fb.buttonsOnly && waitingKey(snap) !== null) requestListen(true);
    emit();
  }

  function handleResult(r) {
    const snap = snapNow();
    const parsed = parseAlternatives(r.alternatives, contextFromSnapshot(snap, { followUp }));
    heard = { text: r.transcript, confidence: parsed.kind === 'command' ? parsed.confidence : r.confidence || 0 };
    const waiting = waitingKey(snap) !== null;

    switch (parsed.kind) {
      case 'command':
        fb = recordSuccess(fb);
        forcedButtons = false;
        followUp = null;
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
          followUp = parsed.followUp || null;
          tones.play('notUnderstood');
          speaker.speak(parsed.question);
          requestListen(true);
        }
        break;
      case 'disambiguate':
        followUp = parsed.followUp || null;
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
    tapMic() {
      tones.unlock();
      if (!recognizer.supported) {
        banner = BANNERS.unsupported;
        emit();
        return;
      }
      if (recognizer.isActive()) {
        recognizer.stop();
        return;
      }
      if (speaker.isSpeaking()) {
        // Skip the rest of the speech; listening starts when the speaker reports idle.
        pendingListen = { auto: false };
        speaker.cancel();
        return;
      }
      begin(false);
    },
    press(event) {
      tones.unlock();
      fb = recordSuccess(fb);
      forcedButtons = false;
      followUp = null;
      orchestrator.dispatch(event);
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
      listeners.clear();
    },
  };
}
