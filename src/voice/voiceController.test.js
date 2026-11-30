import { describe, it, expect } from 'vitest';
import { createVoiceController } from './voiceController.js';
import { createOrchestrator } from '../core/orchestrator.js';
import { createEngine } from '../core/callEngine.js';
import { createContactsStore } from '../core/contactsStore.js';
import { SIM_BEHAVIOURS } from '../core/simEngine.js';
import { STATES as S, EVENTS as E } from '../core/states.js';

function makeClock() {
  let now = 0; let id = 0; const q = new Map();
  return {
    now: () => now,
    setTimeout: (fn, ms) => { const h = ++id; q.set(h, { at: now + ms, fn }); return h; },
    clearTimeout: (h) => { q.delete(h); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let best = null; let bestH = null;
        for (const [h, t] of q) if (t.at <= end && (!best || t.at < best.at)) { best = t; bestH = h; }
        if (!best) break;
        q.delete(bestH); now = best.at; best.fn();
      }
      now = end;
    },
  };
}

// Fake speaker: lines are "playing" until the test calls finish().
function makeSpeaker() {
  const sp = { spoken: [], speaking: false, ls: new Set() };
  const set = (v) => { if (sp.speaking !== v) { sp.speaking = v; sp.ls.forEach((l) => l(v)); } };
  sp.speak = (t) => { sp.spoken.push(t); set(true); };
  sp.cancel = () => set(false);
  sp.finish = () => set(false);
  sp.isSpeaking = () => sp.speaking;
  sp.recentLines = () => sp.spoken.slice(-4);
  sp.onSpeakingChange = (fn) => { sp.ls.add(fn); return () => sp.ls.delete(fn); };
  return sp;
}

// Fake recogniser, faithful to the real wrapper: abort() ends at once, a result arrives before its end.
function makeRecognizer(speaker) {
  const hs = { start: new Set(), end: new Set(), error: new Set(), result: new Set(), interim: new Set() };
  const rec = { supported: true, active: false, starts: [], listenedWhileSpeaking: 0, aborts: 0 };
  const fire = (n, p) => hs[n].forEach((h) => h(p));
  const finish = () => { if (rec.active) { rec.active = false; fire('end', {}); } };
  rec.on = (n, fn) => { hs[n].add(fn); return () => hs[n].delete(fn); };
  rec.start = (lang) => {
    if (speaker.speaking) rec.listenedWhileSpeaking += 1;
    rec.active = true; rec.starts.push(lang); fire('start', { language: lang }); return true;
  };
  rec.stop = () => finish();
  rec.abort = () => { rec.aborts += 1; finish(); };
  rec.isActive = () => rec.active;
  rec.say = (text, confidence = 0.9) => { fire('result', { transcript: text, confidence, alternatives: [{ transcript: text, confidence }] }); finish(); };
  rec.sayAlts = (alts) => { fire('result', { transcript: alts[0][0], confidence: alts[0][1], alternatives: alts.map(([transcript, confidence]) => ({ transcript, confidence })) }); finish(); };
  rec.interim = (text) => fire('interim', { transcript: text });
  rec.silence = () => { if (!rec.active) return; fire('error', { type: 'no-speech' }); finish(); };
  rec.fail = (type) => { fire('error', { type }); finish(); };
  return rec;
}

function setup(engineOpts = {}, settings = {}) {
  const clock = makeClock();
  const speaker = makeSpeaker();
  const tones = { played: [], play(n) { this.played.push(n); }, stopRing() {}, duck() {}, unlock() {} };
  const engine = createEngine('simulation', { setTimer: clock.setTimeout, clearTimer: clock.clearTimeout, random: () => 0.99, ...engineOpts });
  const orch = createOrchestrator({ engine, contacts: createContactsStore({ storage: null }), speaker, tones, timers: clock });
  const recognizer = makeRecognizer(speaker);
  const cfg = { language: 'en-IN', handsFree: false, ...settings };
  const voice = createVoiceController({ orchestrator: orch, recognizer, speaker, tones, getSettings: () => cfg, timers: clock });
  return {
    clock, speaker, tones, orch, recognizer, voice, cfg,
    state: () => orch.getSnapshot().state,
    settle() { speaker.finish(); clock.advance(300); }, // Bridge stops talking; wait out the ~250 ms before the mic opens
    last: () => speaker.spoken[speaker.spoken.length - 1],
  };
}

