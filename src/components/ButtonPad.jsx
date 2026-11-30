import { useState } from 'react';
import { EVENTS as E, INTENTS as I } from '../core/states.js';

const SLOTS = ['operator1', 'operator2', 'operator3', 'operator4', 'lineman1', 'lineman2', 'lineman3', 'lineman4'];
const title = (s) => s.replace(/^(operator|lineman)(\d)$/, (m, r, n) => `${r[0].toUpperCase()}${r.slice(1)} ${n}`);
const FEEDERS = Array.from({ length: 20 }, (_, i) => i + 1);
const STATUSES = [
  { id: 'tripped', label: 'Tripped', cls: 'danger' },
  { id: 'underLC', label: 'Under LC', cls: 'hold' },
  { id: 'charged', label: 'Charged', cls: 'ok' },
];

// Logging buttons: ALWAYS available while logging, so the user can finish by tapping, in any order, or Skip log.
// Tapping a status before a feeder remembers it and applies it as soon as a feeder is tapped.
function LogPad({ draft, onPress }) {
  const [pendingStatus, setPendingStatus] = useState(null);
  const shownStatus = draft.status || pendingStatus;

  const pickFeeder = (n) => {
    onPress({ type: E.LOG_FEEDER, feeder: n });
    if (pendingStatus) {
      onPress({ type: E.LOG_STATUS, status: pendingStatus });
      setPendingStatus(null);
    }
  };
  const pickStatus = (id) => {
    if (draft.feeder) onPress({ type: E.LOG_STATUS, status: id });
    else setPendingStatus(id);
  };

  return (
    <div className="logpad" aria-label="Logging buttons">
      <button type="button" className="skip-log" onClick={() => onPress({ type: E.LOG_SKIP })}>Skip log</button>
      <p className="pad-title">Status {pendingStatus && !draft.feeder ? '(now pick the feeder)' : ''}</p>
      <div className="pad pad-3">
        {STATUSES.map((s) => (
          <button key={s.id} type="button" className={`${s.cls} ${shownStatus === s.id ? 'selected' : ''}`} aria-pressed={shownStatus === s.id} onClick={() => pickStatus(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="pad-title">Feeder {draft.feeder ? `(${draft.feeder})` : ''}</p>
      <div className="pad pad-4">
        {FEEDERS.map((n) => (
          <button key={n} type="button" className={draft.feeder === `F ${n}` ? 'selected' : ''} aria-pressed={draft.feeder === `F ${n}`} onClick={() => pickFeeder(n)}>
            F {n}
          </button>
        ))}
      </div>
    </div>
  );
}

// Button equivalents of every voice action.
//   mode 'call'  slot buttons, Merge, Hold, Resume, Retry   (Hang up is its own persistent button on Home)
//   mode 'error' Retry and Cancel
//   mode 'log'   status + feeder buttons and Skip log
export default function ButtonPad({ mode, draft, onPress }) {
  const call = (slot) => onPress({ type: E.VOICE_COMMAND, intent: I.CALL, slot });
  const ev = (type) => onPress({ type });

  if (mode === 'log') return <LogPad draft={draft} onPress={onPress} />;

  if (mode === 'error') {
    return (
      <div className="pad pad-2" aria-label="Error actions">
        <button type="button" onClick={() => ev(E.RETRY)}>Retry</button>
        <button type="button" onClick={() => ev(E.CANCEL)}>Cancel</button>
      </div>
    );
  }

  return (
    <div className="pad pad-2" aria-label="Call buttons">
      {SLOTS.map((s) => <button key={s} type="button" onClick={() => call(s)}>{title(s)}</button>)}
      <button type="button" onClick={() => ev(E.MERGE)}>Merge</button>
      <button type="button" onClick={() => ev(E.HOLD)}>Hold</button>
      <button type="button" onClick={() => ev(E.RESUME)}>Resume</button>
      <button type="button" onClick={() => ev(E.RETRY)}>Retry</button>
    </div>
  );
}
