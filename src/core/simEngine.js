// Simulation engine: fakes ringing, answering, no-answer, hold and merge with timers.
// All times and the scheduler are injectable so tests run instantly.

import { ENGINE_EVENTS } from './states.js';

export const SIM_BEHAVIOURS = Object.freeze({
  ALWAYS_ANSWER: 'alwaysAnswer',
  RANDOM_NO_ANSWER: 'randomNoAnswer',
  FIRST_OPERATOR_NEVER: 'firstOperatorNeverAnswers',
});

export function createSimEngine(options = {}) {
  const o = {
    behaviour: SIM_BEHAVIOURS.ALWAYS_ANSWER,
    ringDelayMs: 300, // time until the 'ringing' event
    answerDelayMs: 3000, // time until 'answered'
    noAnswerDelayMs: 6000, // time until a simulated 'noAnswer'
    noAnswerChance: 0.3, // used by randomNoAnswer
    random: Math.random,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h),
    ...options,
  };

  const handlers = {};
  ENGINE_EVENTS.forEach((name) => { handlers[name] = new Set(); });
  const calls = new Map(); // callId -> { callId, slotId, state, timers: [] }
  let seq = 0;

  function emit(name, payload) {
    handlers[name].forEach((h) => {
      try { h(payload); } catch (err) { console.error('simEngine handler failed', err); }
    });
  }

  function later(call, ms, fn) {
    call.timers.push(o.setTimer(fn, ms));
  }

  function outcome(slotId) {
    switch (o.behaviour) {
      case SIM_BEHAVIOURS.RANDOM_NO_ANSWER: return o.random() < o.noAnswerChance ? 'noAnswer' : 'answer';
      case SIM_BEHAVIOURS.FIRST_OPERATOR_NEVER: return slotId === 'operator1' ? 'never' : 'answer';
      default: return 'answer';
    }
  }

  function forget(call) {
    call.timers.forEach((h) => o.clearTimer(h));
    call.timers = [];
    calls.delete(call.callId);
  }

  const engine = {
    mode: 'simulation',

    on(name, handler) {
      if (!handlers[name]) throw new Error(`Unknown engine event: ${name}`);
      handlers[name].add(handler);
      return () => handlers[name].delete(handler);
    },

    dial(slotId) {
      const callId = `c${++seq}`;
      const call = { callId, slotId, state: 'ringing', timers: [] };
      calls.set(callId, call);
      later(call, o.ringDelayMs, () => emit('ringing', { callId, slotId }));
      const result = outcome(slotId);
      if (result === 'answer') {
        later(call, o.answerDelayMs, () => {
          call.state = 'connected';
          emit('answered', { callId, slotId });
        });
      } else if (result === 'noAnswer') {
        later(call, o.noAnswerDelayMs, () => emit('noAnswer', { callId, slotId }));
      } // 'never': nothing happens, so the ring timeout fires in the orchestrator.
      return callId;
    },

    hangup(callId) {
      const call = calls.get(callId);
      if (call) forget(call);
    },

    hold(callId) {
      const call = calls.get(callId);
      if (!call || call.state === 'ringing') return;
      call.state = 'held';
      emit('held', { callId, slotId: call.slotId });
    },

    resume(callId) {
      const call = calls.get(callId);
      if (!call || call.state !== 'held') return;
      call.state = 'connected';
      emit('resumed', { callId, slotId: call.slotId });
    },

    merge() {
      const live = [...calls.values()].filter((c) => c.state !== 'ringing');
      if (live.length < 2) {
        emit('error', { message: 'Need two connected calls to merge.' });
        return;
      }
      live.forEach((c) => { c.state = 'merged'; });
      emit('merged', { callIds: live.map((c) => c.callId) });
    },

    participants() {
      return [...calls.values()].map((c) => ({ callId: c.callId, slotId: c.slotId, state: c.state }));
    },

    // ----- simulation-only helpers (not part of the CallEngine interface) -----
    setBehaviour(b) { o.behaviour = b; },
    getBehaviour() { return o.behaviour; },
    simulateRemoteHangup(callId) {
      const call = calls.get(callId);
      if (!call) return;
      forget(call);
      emit('ended', { callId, slotId: call.slotId });
    },
    destroy() { [...calls.values()].forEach(forget); },
  };
  return engine;
}