// Put two parties on the line (not merged). The sim answers after 3 s.
function twoCalls(t) {
  t.orch.dispatch({ type: E.VOICE_COMMAND, intent: 'CALL', slot: 'lineman1' }); t.orch.dispatch({ type: E.YES }); t.clock.advance(3500);
  t.orch.dispatch({ type: E.VOICE_COMMAND, intent: 'CALL', slot: 'operator2' }); t.orch.dispatch({ type: E.YES }); t.clock.advance(3500);
  t.settle();
}

describe('main flow and timing', () => {
  it('mic tap, "Auto call Operator 1", then "Yes" runs the simulated flow', () => {
    const t = setup();
    t.voice.tapMic();
    expect(t.recognizer.starts).toEqual(['en-IN']);
    t.recognizer.say('Auto call Operator 1');
    expect(t.state()).toBe(S.CONFIRMING);
    expect(t.speaker.spoken.join(' ')).toContain('Calling Operator 1, Dommasandra');
    t.settle();
    expect(t.recognizer.starts).toHaveLength(2);
    t.recognizer.say('yes');
    expect(t.state()).toBe(S.RINGING);
    t.clock.advance(3500);
    expect(t.state()).toBe(S.CONNECTED);
    expect(t.speaker.spoken[t.speaker.spoken.length - 1]).toBe('Operator 1 connected.');
  });

  it('waits ~250 ms after Bridge stops speaking before opening the mic (so "Yes" is not clipped)', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call operator 3');
    t.speaker.finish();
    t.clock.advance(200);
    expect(t.recognizer.starts).toHaveLength(1);
    t.clock.advance(60);
    expect(t.recognizer.starts).toHaveLength(2);
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
  });

  it('never starts listening while Bridge is speaking', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call operator 2');
    expect(t.speaker.speaking).toBe(true);
    t.clock.advance(5000);
    expect(t.recognizer.starts).toHaveLength(1);
    t.settle();
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
  });

  it('closes the mic if Bridge starts speaking while it is open', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call lineman 1'); t.settle();
    expect(t.recognizer.active).toBe(true);
    t.orch.dispatch({ type: E.NO });
    expect(t.recognizer.aborts).toBeGreaterThan(0);
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
  });
});

describe('bug 1: confirmation lasts the full 8 seconds', () => {
  it('a single no-speech / end does not cancel; the mic is restarted until the timer expires', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call operator 3'); t.settle(); // mic opens at ~300 ms, timer armed for 8 s
    for (let i = 0; i < 4; i += 1) { t.recognizer.silence(); t.clock.advance(1500); }
    expect(t.state()).toBe(S.CONFIRMING); // about 6.3 s in
    expect(t.recognizer.starts.length).toBeGreaterThan(4); // it kept re-opening
    t.recognizer.silence(); t.clock.advance(2200); // past 8 s
    expect(t.state()).toBe(S.IDLE);
    expect(t.last()).toBe('Cancelled.');
  });

  it('keep-alive restarts do not extend the 8 s countdown', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call operator 3'); t.settle();
    for (let i = 0; i < 5; i += 1) { t.recognizer.silence(); t.clock.advance(1600); } // ~8.3 s
    expect(t.state()).toBe(S.IDLE);
  });

  it('a clear "No" still cancels at once', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call operator 3'); t.settle();
    t.recognizer.say('beda');
    expect(t.state()).toBe(S.IDLE);
  });

  it('accepts yeah, yep, ok, okay, haan, houdu as YES', () => {
    ['yeah', 'yep', 'ok', 'okay', 'haan', 'houdu'].forEach((word) => {
      const t = setup();
      t.voice.tapMic(); t.recognizer.say('call operator 3'); t.settle();
      t.recognizer.say(word);
      expect(t.state()).toBe(S.RINGING);
    });
  });

  it('ignores Bridge hearing itself ("...if no answer I will try...") instead of cancelling', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('operator 1 call'); t.settle();
    expect(t.state()).toBe(S.CONFIRMING);
    t.recognizer.say('if no answer I will try Operator 2');
    expect(t.state()).toBe(S.CONFIRMING);
    t.recognizer.say('no answer');
    expect(t.state()).toBe(S.CONFIRMING);
  });
});

