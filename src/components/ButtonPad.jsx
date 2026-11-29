import { EVENTS as E, INTENTS as I } from '../core/states.js';

const SLOTS = ['operator1', 'operator2', 'operator3', 'operator4', 'lineman1', 'lineman2', 'lineman3', 'lineman4'];
const title = (s) => s.replace(/^(operator|lineman)(\d)$/, (m, r, n) => `${r[0].toUpperCase()}${r.slice(1)} ${n}`);
const FEEDERS = Array.from({ length: 20 }, (_, i) => i + 1);

// Button equivalents of every voice action. Shown after voice fails, when the mic is blocked, in errors, and while logging by hand.
//   mode 'call'  slot buttons, Merge, Hold, Resume, Hang up, Retry
//   mode 'error' Retry and Cancel
//   mode 'log'   feeder numbers (step feeder) or statuses (step status), plus Skip
export default function ButtonPad({ mode, logStep, onPress }) {
  const call = (slot) => onPress({ type: E.VOICE_COMMAND, intent: I.CALL, slot });
  const ev = (type, extra = {}) => onPress({ type, ...extra });

  if (mode === 'error') {
    return (
      <div className="pad pad-2" aria-label="Error actions">
        <button type="button" onClick={() => ev(E.RETRY)}>Retry</button>
        <button type="button" onClick={() => ev(E.CANCEL)}>Cancel</button>
      </div>
    );
  }

  if (mode === 'log') {
    return (
      <div className="pad pad-4" aria-label="Logging buttons">
        {logStep === 'feeder' && FEEDERS.map((n) => (
          <button key={n} type="button" onClick={() => ev(E.LOG_FEEDER, { feeder: n })}>F {n}</button>
        ))}
        {logStep === 'status' && (
          <>
            <button type="button" className="wide danger" onClick={() => ev(E.LOG_STATUS, { status: 'tripped' })}>Tripped</button>
            <button type="button" className="wide hold" onClick={() => ev(E.LOG_STATUS, { status: 'underLC' })}>Under LC</button>
            <button type="button" className="wide ok" onClick={() => ev(E.LOG_STATUS, { status: 'charged' })}>Charged</button>
          </>
        )}
        <button type="button" className="wide" onClick={() => ev(E.LOG_SKIP)}>Skip</button>
      </div>
    );
  }

  return (
    <div className="pad pad-2" aria-label="Call buttons">
      {SLOTS.map((s) => <button key={s} type="button" onClick={() => call(s)}>{title(s)}</button>)}
      <button type="button" onClick={() => ev(E.MERGE)}>Merge</button>
      <button type="button" onClick={() => ev(E.HOLD)}>Hold</button>
      <button type="button" onClick={() => ev(E.RESUME)}>Resume</button>
      <button type="button" className="danger" onClick={() => ev(E.HANGUP)}>Hang up</button>
      <button type="button" onClick={() => ev(E.RETRY)}>Retry</button>
    </div>
  );
}
