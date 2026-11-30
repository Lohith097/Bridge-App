// Glues the pure state machine to the engine, speech and tones.
//
//   const orch = createOrchestrator({ engine, contacts, speaker, tones, saveLog, settings, timers });
//   orch.dispatch(event)        -> snapshot   (events are queued, so effects may safely dispatch)
//   orch.getSnapshot()          -> { state, ctx, status, calls, activity, confirmEpisode }   (stable object until the next change)
//   orch.subscribe(listener)    -> unsubscribe   (works with React's useSyncExternalStore)
//   orch.restartTimer(name, ms) -> re-arms a timer that is already running
//   orch.updateSettings(patch)  -> merges { autoMerge, ringTimeoutMs, confirmMs }
//   orch.destroy()
//
// speaker: { speak(text), cancel() }     tones: { play(name) }     saveLog(entry)
// Speech and tones are stubs until Task 2.

import { STATES as S, EVENTS as E, CALL_STATES as C } from './states.js';
import { transition, createContext, statusText } from './stateMachine.js';

export const createStubSpeaker = () => ({ speak() {}, cancel() {} });
export const createStubTones = () => ({ play() {} });

const defaultTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h),
};

const ACTIVITY_LIMIT = 30;

export function createOrchestrator(deps) {
  const {
    engine,
    contacts,
    speaker = createStubSpeaker(),
    tones = createStubTones(),
    saveLog = () => {},
    timers = defaultTimers,
  } = deps;

  let settings = { autoMerge: false, ringTimeoutMs: 20000, confirmMs: 8000, ...(deps.settings || {}) };
  let state = S.IDLE;
  let ctx = createContext();
  let activity = [];
  let running = false;
  let confirmEpisode = 0; // counts confirmations; the voice layer arms the 8 s silence timer once per episode
  const queue = [];
  const handles = {};
  const listeners = new Set();

  const build = () => ({ state, ctx, status: statusText(state, ctx), calls: ctx.calls, activity, confirmEpisode });
  let snapshot = build();

  const note = (line) => { activity = [...activity.slice(-(ACTIVITY_LIMIT - 1)), line]; };

  function stopTimer(name) {
    if (handles[name] !== undefined) {
      timers.clearTimeout(handles[name]);
      delete handles[name];
    }
  }

  function startTimer(name, ms) {
    stopTimer(name);
    handles[name] = timers.setTimeout(() => {
      delete handles[name];
      if (name === 'confirm') {
        dispatch({ type: E.TIMEOUT_CONFIRM });
      } else if (name === 'ring') {
        const ringing = ctx.calls.find((x) => x.state === C.RINGING);
        if (ringing) dispatch({ type: E.REMOTE_NO_ANSWER, callId: ringing.id, reason: 'timeout' });
      }
    }, ms);
  }

  function run(effect) {
    try {
      switch (effect.type) {
        case 'speak': note(`say: ${effect.text}`); speaker.speak(effect.text); break;
        case 'tone': note(`tone: ${effect.name}`); tones.play(effect.name); break;
        case 'dial': {
          note(`dial: ${effect.slot} (${effect.authorizedBy})`);
          const callId = engine.dial(effect.slot);
          queue.push({ type: E.DIAL_STARTED, callId, slot: effect.slot });
          break;
        }
        case 'hangup': note(`hangup: ${effect.callId}`); engine.hangup(effect.callId); break;
        case 'hold': note(`hold: ${effect.callId}`); engine.hold(effect.callId); break;
        case 'resume': note(`resume: ${effect.callId}`); engine.resume(effect.callId); break;
        case 'merge': note('merge'); engine.merge(); break;
        case 'saveLog': {
          const e = effect.entry;
          note(`saveLog: ${e.substation} / ${e.feeder || '-'} / ${e.status || '-'}${e.notLogged ? ' (not logged)' : ''}`);
          saveLog(e);
          break;
        }
        case 'timer':
          if (effect.name === 'confirm') confirmEpisode += 1;
          startTimer(effect.name, effect.ms);
          break;
        case 'clearTimer': stopTimer(effect.name); break;
        default: break;
      }
    } catch (err) {
      queue.push({ type: E.ERROR, message: `${effect.type} failed: ${err.message}` });
    }
  }

  function step(event) {
    ctx = { ...ctx, ...settings, contacts: contacts.toContext() };
    const result = transition(state, event, ctx);
    state = result.state;
    ctx = result.ctx;
    result.effects.forEach(run);
  }

  function dispatch(event) {
    queue.push(typeof event === 'string' ? { type: event } : event);
    if (running) return snapshot;
    running = true;
    try {
      while (queue.length) step(queue.shift());
    } finally {
      running = false;
    }
    snapshot = build();
    listeners.forEach((l) => l());
    return snapshot;
  }

  const wiring = [
    ['ringing', (e) => dispatch({ type: E.REMOTE_RINGING, callId: e.callId })],
    ['answered', (e) => dispatch({ type: E.REMOTE_ANSWERED, callId: e.callId })],
    ['noAnswer', (e) => dispatch({ type: E.REMOTE_NO_ANSWER, callId: e.callId })],
    ['busy', (e) => dispatch({ type: E.REMOTE_BUSY, callId: e.callId })],
    ['ended', (e) => dispatch({ type: E.REMOTE_ENDED, callId: e.callId })],
    ['error', (e) => dispatch({ type: E.ERROR, message: e.message || 'Call engine error.' })],
  ];
  const unsubscribers = wiring.map(([name, handler]) => engine.on(name, handler));

  return {
    dispatch,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // Re-arm a running timer (the voice layer uses this so the 8 s confirm silence counts from when listening starts).
    restartTimer(name, ms) {
      if (handles[name] !== undefined) startTimer(name, ms);
    },
    updateSettings(patch) {
      settings = { ...settings, ...patch };
      ctx = { ...ctx, ...settings };
      snapshot = build();
      listeners.forEach((l) => l());
    },
    destroy() {
      unsubscribers.forEach((off) => off());
      Object.keys(handles).forEach(stopTimer);
      listeners.clear();
      if (typeof engine.destroy === 'function') engine.destroy();
    },
  };
}
