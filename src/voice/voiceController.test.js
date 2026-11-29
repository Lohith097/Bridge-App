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
  sp.onSpeakingChange = (fn) => { sp.ls.add(fn); return () => sp.ls.delete(fn); };
  return sp;
}

function makeRecognizer(speaker) {
  const hs = { start: new Set(), end: new Set(), error: new Set(), result: new Set() };
  const rec = { supported: true, active: false, starts: [], listenedWhileSpeaking: 0, aborts: 0 };
  rec.on = (n, fn) => { hs[n].add(fn); return () => hs[n].delete(fn); };
  rec.start = (lang) => {
    if (speaker.speaking) rec.listenedWhileSpeaking += 1;
    rec.active = true; rec.starts.push(lang); hs.start.forEach((h) => h({ language: lang })); return true;
  };
  rec.stop = () => { rec.active = false; hs.end.forEach((h) => h({})); };
  rec.abort = () => { rec.aborts += 1; rec.active = false; hs.end.forEach((h) => h({})); };
  rec.isActive = () => rec.active;
  rec.say = (text, confidence = 0.9) => {
    rec.active = false;
    hs.result.forEach((h) => h({ transcript: text, confidence, alternatives: [{ transcript: text, confidence }] }));
    hs.end.forEach((h) => h({}));
  };
  rec.silence = () => { rec.active = false; hs.error.forEach((h) => h({ type: 'no-speech' })); hs.end.forEach((h) => h({})); };
  rec.fail = (type) => { rec.active = false; hs.error.forEach((h) => h({ type })); hs.end.forEach((h) => h({})); };
  return rec;
}

function setup(engineOpts = {}) {
  const clock = makeClock();
  const speaker = makeSpeaker();
  const tones = { played: [], play(n) { this.played.push(n); }, stopRing() {}, duck() {}, unlock() {} };
  const engine = createEngine('simulation', { setTimer: clock.setTimeout, clearTimer: clock.clearTimeout, random: () => 0.99, ...engineOpts });
  const orch = createOrchestrator({ engine, contacts: createContactsStore({ storage: null }), speaker, tones, timers: clock });
  const recognizer = makeRecognizer(speaker);
  const voice = createVoiceController({ orchestrator: orch, recognizer, speaker, tones, getSettings: () => ({ language: 'auto' }) });
  return { clock, speaker, tones, orch, recognizer, voice, state: () => orch.getSnapshot().state };
}

