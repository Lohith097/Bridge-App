import { describe, it, expect } from 'vitest';
import { transition, createContext, statusText } from './stateMachine.js';
import { STATES as S, EVENTS as E, INTENTS as I, CALL_STATES as C } from './states.js';

const contacts = {
  operator1: { id: 'operator1', label: 'Dommasandra', backupId: 'operator2' },
  operator2: { id: 'operator2', label: 'Sarjapur', backupId: null },
  operator3: { id: 'operator3', label: 'Hebbal', backupId: null },
  operator4: { id: 'operator4', label: 'Whitefield', backupId: null },
  lineman1: { id: 'lineman1', label: 'Ravi, Sarjapur', backupId: null },
  lineman2: { id: 'lineman2', label: 'Suresh, Dommasandra', backupId: null },
};

// ---- helpers ----
const start = (o = {}) => ({ state: S.IDLE, ctx: createContext({ contacts, ...o }), effects: [], history: [] });
const step = (cur, ev) => {
  const r = transition(cur.state, ev, cur.ctx);
  return { state: r.state, ctx: r.ctx, effects: r.effects, history: [...cur.history, { ev, effects: r.effects }] };
};
const run = (events, cur = start()) => events.reduce(step, cur);

const callEv = (slot) => ({ type: E.VOICE_COMMAND, intent: I.CALL, slot });
const started = (callId, slot) => ({ type: E.DIAL_STARTED, callId, slot });
const answer = (callId) => ({ type: E.REMOTE_ANSWERED, callId });
const noAnswer = (callId) => ({ type: E.REMOTE_NO_ANSWER, callId });
const yes = { type: E.YES };

// Fully connect one call: call -> yes -> dial started -> answered.
const connect = (cur, slot, id) => run([callEv(slot), yes, started(id, slot), answer(id)], cur);
const spoken = (effects) => effects.filter((e) => e.type === 'speak').map((e) => e.text).join(' | ');
const ofType = (effects, type) => effects.filter((e) => e.type === type);

describe('calling', () => {
  it('asks for confirmation instead of dialling', () => {
    const r = run([callEv('operator1')]);
    expect(r.state).toBe(S.CONFIRMING);
    expect(spoken(r.effects)).toContain('Calling Operator 1, Dommasandra');
    expect(spoken(r.effects)).toContain('Say yes to call.');
    expect(ofType(r.effects, 'timer')[0]).toEqual({ type: 'timer', name: 'confirm', ms: 8000 });
    expect(ofType(r.effects, 'dial')).toHaveLength(0);
  });

  it('YES dials and starts the ring timer', () => {
    const r = run([callEv('operator1'), yes]);
    expect(r.state).toBe(S.RINGING);
    expect(ofType(r.effects, 'dial')).toEqual([{ type: 'dial', slot: 'operator1', authorizedBy: 'yes' }]);
    expect(ofType(r.effects, 'timer')[0]).toEqual({ type: 'timer', name: 'ring', ms: 20000 });
  });

  it('NO cancels and nothing is dialled', () => {
    const r = run([callEv('operator1'), { type: E.NO }]);
    expect(r.state).toBe(S.IDLE);
    expect(spoken(r.effects)).toBe('Cancelled.');
    expect(r.history.flatMap((h) => ofType(h.effects, 'dial'))).toHaveLength(0);
  });

  it('confirm timeout is treated as NO', () => {
    const r = run([callEv('operator1'), { type: E.TIMEOUT_CONFIRM }]);
    expect(r.state).toBe(S.IDLE);
    expect(ofType(r.effects, 'dial')).toHaveLength(0);
  });

  it('confirm timeout while a call is connected returns to CONNECTED without holding', () => {
    let r = connect(start(), 'lineman1', 'c1');
    r = run([callEv('operator1'), { type: E.TIMEOUT_CONFIRM }], r);
    expect(r.state).toBe(S.CONNECTED);
    expect(ofType(r.effects, 'hold')).toHaveLength(0);
    expect(r.ctx.calls[0].state).toBe(C.CONNECTED);
  });

  it('REMOTE_ANSWERED connects with a tone and speech', () => {
    const r = run([callEv('operator1'), yes, started('c1', 'operator1'), answer('c1')]);
    expect(r.state).toBe(S.CONNECTED);
    expect(spoken(r.effects)).toBe('Operator 1 connected.');
    expect(ofType(r.effects, 'tone')[0].name).toBe('connected');
    expect(r.ctx.calls[0].state).toBe(C.CONNECTED);
    expect(r.ctx.sessionSlots).toContain('operator1');
  });

  it('rejects an unknown slot without asking to dial', () => {
    const r = run([callEv('operator9')]);
    expect(r.state).toBe(S.IDLE);
    expect(ofType(r.effects, 'timer')).toHaveLength(0);
  });

  it('refuses a slot that is already on the line', () => {
    const r = run([callEv('operator1')], connect(start(), 'operator1', 'c1'));
    expect(r.state).toBe(S.CONNECTED);
    expect(spoken(r.effects)).toContain('already on the line');
  });
});

