import { describe, it, expect } from 'vitest';
import { createEngine, assertEngine } from './callEngine.js';
import { SIM_BEHAVIOURS } from './simEngine.js';
import { createContactsStore } from './contactsStore.js';
import { createOrchestrator } from './orchestrator.js';
import { STATES as S, EVENTS as E, INTENTS as I } from './states.js';

// A manual clock so no test waits for real time.
function makeClock() {
  let now = 0;
  let id = 0;
  const q = new Map();
  return {
    setTimeout: (fn, ms) => { const h = ++id; q.set(h, { at: now + ms, fn }); return h; },
    clearTimeout: (h) => { q.delete(h); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let best = null;
        let bestH = null;
        for (const [h, t] of q) if (t.at <= end && (!best || t.at < best.at)) { best = t; bestH = h; }
        if (!best) break;
        q.delete(bestH);
        now = best.at;
        best.fn();
      }
      now = end;
    },
  };
}

function setup(engineOpts = {}, settings = {}) {
  const clock = makeClock();
  const engine = createEngine('simulation', { setTimer: clock.setTimeout, clearTimer: clock.clearTimeout, random: () => 0.99, ...engineOpts });
  const contacts = createContactsStore({ storage: null });
  const orch = createOrchestrator({ engine, contacts, timers: clock, settings });
  const call = (slot) => orch.dispatch({ type: E.VOICE_COMMAND, intent: I.CALL, slot });
  return { clock, engine, contacts, orch, call };
}

describe('simulation engine', () => {
  it('implements the CallEngine interface and refuses the live mode for now', () => {
    expect(assertEngine(createEngine('simulation')).mode).toBe('simulation');
    expect(() => createEngine('live')).toThrow();
    expect(() => assertEngine({})).toThrow();
  });

  it('rings, then answers after 3 seconds', () => {
    const { clock, engine } = setup();
    const seen = [];
    engine.on('ringing', (e) => seen.push(['ringing', e.callId]));
    engine.on('answered', (e) => seen.push(['answered', e.callId]));
    const id = engine.dial('lineman1');
    clock.advance(500);
    expect(seen).toEqual([['ringing', id]]);
    clock.advance(2600);
    expect(seen[1]).toEqual(['answered', id]);
    expect(engine.participants()).toEqual([{ callId: id, slotId: 'lineman1', state: 'connected' }]);
  });

  it('firstOperatorNeverAnswers keeps Operator 1 ringing forever', () => {
    const { clock, engine } = setup({ behaviour: SIM_BEHAVIOURS.FIRST_OPERATOR_NEVER });
    const answered = [];
    engine.on('answered', (e) => answered.push(e.slotId));
    engine.dial('operator1');
    engine.dial('operator2');
    clock.advance(60000);
    expect(answered).toEqual(['operator2']);
  });

  it('randomNoAnswer emits noAnswer when the dice say so', () => {
    const { clock, engine } = setup({ behaviour: SIM_BEHAVIOURS.RANDOM_NO_ANSWER, random: () => 0.1 });
    const out = [];
    engine.on('noAnswer', (e) => out.push(e.callId));
    const id = engine.dial('operator3');
    clock.advance(10000);
    expect(out).toEqual([id]);
  });

  it('hold, resume and merge change participant states', () => {
    const { clock, engine } = setup();
    const a = engine.dial('lineman1');
    const b = engine.dial('operator1');
    clock.advance(3500);
    engine.hold(a);
    expect(engine.participants()[0].state).toBe('held');
    engine.resume(a);
    engine.merge();
    expect(engine.participants().map((p) => p.state)).toEqual(['merged', 'merged']);
    expect(b).not.toBe(a);
  });
});

describe('contacts store', () => {
  it('seeds 8 slots with fake numbers and updates them', () => {
    const store = createContactsStore({ storage: null });
    expect(store.getAll()).toHaveLength(8);
    expect(store.get('operator1').backupId).toBe('operator2');
    store.update('operator3', { label: 'Hebbal MUSS', backupId: 'operator4' });
    expect(store.get('operator3')).toEqual({ id: 'operator3', label: 'Hebbal MUSS', phone: '0000000003', backupId: 'operator4' });
    expect(() => store.update('operator3', { backupId: 'operator3' })).toThrow();
    expect(() => store.update('nobody', {})).toThrow();
    store.reset();
    expect(store.get('operator3').label).toBe('Hebbal');
  });

  it('persists through a storage object and survives a broken one', () => {
    const data = {};
    const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
    createContactsStore({ storage }).update('lineman1', { phone: '123' });
    expect(createContactsStore({ storage }).get('lineman1').phone).toBe('123');
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    const store = createContactsStore({ storage: broken });
    store.update('lineman1', { phone: '999' });
    expect(store.get('lineman1').phone).toBe('999');
  });

  it('exposes a context map for the state machine', () => {
    const ctx = createContactsStore({ storage: null }).toContext();
    expect(ctx.operator1).toEqual({ id: 'operator1', label: 'Dommasandra', backupId: 'operator2' });
  });
});

