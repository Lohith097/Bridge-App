// Pure state machine: transition(state, event, ctx) -> { state, ctx, effects }
// No timers, no I/O, no mutation of the inputs. The orchestrator runs the effects.
//
// Effects (plain objects):
//   { type: 'speak', text }            { type: 'tone', name }
//   { type: 'dial', slot, authorizedBy }   authorizedBy is 'yes' or 'yes-chain' (backup named in the original Yes)
//   { type: 'hangup', callId }         { type: 'hold', callId }     { type: 'resume', callId }
//   { type: 'merge' }                  { type: 'saveLog', entry }
//   { type: 'timer', name, ms }        { type: 'clearTimer', name }

import {
  STATES as S,
  EVENTS as E,
  INTENTS as I,
  CALL_STATES as C,
  LOG_STEPS as L,
  LOG_STATUS_LABEL,
  SLOT_IDS,
} from './states.js';

// ---------- small helpers ----------

const speak = (text) => ({ type: 'speak', text });
const tone = (name) => ({ type: 'tone', name });
const timer = (name, ms) => ({ type: 'timer', name, ms });
const clear = (name) => ({ type: 'clearTimer', name });
const res = (state, effects = []) => ({ state, effects });
const say = (state, text, toneName) => res(state, toneName ? [tone(toneName), speak(text)] : [speak(text)]);