describe('bug 2: no acting on partial words; "call operator" waits for the number', () => {
  it('interim results never dispatch', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.interim('call operator 1');
    expect(t.state()).toBe(S.IDLE);
    expect(t.voice.getSnapshot().heard.interim).toBe(true);
  });

  it('"call operator" + a late "one" inside the grace window completes the command', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call operator');
    expect(t.state()).toBe(S.IDLE);
    expect(t.speaker.spoken).toHaveLength(0); // nothing said yet: still waiting
    expect(t.recognizer.starts).toHaveLength(2); // the mic was reopened quietly
    t.clock.advance(500);
    t.recognizer.say('one');
    expect(t.state()).toBe(S.CONFIRMING);
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator1');
  });

  it('an interim word during the grace window extends it', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call lineman');
    t.clock.advance(700); t.recognizer.interim('tw');
    t.clock.advance(700);
    expect(t.speaker.spoken).toHaveLength(0);
    t.recognizer.say('two');
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('lineman2');
  });

  it('with no number after ~800 ms it asks "Which operator? Say 1 to 4."', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call operator');
    t.clock.advance(850);
    expect(t.last()).toBe('Which operator? Say 1 to 4.');
    expect(t.state()).toBe(S.IDLE);
  });

  it('the follow-up accepts a bare number, a number word, or a full phrase', () => {
    ['1', 'one', 'lineman 1', 'operator 1'].forEach((answer, i) => {
      const t = setup();
      t.voice.tapMic(); t.recognizer.say('call operator'); t.clock.advance(850); t.settle();
      expect(t.recognizer.active).toBe(true);
      t.recognizer.say(answer);
      expect(t.state()).toBe(S.CONFIRMING);
      expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe(i >= 2 && answer.startsWith('line') ? 'lineman1' : 'operator1');
    });
  });
});

describe('bug 3: language never rotates; sessions stay clean', () => {
  it('failures do not change the recognition language', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.silence(); t.settle();
    t.voice.tapMic(); t.recognizer.say('blah blah'); t.settle();
    t.voice.tapMic();
    expect(t.recognizer.starts.every((l) => l === 'en-IN')).toBe(true);
  });

  it('uses the language chosen in Settings', () => {
    const t = setup({}, { language: 'hi-IN' });
    t.voice.tapMic();
    expect(t.recognizer.starts).toEqual(['hi-IN']);
  });
});

describe('bug 5: the mic button always recovers from "Please tap"', () => {
  function toTapOnly() {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call operator 3'); t.settle();
    t.recognizer.say('blah blah'); t.settle();
    t.recognizer.say('mumble mumble');
    return t;
  }

  it('two failures in a row switch to buttons only ("Please tap.")', () => {
    const t = toTapOnly();
    expect(t.last()).toBe('Please tap.');
    expect(t.voice.getSnapshot().buttonsOnly).toBe(true);
  });

  it('tapping the mic resets the failure count, leaves tap mode and listens immediately, even mid-speech', () => {
    const t = toTapOnly();
    expect(t.speaker.speaking).toBe(true); // still saying "Please tap."
    const before = t.recognizer.starts.length;
    t.voice.tapMic();
    expect(t.voice.getSnapshot().buttonsOnly).toBe(false);
    expect(t.recognizer.starts.length).toBe(before + 1); // no waiting
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
    // and it is really reset: one more failure is "say again", not "please tap"
    t.recognizer.say('more mumbling words');
    expect(t.last()).toBe('I heard, more mumbling words. Say again.');
  });

  it('a stale "active" session does not block the mic button', () => {
    const t = setup();
    t.recognizer.active = true; // Chrome never fired onend
    t.voice.tapMic();
    expect(t.recognizer.aborts).toBe(1);
    expect(t.recognizer.starts).toHaveLength(1);
  });

  it('a button tap also re-enables voice', () => {
    const t = toTapOnly();
    t.voice.press({ type: E.NO });
    expect(t.voice.getSnapshot().buttonsOnly).toBe(false);
    expect(t.state()).toBe(S.IDLE);
  });
});