describe('orchestrator with the simulation engine', () => {
  it('runs call, hold-and-call, merge and hang up into logging', () => {
    const { clock, orch, call, engine } = setup();
    expect(call('lineman1').state).toBe(S.CONFIRMING);
    expect(orch.dispatch({ type: E.YES }).state).toBe(S.RINGING);
    clock.advance(3500);
    expect(orch.getSnapshot().state).toBe(S.CONNECTED);
    call('operator2');
    orch.dispatch({ type: E.YES });
    expect(engine.participants().map((p) => p.state).sort()).toEqual(['held', 'ringing']);
    clock.advance(3500);
    expect(orch.getSnapshot().status).toBe('Connected Operator 2');
    expect(orch.dispatch({ type: E.MERGE }).state).toBe(S.MERGED);
    expect(engine.participants().every((p) => p.state === 'merged')).toBe(true);
    expect(orch.dispatch({ type: E.HANGUP }).state).toBe(S.LOGGING);
    expect(engine.participants()).toHaveLength(0);
  });

  it('autoMerge setting merges without a command', () => {
    const { clock, orch, call } = setup({}, { autoMerge: true });
    call('lineman1'); orch.dispatch({ type: E.YES }); clock.advance(3500);
    call('operator2'); orch.dispatch({ type: E.YES }); clock.advance(3500);
    expect(orch.getSnapshot().state).toBe(S.MERGED);
  });

  it('Operator 1 never answers: ring timeout triggers the backup, which connects', () => {
    const { clock, orch, call, engine } = setup({ behaviour: SIM_BEHAVIOURS.FIRST_OPERATOR_NEVER });
    call('operator1');
    orch.dispatch({ type: E.YES });
    clock.advance(19000);
    expect(orch.getSnapshot().status).toBe('Ringing Operator 1');
    clock.advance(1500);
    expect(orch.getSnapshot().status).toBe('Ringing Operator 2');
    expect(orch.getSnapshot().ctx.attempt).toBe('backup');
    clock.advance(3500);
    expect(orch.getSnapshot().state).toBe(S.CONNECTED);
    expect(engine.participants().map((p) => p.slotId)).toEqual(['operator2']);
  });

  it('both operators silent ends in ERROR, and silence at the confirm step dials nothing', () => {
    const { clock, orch, call, engine } = setup({ behaviour: SIM_BEHAVIOURS.FIRST_OPERATOR_NEVER });
    orch.updateSettings({ ringTimeoutMs: 5000 });
    call('operator1'); clock.advance(8100);
    expect(orch.getSnapshot().state).toBe(S.IDLE);
    expect(engine.participants()).toHaveLength(0);
    // Operator 2 answers after 3 s, so make it silent too with a 1 s ring timeout.
    orch.updateSettings({ ringTimeoutMs: 1000 });
    call('operator1'); orch.dispatch({ type: E.YES });
    clock.advance(1100);
    clock.advance(1100);
    expect(orch.getSnapshot().state).toBe(S.ERROR);
  });

  it('notifies subscribers and passes saved logs out', () => {
    const saved = [];
    const clock = makeClock();
    const engine = createEngine('simulation', { setTimer: clock.setTimeout, clearTimer: clock.clearTimeout });
    const orch = createOrchestrator({ engine, contacts: createContactsStore({ storage: null }), timers: clock, saveLog: (e) => saved.push(e) });
    let n = 0;
    const off = orch.subscribe(() => { n += 1; });
    orch.dispatch({ type: E.VOICE_COMMAND, intent: I.CALL, slot: 'operator1' });
    orch.dispatch({ type: E.YES });
    clock.advance(3500);
    orch.dispatch({ type: E.HANGUP });
    orch.dispatch({ type: E.LOG_FEEDER, feeder: 3 });
    orch.dispatch({ type: E.LOG_STATUS, status: 'charged' });
    orch.dispatch({ type: E.YES });
    expect(n).toBeGreaterThan(5);
    expect(saved).toEqual([{ substation: 'Dommasandra', feeder: 'F 3', status: 'charged', notLogged: false }]);
    off();
  });
});
