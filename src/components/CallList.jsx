import { useEffect, useRef, useState } from 'react';

const CHIP = { ringing: 'Ringing', connected: 'Connected', held: 'On hold', merged: 'Merged' };

const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const slotTitle = (slot) => slot.replace(/^(operator|lineman)(\d)$/, (m, r, n) => `${r[0].toUpperCase()}${r.slice(1)} ${n}`);

// One row per person: slot label, state chip (text, never colour alone) and a timer.
export default function CallList({ calls, contacts }) {
  const started = useRef({});
  const [, tick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  calls.forEach((c) => {
    const key = `${c.id}:${c.state === 'ringing' ? 'ring' : 'live'}`;
    if (!started.current[key]) started.current[key] = Date.now();
  });

  if (!calls.length) return <p className="call-empty">No calls. Say “Call Operator 1”.</p>;

  return (
    <ul className="call-list">
      {calls.map((c) => {
        const key = `${c.id}:${c.state === 'ringing' ? 'ring' : 'live'}`;
        const secs = Math.max(0, Math.floor((Date.now() - started.current[key]) / 1000));
        const label = contacts[c.slot] ? contacts[c.slot].label : '';
        return (
          <li key={c.id} className="call-row">
            <div className="call-who">
              <strong>{slotTitle(c.slot)}</strong>
              <span>{label}</span>
            </div>
            <span className={`chip chip-${c.state}`}>{CHIP[c.state]}</span>
            <span className="call-timer" aria-label="time">{fmt(secs)}</span>
          </li>
        );
      })}
    </ul>
  );
}