describe('bug 4: merge and hang up on an active call', () => {
  it('"merge" then "disconnect" by voice', () => {
    const t = setup();
    twoCalls(t);
    expect(t.state()).toBe(S.CONNECTED);
    expect(t.recognizer.active).toBe(true); // it offered "Say merge", so it listens
    t.recognizer.say('merge');
    expect(t.state()).toBe(S.MERGED);
    t.voice.tapMic();
    t.recognizer.say('disconnect');
    expect(t.state()).toBe(S.LOGGING);
  });

  it('each hang-up word ends a one-person call', () => {
    ['hang up', 'end call', 'cut', 'cut call', 'end', 'drop'].forEach((word) => {
      const t = setup();
      t.orch.dispatch({ type: E.VOICE_COMMAND, intent: 'CALL', slot: 'lineman1' }); t.orch.dispatch({ type: E.YES }); t.clock.advance(3500); t.settle();
      t.voice.tapMic(); t.recognizer.say(word);
      expect(t.state()).toBe(S.LOGGING);
    });
  });
});

describe('bug 7: hands-free mode', () => {
  it('starts listening and restarts quietly when the mic closes', () => {
    const t = setup();
    t.voice.setHandsFree(true);
    expect(t.recognizer.starts).toHaveLength(1);
    t.recognizer.silence(); t.clock.advance(450);
    expect(t.recognizer.starts).toHaveLength(2);
    expect(t.speaker.spoken).toHaveLength(0); // silence is not announced
    expect(t.tones.played.filter((n) => n === 'listenStart')).toHaveLength(1); // restarts are quiet
  });

  it('pauses while Bridge speaks and resumes afterwards', () => {
    const t = setup();
    t.voice.setHandsFree(true);
    t.speaker.speak('Operator 1 connected.');
    expect(t.recognizer.active).toBe(false);
    t.clock.advance(1000);
    expect(t.recognizer.starts).toHaveLength(1);
    t.settle();
    expect(t.recognizer.starts).toHaveLength(2);
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
  });

  it('acts on a clear command and ignores casual or low-confidence speech', () => {
    const t = setup();
    t.voice.setHandsFree(true);
    t.recognizer.say('hello how are you doing today my friend', 0.95);
    expect(t.state()).toBe(S.IDLE);
    t.clock.advance(450);
    t.recognizer.say('blah blah', 0.9);
    t.clock.advance(450);
    t.recognizer.say('call operator 1', 0.5); // heard unclearly
    t.clock.advance(450);
    expect(t.state()).toBe(S.IDLE);
    expect(t.speaker.spoken).toHaveLength(0); // no "Sorry, say again" for background talk
    t.recognizer.say('call operator 1', 0.95);
    expect(t.state()).toBe(S.CONFIRMING);
  });

  it('handles a whole call by voice: yes, merge, disconnect', () => {
    const t = setup();
    t.voice.setHandsFree(true);
    t.recognizer.say('call lineman 1', 0.95); t.settle();
    t.recognizer.say('yes', 0.95); t.clock.advance(3500); t.settle();
    t.recognizer.say('call operator 2', 0.95); t.settle();
    t.recognizer.say('yes', 0.95); t.clock.advance(3500); t.settle();
    t.recognizer.say('merge', 0.95);
    expect(t.state()).toBe(S.MERGED);
    t.settle();
    t.recognizer.say('disconnect', 0.95);
    expect(t.state()).toBe(S.LOGGING);
  });

  it('turning it off closes an idle hands-free mic', () => {
    const t = setup();
    t.voice.setHandsFree(true);
    t.voice.setHandsFree(false);
    expect(t.recognizer.active).toBe(false);
  });
});