describe('voice controller', () => {
  it('mic tap, "Auto call Operator 1", then "Yes" runs the simulated flow', () => {
    const t = setup();
    t.voice.tapMic();
    expect(t.recognizer.starts).toEqual(['en-IN']);
    t.recognizer.say('Auto call Operator 1');
    expect(t.state()).toBe(S.CONFIRMING);
    expect(t.speaker.spoken.join(' ')).toContain('Calling Operator 1, Dommasandra');
    t.speaker.finish(); // Bridge has finished asking, so it listens by itself
    expect(t.recognizer.starts).toHaveLength(2);
    t.recognizer.say('yes');
    expect(t.state()).toBe(S.RINGING);
    t.clock.advance(3500);
    expect(t.state()).toBe(S.CONNECTED);
    expect(t.speaker.spoken[t.speaker.spoken.length - 1]).toBe('Operator 1 connected.');
  });

  it('never starts listening while Bridge is speaking', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call operator 2');
    expect(t.speaker.speaking).toBe(true);
    expect(t.recognizer.starts).toHaveLength(1); // deferred
    t.voice.tapMic(); // user taps during speech: skip speech, then listen
    expect(t.recognizer.starts).toHaveLength(2);
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
  });

  it('closes the mic if Bridge starts speaking while it is open, and resumes after', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call lineman 1');
    t.speaker.finish();
    expect(t.recognizer.active).toBe(true); // auto-listening for the answer
    t.orch.dispatch({ type: E.NO }); // "Cancelled." is spoken while the mic is open
    expect(t.recognizer.aborts).toBeGreaterThan(0);
    expect(t.recognizer.listenedWhileSpeaking).toBe(0);
  });

  it('silence in CONFIRMING for 8 seconds cancels, and nothing is dialled', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call operator 3');
    t.speaker.finish();
    t.recognizer.silence();
    expect(t.state()).toBe(S.CONFIRMING); // quiet: the timer decides
    t.clock.advance(8100);
    expect(t.state()).toBe(S.IDLE);
    expect(t.speaker.spoken[t.speaker.spoken.length - 1]).toBe('Cancelled.');
  });

  it('"no" cancels the confirmation', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call operator 3');
    t.speaker.finish();
    t.recognizer.say('beda');
    expect(t.state()).toBe(S.IDLE);
  });

  it('silence then mumbling: "Sorry, say again", rotate language, then buttons only', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.silence();
    expect(t.speaker.spoken[0]).toBe('Sorry, say again.');
    expect(t.voice.getSnapshot().buttonsOnly).toBe(false);
    t.speaker.finish();
    t.voice.tapMic();
    expect(t.recognizer.starts[1]).toBe('hi-IN'); // rotated
    t.recognizer.say('blah blah');
    expect(t.speaker.spoken[1]).toBe('Please tap.');
    expect(t.voice.getSnapshot().buttonsOnly).toBe(true);
  });

  it('a button tap re-enables voice after buttons-only', () => {
    const t = setup();
    t.voice.tapMic(); t.recognizer.silence(); t.speaker.finish();
    t.voice.tapMic(); t.recognizer.silence();
    expect(t.voice.getSnapshot().buttonsOnly).toBe(true);
    t.voice.press({ type: E.VOICE_COMMAND, intent: 'CALL', slot: 'operator1' });
    expect(t.voice.getSnapshot().buttonsOnly).toBe(false);
    expect(t.state()).toBe(S.CONFIRMING);
  });

  it('mic permission denied shows the banner and switches to buttons', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.fail('not-allowed');
    expect(t.voice.getSnapshot().banner).toBe('Allow the microphone');
    expect(t.voice.getSnapshot().buttonsOnly).toBe(true);
  });

  it('offline recognition shows the internet banner', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.fail('network');
    expect(t.voice.getSnapshot().banner).toBe('Voice needs internet in Chrome');
  });

  it('an unsupported browser disables the mic and shows the Chrome banner', () => {
    const t = setup();
    t.recognizer.supported = false;
    const voice = createVoiceController({ orchestrator: t.orch, recognizer: t.recognizer, speaker: t.speaker, tones: t.tones });
    voice.tapMic();
    expect(voice.getSnapshot().mic).toBe('disabled');
    expect(voice.getSnapshot().banner).toBe('Use Chrome on Android or desktop');
  });

  it('asks a follow-up question for "call operator for" and resolves it with "four"', () => {
    const t = setup();
    t.voice.tapMic();
    t.recognizer.say('call operator for');
    expect(t.state()).toBe(S.IDLE);
    expect(t.speaker.spoken[0]).toContain('Operator 4 or Operator 1');
    t.speaker.finish();
    expect(t.recognizer.active).toBe(true);
    t.recognizer.say('four');
    expect(t.state()).toBe(S.CONFIRMING);
    expect(t.orch.getSnapshot().ctx.pendingAction.slot).toBe('operator4');
  });

  it('First operator never answers: falls back to Operator 2 with spoken text', () => {
    const t = setup({ behaviour: SIM_BEHAVIOURS.FIRST_OPERATOR_NEVER });
    t.voice.tapMic();
    t.recognizer.say('operator ek ko lagao');
    t.speaker.finish();
    t.recognizer.say('haan');
    t.clock.advance(20100);
    expect(t.speaker.spoken).toContain('No answer, trying Operator 2.');
    t.clock.advance(3500);
    expect(t.state()).toBe(S.CONNECTED);
  });

  it('logging after hang up: feeder, status and yes by voice save the entry', () => {
    const saved = [];
    const t = setup();
    t.orch.destroy();
    const clock = makeClock();
    const engine = createEngine('simulation', { setTimer: clock.setTimeout, clearTimer: clock.clearTimeout });
    const orch = createOrchestrator({ engine, contacts: createContactsStore({ storage: null }), speaker: t.speaker, tones: t.tones, timers: clock, saveLog: (e) => saved.push(e) });
    const rec = makeRecognizer(t.speaker);
    createVoiceController({ orchestrator: orch, recognizer: rec, speaker: t.speaker, tones: t.tones });
    orch.dispatch({ type: E.VOICE_COMMAND, intent: 'CALL', slot: 'operator1' });
    orch.dispatch({ type: E.YES });
    clock.advance(3500);
    orch.dispatch({ type: E.HANGUP });
    t.speaker.finish();
    expect(orch.getSnapshot().state).toBe(S.LOGGING);
    expect(rec.active).toBe(true);
    rec.say('feeder 2 under LC');
    t.speaker.finish();
    rec.say('haan');
    expect(saved).toEqual([{ substation: 'Dommasandra', feeder: 'F 2', status: 'underLC', notLogged: false }]);
  });
});