describe('no answer, busy and backup', () => {
  it('no answer with a backup dials the backup without a new YES', () => {
    const r = run([callEv('operator1'), yes, started('c1', 'operator1'), noAnswer('c1')]);
    expect(r.state).toBe(S.RINGING);
    expect(ofType(r.effects, 'hangup')).toEqual([{ type: 'hangup', callId: 'c1' }]);
    expect(ofType(r.effects, 'dial')).toEqual([{ type: 'dial', slot: 'operator2', authorizedBy: 'yes-chain' }]);
    expect(spoken(r.effects)).toBe('No answer, trying Operator 2.');
    expect(r.ctx.attempt).toBe('backup');
  });

  it('the Yes names the backup chain out loud', () => {
    const r = run([callEv('operator1')]);
    expect(spoken(r.effects)).toContain('If no answer I will try Operator 2.');
  });

  it('no answer on both goes to ERROR', () => {
    const r = run([callEv('operator1'), yes, started('c1', 'operator1'), noAnswer('c1'), started('c2', 'operator2'), noAnswer('c2')]);
    expect(r.state).toBe(S.ERROR);
    expect(spoken(r.effects)).toBe('No answer from both operators. Say retry or cancel.');
    expect(ofType(r.effects, 'tone')[0].name).toBe('error');
  });

  it('no answer with no backup configured goes to ERROR', () => {
    const r = run([callEv('operator2'), yes, started('c1', 'operator2'), noAnswer('c1')]);
    expect(r.state).toBe(S.ERROR);
    expect(spoken(r.effects)).toContain('No answer from Operator 2.');
  });

  it('busy is announced, then the backup rule applies', () => {
    const r = run([callEv('operator1'), yes, started('c1', 'operator1'), { type: E.REMOTE_BUSY, callId: 'c1' }]);
    expect(r.state).toBe(S.RINGING);
    expect(spoken(r.effects)).toBe('Operator 1 is busy, trying Operator 2.');
    expect(ofType(r.effects, 'dial')[0].slot).toBe('operator2');
  });

  it('ERROR then RETRY asks for a fresh confirmation (no dial)', () => {
    let r = run([callEv('operator2'), yes, started('c1', 'operator2'), noAnswer('c1')]);
    r = run([{ type: E.RETRY }], r);
    expect(r.state).toBe(S.CONFIRMING);
    expect(spoken(r.effects)).toContain('Calling Operator 2');
    expect(ofType(r.effects, 'dial')).toHaveLength(0);
  });

  it('ERROR then CANCEL returns to IDLE', () => {
    let r = run([callEv('operator2'), yes, started('c1', 'operator2'), noAnswer('c1')]);
    r = run([{ type: E.CANCEL }], r);
    expect(r.state).toBe(S.IDLE);
    expect(r.ctx.error).toBeNull();
  });
});