describe('fallbacks and flows (unchanged behaviour)', () => {
  it('silence outside a question: "Sorry, say again" and no auto-listen loop', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.silence();
    expect(t.speaker.spoken[0]).toBe('Sorry, say again.');
    t.settle();
    expect(t.recognizer.active).toBe(false);
  });

  it('mic permission denied shows the banner and switches to buttons', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.fail('not-allowed');
    expect(t.voice.getSnapshot().banner).toBe('Allow the microphone');
    expect(t.voice.getSnapshot().buttonsOnly).toBe(true);
  });

  it('offline recognition shows the internet banner', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.fail('network');
    expect(t.voice.getSnapshot().banner).toBe('Voice needs internet in Chrome');
  });

  it('an unsupported browser disables the mic and shows the Chrome banner', () => {
    const t = setup();
    t.recognizer.supported = false;
    const voice = createVoiceController({ orchestrator: t.orch, recognizer: t.recognizer, speaker: t.speaker, tones: t.tones, timers: t.clock });
    voice.tapMic();
    expect(voice.getSnapshot().mic).toBe('disabled');
    expect(voice.getSnapshot().banner).toBe('Use Chrome on Android or desktop');
  });

  it('"call operator for" is Operator 4 straight away (no question)', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call operator for');
    expect(t.state()).toBe(S.CONFIRMING);
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator4');
  });

  it('First operator never answers: falls back to Operator 2 with spoken text', () => {
    const t = setup({ behaviour: SIM_BEHAVIOURS.FIRST_OPERATOR_NEVER });
    t.voice.tapMic(); t.recognizer.say('operator ek ko lagao'); t.settle();
    t.recognizer.say('haan');
    t.clock.advance(20100);
    expect(t.speaker.spoken).toContain('No answer, trying Operator 2.');
    t.clock.advance(3500);
    expect(t.state()).toBe(S.CONNECTED);
  });

  it('logging after hang up: feeder, status and yes by voice save the entry', () => {
    const saved = [];
    const clock = makeClock();
    const speaker = makeSpeaker();
    const tones = { play() {}, stopRing() {}, duck() {}, unlock() {} };
    const engine = createEngine('simulation', { setTimer: clock.setTimeout, clearTimer: clock.clearTimeout });
    const orch = createOrchestrator({ engine, contacts: createContactsStore({ storage: null }), speaker, tones, timers: clock, saveLog: (e) => saved.push(e) });
    const rec = makeRecognizer(speaker);
    createVoiceController({ orchestrator: orch, recognizer: rec, speaker, tones, timers: clock });
    orch.dispatch({ type: E.VOICE_COMMAND, intent: 'CALL', slot: 'operator1' });
    orch.dispatch({ type: E.YES });
    clock.advance(3500);
    orch.dispatch({ type: E.HANGUP });
    speaker.finish(); clock.advance(300);
    expect(orch.getSnapshot().state).toBe(S.LOGGING);
    expect(rec.active).toBe(true);
    rec.say('feeder 2 under LC'); speaker.finish(); clock.advance(300);
    rec.say('haan');
    expect(saved).toEqual([{ substation: 'Dommasandra', feeder: 'F 2', status: 'underLC', notLogged: false }]);
  });
});

// Ask "Which operator? Say 1 to 4." and return the controller test rig with the mic open for the answer.
function askWhichOperator(settings = {}) {
  const t = setup({}, settings);
  if (settings.handsFree) t.voice.setHandsFree(true); else t.voice.tapMic();
  t.recognizer.say('call operator', 0.95);
  t.clock.advance(900); // grace window ends, the question is asked
  t.settle();
  return t;
}

