// CallEngine interface. Every engine (simulation now, live WebRTC in Task 5) must implement this.
//
//   engine.on(eventName, handler) -> unsubscribe()
//        eventName: 'ringing' | 'answered' | 'noAnswer' | 'busy' | 'ended' | 'held' | 'resumed' | 'merged' | 'error'
//        handler receives { callId, slotId, ... } ('merged' gets { callIds }, 'error' gets { message })
//   engine.dial(slotId) -> callId       starts a call and returns its id synchronously
//   engine.hangup(callId)               local hang up (does not emit 'ended'; 'ended' means the remote side left)
//   engine.hold(callId)
//   engine.resume(callId)
//   engine.merge()                      joins every non-ringing call into one conference
//   engine.participants() -> [{ callId, slotId, state }]   state: 'ringing' | 'connected' | 'held' | 'merged'
//   engine.mode                         'simulation' | 'live'
//
// The state machine never talks to an engine. The orchestrator does.

import { ENGINE_EVENTS } from './states.js';
import { createSimEngine } from './simEngine.js';

export { ENGINE_EVENTS };
export const ENGINE_METHODS = Object.freeze(['on', 'dial', 'hangup', 'hold', 'resume', 'merge', 'participants']);

export function assertEngine(engine) {
  const missing = ENGINE_METHODS.filter((m) => typeof (engine && engine[m]) !== 'function');
  if (missing.length) throw new Error(`Engine is missing methods: ${missing.join(', ')}`);
  if (engine.mode !== 'simulation' && engine.mode !== 'live') throw new Error('Engine.mode must be "simulation" or "live"');
  return engine;
}

export function createEngine(mode = 'simulation', options = {}) {
  if (mode === 'simulation') return assertEngine(createSimEngine(options));
  if (mode === 'live') throw new Error('The live engine is added in Task 5.');
  throw new Error(`Unknown engine mode: ${mode}`);
}