export function slotName(id) {
  const m = /^(operator|lineman)(\d+)$/.exec(id || '');
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}` : String(id || '');
}

function describe(c, id) {
  const label = c.contacts && c.contacts[id] && c.contacts[id].label;
  return label ? `${slotName(id)}, ${label}` : slotName(id);
}

function joinNames(list) {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

const emptyDraft = () => ({ substation: '', feeder: null, status: null, step: L.FEEDER });

export function createContext(overrides = {}) {
  return {
    pendingAction: null, // { kind: 'call'|'add', slot, chain, holdCallId }
    dialing: null, // { slot, origSlot, chain } while a dial is in progress
    calls: [], // [{ id, slot, state }]
    activeCallId: null,
    attempt: 'primary', // 'primary' | 'backup'
    failCount: 0,
    buttonsOnly: false,
    conference: false,
    sessionSlots: [], // slots that actually connected in this session (used for the log's substation)
    logDraft: emptyDraft(),
    error: null, // { message, retrySlot }
    // Config, synced in by the orchestrator before each transition:
    autoMerge: false,
    ringTimeoutMs: 20000,
    confirmMs: 8000,
    contacts: {}, // { operator1: { id, label, backupId }, ... }
    ...overrides,
  };
}

function cloneCtx(ctx) {
  return {
    ...ctx,
    calls: ctx.calls.map((x) => ({ ...x })),
    sessionSlots: [...ctx.sessionSlots],
    logDraft: { ...ctx.logDraft },
    pendingAction: ctx.pendingAction ? { ...ctx.pendingAction } : null,
    dialing: ctx.dialing ? { ...ctx.dialing } : null,
    error: ctx.error ? { ...ctx.error } : null,
  };
}

const byId = (c, id) => c.calls.find((x) => x.id === id);

// Fix derived fields after calls change.
function normalize(c) {
  const merged = c.calls.filter((x) => x.state === C.MERGED);
  if (merged.length < 2) {
    merged.forEach((x) => { x.state = C.CONNECTED; });
    c.conference = false;
  }
  if (!c.calls.length) c.conference = false;
  const active = c.calls.find((x) => x.state === C.CONNECTED || x.state === C.MERGED);
  c.activeCallId = active ? active.id : null;
}

// Which state do the current calls put us in?
function settle(c) {
  normalize(c);
  if (!c.calls.length) return S.IDLE;
  if (c.conference) return S.MERGED;
  if (c.calls.some((x) => x.state === C.CONNECTED)) return S.CONNECTED;
  if (c.calls.some((x) => x.state === C.HELD)) return S.ON_HOLD;
  return c.calls.some((x) => x.state === C.RINGING) ? S.RINGING : S.IDLE;
}

export function statusText(state, ctx) {
  const calls = ctx.calls || [];
  const names = (st) => joinNames(calls.filter((x) => x.state === st).map((x) => slotName(x.slot)));
  switch (state) {
    case S.IDLE: return 'Ready';
    case S.CONFIRMING: {
      const p = ctx.pendingAction;
      return p ? `Confirm: ${p.kind === 'add' ? 'add' : 'call'} ${slotName(p.slot)}?` : 'Confirm?';
    }
    case S.RINGING: {
      const r = calls.find((x) => x.state === C.RINGING);
      const slot = r ? r.slot : ctx.dialing && ctx.dialing.slot;
      return slot ? `Ringing ${slotName(slot)}` : 'Ringing';
    }
    case S.CONNECTED: return `Connected ${names(C.CONNECTED)}`;
    case S.ON_HOLD: return `${names(C.HELD)} on hold`;
    case S.MERGED: return `Merged: ${joinNames(calls.map((x) => slotName(x.slot)))}`;
    case S.LOGGING: {
      const step = ctx.logDraft.step;
      return step === L.FEEDER ? 'Which feeder?' : step === L.STATUS ? 'Which status?' : 'Save this entry?';
    }
    case S.ERROR: return ctx.error ? ctx.error.message : 'Error';
    default: return '';
  }
}

// ---------- the public function ----------

// Events that do not count as "a successful action" when deciding to leave buttons-only mode.
const NOT_SUCCESS = new Set([
  E.RECOGNITION_FAIL, E.ERROR, E.TIMEOUT_CONFIRM, E.DIAL_STARTED, E.REMOTE_RINGING,
  E.REMOTE_ANSWERED, E.REMOTE_NO_ANSWER, E.REMOTE_BUSY, E.REMOTE_ENDED,
]);

export function transition(state, event, ctx = createContext()) {
  const ev = typeof event === 'string' ? { type: event } : event;
  const c = cloneCtx(ctx);
  const out = route(state, ev, c);
  if (!NOT_SUCCESS.has(ev.type)) {
    c.failCount = 0;
    c.buttonsOnly = false;
  }
  return { state: out.state, ctx: c, effects: out.effects };
}

const INTENT_EVENT = {
  [I.YES]: E.YES, [I.NO]: E.NO, [I.MERGE]: E.MERGE, [I.HOLD]: E.HOLD, [I.RESUME]: E.RESUME,
  [I.ADD]: E.ADD, [I.DROP]: E.DROP, [I.HANGUP]: E.HANGUP, [I.RETRY]: E.RETRY, [I.CANCEL]: E.CANCEL,
  [I.SKIP]: E.LOG_SKIP, [I.FEEDER]: E.LOG_FEEDER, [I.STATUS]: E.LOG_STATUS,
};

function route(state, ev, c) {
  switch (ev.type) {
    case E.RESET: return doReset(c);
    case E.ERROR: return toError(c, ev.message || 'Something went wrong.', null);
    case E.RECOGNITION_FAIL: return recognitionFail(state, c);
    case E.VOICE_COMMAND: return voice(state, ev, c);
    case E.ADD: return startCall(state, ev, c);

    case E.YES:
      if (state === S.CONFIRMING) return confirmYes(c);
      if (state === S.LOGGING && c.logDraft.step === L.CONFIRM) return logConfirm(c, true);
      return res(state);
    case E.NO:
      if (state === S.CONFIRMING) return cancelPending(c);
      if (state === S.LOGGING && c.logDraft.step === L.CONFIRM) return logConfirm(c, false);
      return res(state);
    case E.TIMEOUT_CONFIRM:
      return state === S.CONFIRMING ? cancelPending(c) : res(state);
    case E.CANCEL:
      if (state === S.CONFIRMING) return cancelPending(c);
      if (state === S.ERROR) return errorCancel(c);
      return res(state);
    case E.RETRY:
      return state === S.ERROR ? retry(c) : res(state);

    case E.DIAL_STARTED: return dialStarted(state, ev, c);
    case E.REMOTE_RINGING: return state === S.RINGING ? res(state, [tone('ring')]) : res(state);
    case E.REMOTE_ANSWERED: return answered(state, ev, c);
    case E.REMOTE_NO_ANSWER: return noAnswer(state, ev, c, 'noAnswer');
    case E.REMOTE_BUSY: return noAnswer(state, ev, c, 'busy');
    case E.REMOTE_ENDED: return remoteEnded(state, ev, c);

    case E.HOLD: return hold(state, c);
    case E.RESUME: return resume(state, ev, c);
    case E.MERGE: return merge(state, c);
    case E.DROP: return drop(state, ev, c);
    case E.HANGUP: return hangup(state, c);

    case E.LOG_FEEDER: return logFeeder(state, ev, c);
    case E.LOG_STATUS: return logStatus(state, ev, c);
    case E.LOG_CONFIRM: return state === S.LOGGING && c.logDraft.step === L.CONFIRM ? logConfirm(c, ev.yes === true) : res(state);
    case E.LOG_SKIP: return logSkip(state, c);
    default: return res(state);
  }
}

function voice(state, ev, c) {
  if (ev.intent === I.CALL) return startCall(state, ev, c);
  const mapped = INTENT_EVENT[ev.intent];
  return mapped ? route(state, { ...ev, type: mapped }, c) : res(state);
}

// ---------- calling ----------

function startCall(state, ev, c) {
  if (!SLOT_IDS.includes(ev.slot)) return say(state, 'Say operator or lineman, and a number.');
  if (state === S.LOGGING) return say(state, 'Finish logging first. Say skip to skip.');
  if (state === S.RINGING) return say(state, 'Please wait for the call to connect.');
  if (state === S.ERROR) return say(state, 'Say retry or cancel.');
  if (c.calls.some((x) => x.slot === ev.slot)) return say(state, `${slotName(ev.slot)} is already on the line.`);
  return beginConfirm(c, ev.slot);
}

// Nothing is dialled here. We only ask, and wait for YES.
function beginConfirm(c, slot) {
  const isAdd = c.conference;
  const active = isAdd ? null : c.calls.find((x) => x.state === C.CONNECTED);
  const backupId = (c.contacts[slot] && c.contacts[slot].backupId) || null;
  const chain = !!backupId && backupId !== slot && !c.calls.some((x) => x.slot === backupId);
  c.pendingAction = {
    kind: isAdd ? 'add' : 'call',
    slot,
    chain,
    holdCallId: active ? active.id : null,
  };
  const lead = active ? `Holding ${slotName(active.slot)}. ` : '';
  const tail = chain ? ` If no answer I will try ${slotName(backupId)}.` : '';
  return res(S.CONFIRMING, [
    speak(`${lead}${isAdd ? 'Adding' : 'Calling'} ${describe(c, slot)}.${tail} Say yes to call.`),
    timer('confirm', c.confirmMs),
  ]);
}

// The only place a primary dial is produced.
function confirmYes(c) {
  const p = c.pendingAction;
  if (!p) return res(settle(c));
  c.pendingAction = null;
  const effects = [clear('confirm')];
  if (p.holdCallId) {
    const h = byId(c, p.holdCallId);
    if (h && h.state === C.CONNECTED) {
      h.state = C.HELD;
      effects.push({ type: 'hold', callId: h.id });
    }
  }
  c.dialing = { slot: p.slot, origSlot: p.slot, chain: p.chain };
  c.attempt = 'primary';
  normalize(c);
  effects.push(
    speak(`Ringing ${slotName(p.slot)}.`),
    { type: 'dial', slot: p.slot, authorizedBy: 'yes' },
    timer('ring', c.ringTimeoutMs),
  );
  return res(S.RINGING, effects);
}

function cancelPending(c) {
  c.pendingAction = null;
  return res(settle(c), [clear('confirm'), speak('Cancelled.')]);
}

function dialStarted(state, ev, c) {
  if (state !== S.RINGING) return res(state, [{ type: 'hangup', callId: ev.callId }]);
  c.calls.push({ id: ev.callId, slot: ev.slot, state: C.RINGING });
  return res(S.RINGING);
}

function answered(state, ev, c) {
  const call = byId(c, ev.callId);
  if (!call || call.state !== C.RINGING) return res(state);
  const name = slotName(call.slot);
  const effects = [clear('ring')];
  call.state = C.CONNECTED;
  c.dialing = null;
  c.attempt = 'primary';
  if (!c.sessionSlots.includes(call.slot)) c.sessionSlots.push(call.slot);

  if (c.conference) {
    call.state = C.MERGED;
    normalize(c);
    return res(S.MERGED, [...effects, { type: 'merge' }, tone('merged'), speak(`${name} added to the line.`)]);
  }
  const hasHeld = c.calls.some((x) => x !== call && x.state === C.HELD);
  if (hasHeld && c.autoMerge) {
    const m = mergeAll(c);
    return res(S.MERGED, [...effects, ...m.effects]);
  }
  normalize(c);
  if (hasHeld) return res(S.CONNECTED, [...effects, tone('connected'), speak(`${name} connected. Say merge.`)]);
  return res(S.CONNECTED, [...effects, tone('connected'), speak(`${name} connected.`)]);
}

function noAnswer(state, ev, c, reason) {
  const call = byId(c, ev.callId);
  if (!call || call.state !== C.RINGING) return res(state);
  const d = c.dialing || { slot: call.slot, origSlot: call.slot, chain: false };
  const name = slotName(call.slot);
  const effects = [clear('ring'), { type: 'hangup', callId: call.id }];
  c.calls = c.calls.filter((x) => x !== call);

  const backupId = c.contacts[call.slot] && c.contacts[call.slot].backupId;
  const canBackup = d.chain && c.attempt === 'primary' && backupId && !c.calls.some((x) => x.slot === backupId);
  if (canBackup) {
    c.attempt = 'backup';
    c.dialing = { ...d, slot: backupId };
    const lead = reason === 'busy' ? `${name} is busy, trying ${slotName(backupId)}.` : `No answer, trying ${slotName(backupId)}.`;
    return res(S.RINGING, [
      ...effects,
      speak(lead),
      { type: 'dial', slot: backupId, authorizedBy: 'yes-chain' },
      timer('ring', c.ringTimeoutMs),
    ]);
  }
  const message = c.attempt === 'backup'
    ? 'No answer from both operators.'
    : reason === 'busy' ? `${name} is busy.` : `No answer from ${name}.`;
  const e = toError(c, message, d.origSlot);
  return res(S.ERROR, [...effects, ...e.effects]);
}

function remoteEnded(state, ev, c) {
  const call = byId(c, ev.callId);
  if (!call) return res(state);
  if (call.state === C.RINGING) return noAnswer(state, ev, c, 'noAnswer');
  const name = slotName(call.slot);
  c.calls = c.calls.filter((x) => x !== call);
  if (!c.calls.length) return enterLogging(c);
  const next = state === S.RINGING ? S.RINGING : settle(c);
  normalize(c);
  return res(next, [speak(`${name} hung up.`)]);
}

// ---------- hold, resume, merge, drop, hangup ----------

function hold(state, c) {
  const call = state === S.CONNECTED && c.calls.find((x) => x.state === C.CONNECTED);
  if (!call) return say(state, 'Nothing to hold.');
  call.state = C.HELD;
  return res(settle(c), [{ type: 'hold', callId: call.id }, speak(`${slotName(call.slot)} on hold.`)]);
}

function resume(state, ev, c) {
  const held = c.calls.filter((x) => x.state === C.HELD);
  const call = (ev.slot && held.find((x) => x.slot === ev.slot)) || held[held.length - 1];
  if (state !== S.ON_HOLD || !call) return say(state, 'Nothing is on hold.');
  call.state = C.CONNECTED;
  return res(settle(c), [{ type: 'resume', callId: call.id }, speak(`${slotName(call.slot)} resumed.`)]);
}

function mergeAll(c) {
  const live = c.calls.filter((x) => x.state !== C.RINGING);
  live.forEach((x) => { x.state = C.MERGED; });
  c.conference = true;
  normalize(c);
  const names = joinNames(live.map((x) => slotName(x.slot)));
  return res(S.MERGED, [{ type: 'merge' }, tone('merged'), speak(`Merged. ${names} are on the line.`)]);
}

function merge(state, c) {
  const live = c.calls.filter((x) => x.state !== C.RINGING);
  if ((state !== S.CONNECTED && state !== S.ON_HOLD) || live.length < 2) {
    return say(state, 'Nothing to merge. Call a second person first.');
  }
  return mergeAll(c);
}

function drop(state, ev, c) {
  if (!c.calls.length) return say(state, 'No one is on the line.');
  const call = c.calls.find((x) => x.slot === ev.slot);
  if (!call) return say(state, ev.slot ? `${slotName(ev.slot)} is not on the line.` : 'Which one? Say drop and a name.');
  const name = slotName(call.slot);
  const effects = [{ type: 'hangup', callId: call.id }];
  c.calls = c.calls.filter((x) => x !== call);
  if (call.state === C.RINGING) {
    effects.push(clear('ring'));
    c.dialing = null;
    c.attempt = 'primary';
  }
  if (!c.calls.length && call.state !== C.RINGING) {
    const l = enterLogging(c, `Dropped ${name}. `);
    return res(l.state, [...effects, ...l.effects]);
  }
  const next = settle(c);
  return res(next, [...effects, speak(`Dropped ${name}.`)]);
}

function hangup(state, c) {
  if (!c.calls.length && !c.dialing) {
    if (state === S.CONFIRMING) return cancelPending(c);
    if (state === S.ERROR) return errorCancel(c);
    return say(state, 'No call to end.');
  }
  const hangups = c.calls.map((x) => ({ type: 'hangup', callId: x.id }));
  if (c.calls.some((x) => x.state !== C.RINGING)) {
    const l = enterLogging(c);
    return res(l.state, [...hangups, ...l.effects]);
  }
  // Only ringing calls: nothing was ever connected, so there is nothing to log.
  c.calls = [];
  c.dialing = null;
  c.pendingAction = null;
  c.attempt = 'primary';
  normalize(c);
  return res(S.IDLE, [...hangups, clear('ring'), clear('confirm'), speak('Call cancelled.')]);
}

// ---------- errors, reset, recognition failures ----------

function toError(c, message, retrySlot) {
  c.error = { message, retrySlot };
  c.pendingAction = null;
  c.dialing = null;
  c.attempt = 'primary';
  return res(S.ERROR, [clear('confirm'), tone('error'), speak(`${message} Say retry or cancel.`)]);
}

function retry(c) {
  const slot = c.error && c.error.retrySlot;
  c.error = null;
  if (!slot) return say(settle(c), 'Nothing to retry.');
  return beginConfirm(c, slot);
}

function errorCancel(c) {
  c.error = null;
  const held = c.calls.filter((x) => x.state === C.HELD);
  const noneActive = !c.calls.some((x) => x.state === C.CONNECTED);
  if (!c.conference && noneActive && held.length === 1) {
    held[0].state = C.CONNECTED;
    return res(settle(c), [{ type: 'resume', callId: held[0].id }, speak(`Cancelled. ${slotName(held[0].slot)} resumed.`)]);
  }
  return res(settle(c), [speak('Cancelled.')]);
}

function doReset(c) {
  const effects = [...c.calls.map((x) => ({ type: 'hangup', callId: x.id })), clear('ring'), clear('confirm')];
  Object.assign(c, {
    pendingAction: null, dialing: null, calls: [], activeCallId: null, attempt: 'primary',
    failCount: 0, buttonsOnly: false, conference: false, sessionSlots: [], logDraft: emptyDraft(), error: null,
  });
  return res(S.IDLE, effects);
}

function recognitionFail(state, c) {
  c.failCount += 1;
  if (c.failCount >= 2) {
    c.buttonsOnly = true;
    return res(state, [tone('notUnderstood'), speak('Please tap.')]);
  }
  return res(state, [tone('notUnderstood'), speak('Sorry, say again.')]);
}

// ---------- logging ----------

function substationOf(c) {
  const slot = c.sessionSlots.find((s) => s.startsWith('operator')) || c.sessionSlots[0];
  if (!slot) return 'Unknown';
  return (c.contacts[slot] && c.contacts[slot].label) || slotName(slot);
}

function enterLogging(c, prefix = '') {
  c.logDraft = { substation: substationOf(c), feeder: null, status: null, step: L.FEEDER };
  c.calls = [];
  c.conference = false;
  c.pendingAction = null;
  c.dialing = null;
  c.attempt = 'primary';
  c.activeCallId = null;
  return res(S.LOGGING, [clear('ring'), clear('confirm'), speak(`${prefix}Call ended. Which feeder?`)]);
}

function finishLogging(c, entry, text, toneName) {
  c.logDraft = emptyDraft();
  c.sessionSlots = [];
  const effects = [{ type: 'saveLog', entry }, speak(text)];
  if (toneName) effects.unshift(tone(toneName));
  return res(S.IDLE, effects);
}

function logFeeder(state, ev, c) {
  if (state !== S.LOGGING) return res(state);
  const n = parseInt(String(ev.feeder).replace(/\D/g, ''), 10);
  if (!Number.isInteger(n) || n < 1 || n > 20) return say(state, 'Say a feeder number, 1 to 20.');
  c.logDraft.feeder = `F ${n}`;
  c.logDraft.status = null;
  c.logDraft.step = L.STATUS;
  return say(state, `Feeder F ${n}. Tripped, Under LC, or Charged?`);
}

function logStatus(state, ev, c) {
  if (state !== S.LOGGING) return res(state);
  if (!c.logDraft.feeder) return say(state, 'Which feeder first?');
  if (!LOG_STATUS_LABEL[ev.status]) return say(state, 'Say tripped, under LC, or charged.');
  c.logDraft.status = ev.status;
  c.logDraft.step = L.CONFIRM;
  const d = c.logDraft;
  return say(state, `Logging ${d.substation}, ${d.feeder}, ${LOG_STATUS_LABEL[d.status]}. Say yes to save.`);
}

function logConfirm(c, yes) {
  const d = c.logDraft;
  if (yes) {
    return finishLogging(
      c,
      { substation: d.substation, feeder: d.feeder, status: d.status, notLogged: false },
      'Saved.',
      'saved',
    );
  }
  c.logDraft = { ...d, feeder: null, status: null, step: L.FEEDER };
  return say(S.LOGGING, 'Okay. Which feeder?');
}

function logSkip(state, c) {
  if (state !== S.LOGGING) return res(state);
  const entry = { substation: c.logDraft.substation, feeder: null, status: null, notLogged: true };
  return finishLogging(c, entry, 'Skipped.');
}