describe('slot prompt: "Which operator? Say 1 to 4."', () => {
  it('asks the question and exposes it (with the role) for the on-screen 1-4 buttons', () => {
    const t = askWhichOperator();
    expect(t.last()).toBe('Which operator? Say 1 to 4.');
    expect(t.voice.getSnapshot().slotPrompt).toEqual({ intent: 'CALL', role: 'operator', number: null, question: 'Which operator? Say 1 to 4.' });
    expect(t.recognizer.active).toBe(true);
  });

  it('every spoken answer 1 to 4 works, including the sound-alikes "to" and "for"', () => {
    [['1', 1], ['One.', 1], ['won', 1], ['2', 2], ['to', 2], ['too', 2], ['3', 3], ['tree', 3], ['4', 4], ['for', 4], ['Four!', 4]].forEach(([said, n]) => {
      const t = askWhichOperator();
      t.recognizer.say(said);
      expect(`${said} -> ${t.orch.getSnapshot().ctx.pendingAction && t.orch.getSnapshot().ctx.pendingAction.slot}`).toBe(`${said} -> operator${n}`);
      expect(t.voice.getSnapshot().slotPrompt).toBeNull();
    });
  });

  it('uses a later alternative when #1 is wrong (Android: "tooo" then "2")', () => {
    const t = askWhichOperator();
    t.recognizer.sayAlts([['tooo', 0.6], ['2', 0.4], ['two', 0.3], ['to', 0.2], ['too', 0.1]]);
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator2');
    expect(t.voice.getSnapshot().heard.text).toBe('tooo'); // raw first alternative is shown
    expect(t.voice.getSnapshot().heard.alternatives).toEqual(['tooo', '2', 'two', 'to', 'too']);
  });

  it('shows the raw "Heard" text exactly as Chrome returned it', () => {
    const t = askWhichOperator();
    t.recognizer.say('Number 3.');
    expect(t.voice.getSnapshot().heard.text).toBe('Number 3.');
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator3');
  });

  it('accepts a stable interim result (unchanged for 300 ms) without waiting for isFinal', () => {
    const t = askWhichOperator();
    t.recognizer.interim('to');
    t.clock.advance(299);
    expect(t.state()).toBe(S.IDLE);
    t.clock.advance(5);
    expect(t.state()).toBe(S.CONFIRMING);
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator2');
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
  });

  it('a changing interim restarts the 300 ms wait; repeated identical interims do not', () => {
    const t = askWhichOperator();
    t.recognizer.interim('t'); t.clock.advance(200);
    t.recognizer.interim('to'); t.clock.advance(200);
    t.recognizer.interim('to'); t.clock.advance(50); // identical event: the timer keeps running
    expect(t.state()).toBe(S.IDLE);
    t.clock.advance(60);
    expect(t.state()).toBe(S.CONFIRMING);
  });

  it('interim results outside a slot prompt are still never acted on', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.interim('call operator 2');
    t.clock.advance(1000);
    expect(t.state()).toBe(S.IDLE);
  });

  it('hands-free: a low-confidence digit is accepted during the prompt (gate bypassed)', () => {
    const t = askWhichOperator({ handsFree: true });
    t.recognizer.say('3', 0.2);
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator3');
  });

  it('hands-free: casual chatter is still ignored during the prompt, and a stable interim digit works', () => {
    const t = askWhichOperator({ handsFree: true });
    t.recognizer.say('what a lovely day it is today my friend', 0.95);
    expect(t.state()).toBe(S.IDLE);
    expect(t.voice.getSnapshot().slotPrompt).toBeTruthy();
    t.clock.advance(450); // hands-free restarts the mic
    t.recognizer.interim('four');
    t.clock.advance(310);
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator4');
  });

  it('tapping an on-screen number completes the command and clears the prompt', () => {
    const t = askWhichOperator();
    t.voice.press({ type: E.VOICE_COMMAND, intent: 'CALL', slot: 'operator3' });
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator3');
    expect(t.voice.getSnapshot().slotPrompt).toBeNull();
  });

  it('"call lineman" then "2" gives Lineman 2', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.say('call lineman', 0.95); t.clock.advance(900); t.settle();
    expect(t.last()).toBe('Which lineman? Say 1 to 4.');
    t.recognizer.say('2');
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('lineman2');
  });

  it('the prompt expires after 15 s', () => {
    const t = askWhichOperator();
    t.clock.advance(15500);
    expect(t.voice.getSnapshot().slotPrompt).toBeNull();
  });
});