describe('hold, merge, add, drop', () => {
  it('calling while connected says Holding, but holds only after YES', () => {
    let r = connect(start(), 'lineman1', 'c1');
    r = run([callEv('operator1')], r);
    expect(r.state).toBe(S.CONFIRMING);
    expect(spoken(r.effects)).toContain('Holding Lineman 1.');
    expect(ofType(r.effects, 'hold')).toHaveLength(0);
    r = run([yes], r);
    const types = r.effects.map((e) => e.type);
    expect(types.indexOf('hold')).toBeGreaterThan(-1);
    expect(types.indexOf('hold')).toBeLessThan(types.indexOf('dial'));
    expect(ofType(r.effects, 'hold')[0].callId).toBe('c1');
    expect(r.state).toBe(S.RINGING);
    expect(r.ctx.calls[0].state).toBe(C.HELD);
  });

  it('HOLD puts the active call on hold and RESUME brings it back', () => {
    let r = connect(start(), 'lineman1', 'c1');
    r = run([{ type: E.HOLD }], r);
    expect(r.state).toBe(S.ON_HOLD);
    expect(spoken(r.effects)).toBe('Lineman 1 on hold.');
    r = run([{ type: E.RESUME }], r);
    expect(r.state).toBe(S.CONNECTED);
    expect(ofType(r.effects, 'resume')[0].callId).toBe('c1');
  });

  const twoCalls = (o) => {
    let r = connect(start(o), 'lineman1', 'c1');
    return run([callEv('operator1'), yes, started('c2', 'operator1'), answer('c2')], r);
  };

  it('second call answered without autoMerge asks the user to say merge', () => {
    const r = twoCalls();
    expect(r.state).toBe(S.CONNECTED);
    expect(spoken(r.effects)).toBe('Operator 1 connected. Say merge.');
    expect(r.ctx.calls.map((x) => x.state)).toEqual([C.HELD, C.CONNECTED]);
  });

  it('MERGE joins both calls', () => {
    const r = run([{ type: E.MERGE }], twoCalls());
    expect(r.state).toBe(S.MERGED);
    expect(ofType(r.effects, 'merge')).toHaveLength(1);
    expect(ofType(r.effects, 'tone')[0].name).toBe('merged');
    expect(spoken(r.effects)).toBe('Merged. Lineman 1 and Operator 1 are on the line.');
    expect(r.ctx.conference).toBe(true);
  });

  it('autoMerge merges as soon as the second call answers', () => {
    const r = twoCalls({ autoMerge: true });
    expect(r.state).toBe(S.MERGED);
    expect(ofType(r.effects, 'merge')).toHaveLength(1);
    expect(spoken(r.effects)).toContain('Merged.');
  });

  it('MERGE with a single call does nothing', () => {
    const r = run([{ type: E.MERGE }], connect(start(), 'lineman1', 'c1'));
    expect(r.state).toBe(S.CONNECTED);
    expect(ofType(r.effects, 'merge')).toHaveLength(0);
    expect(spoken(r.effects)).toContain('Nothing to merge');
  });

  it('ADD in a conference confirms, dials, and merges the newcomer', () => {
    let r = run([{ type: E.MERGE }], twoCalls());
    r = run([{ type: E.ADD, slot: 'lineman2' }], r);
    expect(r.state).toBe(S.CONFIRMING);
    expect(spoken(r.effects)).toContain('Adding Lineman 2');
    r = run([yes], r);
    expect(ofType(r.effects, 'hold')).toHaveLength(0);
    expect(ofType(r.effects, 'dial')[0].slot).toBe('lineman2');
    r = run([started('c3', 'lineman2'), answer('c3')], r);
    expect(r.state).toBe(S.MERGED);
    expect(ofType(r.effects, 'merge')).toHaveLength(1);
    expect(r.ctx.calls.filter((x) => x.state === C.MERGED)).toHaveLength(3);
  });

  it('DROP keeps MERGED with 3 and falls back to CONNECTED with 2 left to 1', () => {
    let r = run([{ type: E.MERGE }], twoCalls());
    r = run([{ type: E.ADD, slot: 'lineman2' }, yes, started('c3', 'lineman2'), answer('c3')], r);
    r = run([{ type: E.DROP, slot: 'lineman2' }], r);
    expect(r.state).toBe(S.MERGED);
    expect(spoken(r.effects)).toBe('Dropped Lineman 2.');
    expect(ofType(r.effects, 'hangup')[0].callId).toBe('c3');
    r = run([{ type: E.DROP, slot: 'operator1' }], r);
    expect(r.state).toBe(S.CONNECTED);
    expect(r.ctx.conference).toBe(false);
  });

  it('failed second call and CANCEL resumes the held first call', () => {
    let r = connect(start(), 'lineman1', 'c1');
    r = run([callEv('operator2'), yes, started('c2', 'operator2'), noAnswer('c2')], r);
    expect(r.state).toBe(S.ERROR);
    r = run([{ type: E.CANCEL }], r);
    expect(r.state).toBe(S.CONNECTED);
    expect(ofType(r.effects, 'resume')[0].callId).toBe('c1');
  });

  it('remote hang up of one party in a conference keeps the other', () => {
    let r = run([{ type: E.MERGE }], twoCalls());
    r = run([{ type: E.REMOTE_ENDED, callId: 'c2' }], r);
    expect(r.state).toBe(S.CONNECTED);
    expect(spoken(r.effects)).toBe('Operator 1 hung up.');
  });
});

