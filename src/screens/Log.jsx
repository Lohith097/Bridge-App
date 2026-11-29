import { useSyncExternalStore } from 'react';
import { logs } from '../runtime.js';

const LABEL = { tripped: 'Tripped', underLC: 'Under LC', charged: 'Charged' };

// Stub until Task 3 (feeder cards, CSV export, persistence). Lists what was saved in this session.
export default function Log() {
  const items = useSyncExternalStore(logs.subscribe, logs.getSnapshot);
  return (
    <section className="screen">
      <h1>Log</h1>
      <p className="muted">Full log, feeder cards and CSV export arrive in Task 3. Entries saved in this session:</p>
      {items.length === 0 ? <p>Nothing logged yet.</p> : (
        <ul className="log-list">
          {items.map((e, i) => (
            <li key={`${e.ts}-${i}`}>
              <strong>{e.substation}</strong>{' '}
              {e.notLogged ? <span className="chip chip-held">Not logged</span> : (
                <>
                  <span>{e.feeder}</span>{' '}
                  <span className={`chip chip-${e.status}`}>{LABEL[e.status]}</span>
                </>
              )}
              <span className="muted"> {new Date(e.ts).toLocaleTimeString()}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
