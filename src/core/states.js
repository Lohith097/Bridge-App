// Shared constants for the Bridge call flow. No logic lives here.

export const STATES = Object.freeze({
  IDLE: 'IDLE',
  CONFIRMING: 'CONFIRMING',
  RINGING: 'RINGING',
  CONNECTED: 'CONNECTED',
  ON_HOLD: 'ON_HOLD',
  MERGED: 'MERGED',
  LOGGING: 'LOGGING',
  ERROR: 'ERROR',
});

// Event payloads (all events are plain objects: { type, ...payload }):
//   VOICE_COMMAND      { intent, slot?, feeder?, status? }
//   DIAL_STARTED       { callId, slot }
//   REMOTE_*           { callId }
//   HOLD / RESUME      { slot? }        ADD / DROP { slot }
//   LOG_FEEDER         { feeder }       LOG_STATUS { status }
//   LOG_CONFIRM        { yes: boolean }
//   ERROR              { message }
export const EVENTS = Object.freeze({
  VOICE_COMMAND: 'VOICE_COMMAND',
  YES: 'YES',
  NO: 'NO',
  TIMEOUT_CONFIRM: 'TIMEOUT_CONFIRM',
  DIAL_STARTED: 'DIAL_STARTED',
  REMOTE_RINGING: 'REMOTE_RINGING',
  REMOTE_ANSWERED: 'REMOTE_ANSWERED',
  REMOTE_NO_ANSWER: 'REMOTE_NO_ANSWER',
  REMOTE_BUSY: 'REMOTE_BUSY',
  REMOTE_ENDED: 'REMOTE_ENDED',
  HOLD: 'HOLD',
  RESUME: 'RESUME',
  MERGE: 'MERGE',
  ADD: 'ADD',
  DROP: 'DROP',
  HANGUP: 'HANGUP',
  LOG_FEEDER: 'LOG_FEEDER',
  LOG_STATUS: 'LOG_STATUS',
  LOG_CONFIRM: 'LOG_CONFIRM',
  LOG_SKIP: 'LOG_SKIP',
  RECOGNITION_FAIL: 'RECOGNITION_FAIL',
  ERROR: 'ERROR',
  RESET: 'RESET',
  // Added in Task 1 (DESIGN.md mentions "retry" and "cancel" in the ERROR flow but lists no events).
  RETRY: 'RETRY',
  CANCEL: 'CANCEL',
});

// Intents the voice parser will emit (Task 2). VOICE_COMMAND routes them to the events above.
export const INTENTS = Object.freeze({
  CALL: 'CALL', MERGE: 'MERGE', HOLD: 'HOLD', RESUME: 'RESUME', ADD: 'ADD', DROP: 'DROP',
  HANGUP: 'HANGUP', RETRY: 'RETRY', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO', SKIP: 'SKIP',
  FEEDER: 'FEEDER', STATUS: 'STATUS',
});

export const CALL_STATES = Object.freeze({
  RINGING: 'ringing', CONNECTED: 'connected', HELD: 'held', MERGED: 'merged',
});

export const LOG_STEPS = Object.freeze({ FEEDER: 'feeder', STATUS: 'status', CONFIRM: 'confirm' });

export const LOG_STATUS = Object.freeze({ TRIPPED: 'tripped', UNDER_LC: 'underLC', CHARGED: 'charged' });
export const LOG_STATUS_LABEL = Object.freeze({ tripped: 'Tripped', underLC: 'Under LC', charged: 'Charged' });

export const SLOT_IDS = Object.freeze([
  'operator1', 'operator2', 'operator3', 'operator4',
  'lineman1', 'lineman2', 'lineman3', 'lineman4',
]);

// Events a CallEngine can emit (see callEngine.js).
export const ENGINE_EVENTS = Object.freeze([
  'ringing', 'answered', 'noAnswer', 'busy', 'ended', 'held', 'resumed', 'merged', 'error',
]);