describe('hang up and logging', () => {
  const merged = () => {
    let r = connect(start(), 'operator1', 'c1');
    r = run([callEv('lineman1'), yes, started('c2', 'lineman1'), answer('c2'), { type: E.MERGE }], r);
    return r;
  };

  it('HANGUP ends every call and starts logging', () => {
    const r = run([{ type: E.HANGUP }], merged());
    expect(r.state).toBe(S.LOGGING);
    expect(ofType(r.effects, 'hangup')).toHaveLength(2);
    expect(spoken(r.effects)).toBe('Call ended. Which feeder?');
    expect(r.ctx.logDraft.substation).toBe('Dommasandra');
    expect(r.ctx.calls).toHaveLength(0);
  });

  it('last remote party leaving also starts logging', () => {
    const r = run([{ type: E.REMOTE_ENDED, callId: 'c1' }], connect(start(), 'lineman1', 'c1'));
    expect(r.state).toBe(S.LOGGING);
  });

  it('hanging up a call that never connected does not start logging', () => {
    const r = run([callEv('operator1'), yes, started('c1', 'operator1'), { type: E.HANGUP }]);
    expect(r.state).toBe(S.IDLE);
    expect(ofType(r.effects, 'hangup')).toHaveLength(1);
  });

  it('feeder, status, yes saves the entry', () => {
    let r = run([{ type: E.HANGUP }], merged());
    r = run([{ type: E.LOG_FEEDER, feeder: 2 }], r);
    expect(spoken(r.effects)).toBe('Feeder F 2. Tripped, Under LC, or Charged?');
    r = run([{ type: E.LOG_STATUS, status: 'underLC' }], r);
    expect(spoken(r.effects)).toBe('Logging Dommasandra, F 2, Under LC. Say yes to save.');
    r = run([{ type: E.LOG_CONFIRM, yes: true }], r);
    expect(r.state).toBe(S.IDLE);
    expect(ofType(r.effects, 'saveLog')[0].entry).toEqual({ substation: 'Dommasandra', feeder: 'F 2', status: 'underLC', notLogged: false });
    expect(spoken(r.effects)).toBe('Saved.');
  });

  it('spoken YES (via VOICE_COMMAND) confirms the log too', () => {
    let r = run([{ type: E.HANGUP }, { type: E.LOG_FEEDER, feeder: 'F 5' }, { type: E.LOG_STATUS, status: 'tripped' }], merged());
    r = run([{ type: E.VOICE_COMMAND, intent: I.YES }], r);
    expect(r.state).toBe(S.IDLE);
    expect(ofType(r.effects, 'saveLog')[0].entry.feeder).toBe('F 5');
  });

  it('log confirm NO goes back to the feeder step and saves nothing', () => {
    let r = run([{ type: E.HANGUP }, { type: E.LOG_FEEDER, feeder: 2 }, { type: E.LOG_STATUS, status: 'charged' }], merged());
    r = run([{ type: E.LOG_CONFIRM, yes: false }], r);
    expect(r.state).toBe(S.LOGGING);
    expect(r.ctx.logDraft.step).toBe('feeder');
    expect(r.ctx.logDraft.feeder).toBeNull();
    expect(spoken(r.effects)).toBe('Okay. Which feeder?');
    expect(ofType(r.effects, 'saveLog')).toHaveLength(0);
  });

  it('LOG_SKIP saves an entry flagged as not logged', () => {
    const r = run([{ type: E.LOG_SKIP }], run([{ type: E.HANGUP }], merged()));
    expect(r.state).toBe(S.IDLE);
    expect(ofType(r.effects, 'saveLog')[0].entry.notLogged).toBe(true);
    expect(spoken(r.effects)).toBe('Skipped.');
  });

  it('rejects feeders outside 1 to 20 and status before feeder', () => {
    let r = run([{ type: E.HANGUP }], merged());
    r = run([{ type: E.LOG_FEEDER, feeder: 25 }], r);
    expect(r.ctx.logDraft.feeder).toBeNull();
    expect(spoken(r.effects)).toContain('1 to 20');
    r = run([{ type: E.LOG_STATUS, status: 'tripped' }], r);
    expect(r.ctx.logDraft.step).toBe('feeder');
  });
});

describe('failures, errors, routing and safety', () => {
  it('one recognition failure asks again; two switch to buttons only', () => {
    let r = run([{ type: E.RECOGNITION_FAIL }]);
    expect(spoken(r.effects)).toBe('Sorry, say again.');
    expect(r.ctx.buttonsOnly).toBe(false);
    r = run([{ type: E.RECOGNITION_FAIL }], r);
    expect(r.state).toBe(S.IDLE);
    expect(r.ctx.buttonsOnly).toBe(true);
    expect(spoken(r.effects)).toBe('Please tap.');
  });

  it('a successful action turns voice back on', () => {
    let r = run([{ type: E.RECOGNITION_FAIL }, { type: E.RECOGNITION_FAIL }]);
    r = run([callEv('operator1')], r);
    expect(r.ctx.buttonsOnly).toBe(false);
    expect(r.ctx.failCount).toBe(0);
  });

  it('ERROR event shows the error and RESET clears everything', () => {
    let r = run([{ type: E.ERROR, message: 'Engine broke.' }], connect(start(), 'lineman1', 'c1'));
    expect(r.state).toBe(S.ERROR);
    expect(ofType(r.effects, 'tone')[0].name).toBe('error');
    expect(spoken(r.effects)).toContain('Engine broke.');
    r = run([{ type: E.RESET }], r);
    expect(r.state).toBe(S.IDLE);
    expect(r.ctx.calls).toHaveLength(0);
    expect(ofType(r.effects, 'hangup')).toHaveLength(1);
  });

  it('VOICE_COMMAND intents are routed to the matching events', () => {
    let r = run([callEv('operator1'), { type: E.VOICE_COMMAND, intent: I.YES }]);
    expect(r.state).toBe(S.RINGING);
    r = run([{ type: E.VOICE_COMMAND, intent: I.NO }], run([callEv('operator2')]));
    expect(r.state).toBe(S.IDLE);
  });

  it('YES and NO are ignored when nothing is pending', () => {
    const r = run([yes, { type: E.NO }]);
    expect(r.state).toBe(S.IDLE);
    expect(r.effects).toHaveLength(0);
  });

  it('does not mutate the context it was given', () => {
    const ctx = createContext({ contacts });
    const before = JSON.stringify(ctx);
    transition(S.IDLE, callEv('operator1'), ctx);
    transition(S.IDLE, { type: E.RECOGNITION_FAIL }, ctx);
    expect(JSON.stringify(ctx)).toBe(before);
  });

  it('statusText describes the state for the UI', () => {
    expect(statusText(S.IDLE, createContext())).toBe('Ready');
    const r = run([callEv('operator1'), yes, started('c1', 'operator1')]);
    expect(statusText(r.state, r.ctx)).toBe('Ringing Operator 1');
  });

  it('NOTHING DIALS WITHOUT YES: no event from any state with a fresh context produces a dial', () => {
    const events = Object.values(E).flatMap((type) => [
      { type, slot: 'operator1', callId: 'c1', feeder: 2, status: 'tripped', yes: true, message: 'x' },
      ...Object.values(I).map((intent) => ({ type, intent, slot: 'operator1', callId: 'c1' })),
    ]);
    for (const state of Object.values(S)) {
      for (const ev of events) {
        const r = transition(state, ev, createContext({ contacts }));
        expect(r.effects.filter((e) => e.type === 'dial')).toHaveLength(0);
      }
    }
  });

  it('dial effects only appear on YES or the authorised backup step, across a long scenario', () => {
    const script = [
      callEv('operator1'), { type: E.TIMEOUT_CONFIRM }, callEv('operator1'), yes, started('c1', 'operator1'),
      noAnswer('c1'), started('c2', 'operator2'), noAnswer('c2'), { type: E.RETRY }, yes, started('c3', 'operator1'),
      answer('c3'), callEv('lineman1'), { type: E.NO }, callEv('lineman1'), yes, started('c4', 'lineman1'), answer('c4'),
      { type: E.MERGE }, { type: E.ADD, slot: 'lineman2' }, yes, started('c5', 'lineman2'), answer('c5'), { type: E.HANGUP },
    ];
    const r = run(script);
    const dials = r.history.filter((h) => ofType(h.effects, 'dial').length);
    expect(dials.length).toBeGreaterThan(3);
    dials.forEach((h) => {
      const d = ofType(h.effects, 'dial')[0];
      const ok = h.ev.type === E.YES ? d.authorizedBy === 'yes' : h.ev.type === E.REMOTE_NO_ANSWER && d.authorizedBy === 'yes-chain';
      expect(ok).toBe(true);
    });
  });
});
