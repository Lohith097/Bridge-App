// Task 1 debug page: shows the state machine running against the simulation engine.
// The real screens (Home, Contacts, Log, Settings) arrive in Task 2.
import { useSyncExternalStore } from 'react';
import { createEngine } from './core/callEngine.js';
import { createContactsStore } from './core/contactsStore.js';
import { createOrchestrator } from './core/orchestrator.js';
import { SIM_BEHAVIOURS } from './core/simEngine.js';
import { EVENTS as E, INTENTS as I, STATES as S } from './core/states.js';

const contacts = createContactsStore();
const engine = createEngine('simulation');
const orchestrator = createOrchestrator({ engine, contacts });

const callCmd = (slot) => ({ type: E.VOICE_COMMAND, intent: I.CALL, slot });

export default function App() {
  const snap = useSyncExternalStore(orchestrator.subscribe, orchestrator.getSnapshot);
  const { state, status, ctx, activity } = snap;
  const send = (ev) => () => orchestrator.dispatch(ev);
  const logging = state === S.LOGGING;

  return (
    <main className="debug">
      <h1>Bridge <small>Task 1 debug</small></h1>
      <p className="badge">{engine.mode.toUpperCase()}</p>

      <section aria-live="polite">
        <div className="state">{state}</div>
        <div className="status">{status}</div>
      </section>

      <section className="row">
        <label>
          <input
            type="checkbox"
            checked={ctx.autoMerge}
            onChange={(e) => orchestrator.updateSettings({ autoMerge: e.target.checked })}
          />{' '}Auto merge
        </label>
        <label>
          Simulation:{' '}
          <select defaultValue={engine.getBehaviour()} onChange={(e) => engine.setBehaviour(e.target.value)}>
            {Object.values(SIM_BEHAVIOURS).map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
      </section>

      <section>
        <h2>Calls</h2>
        {ctx.calls.length === 0 ? <p>None</p> : (
          <ul>{ctx.calls.map((c) => <li key={c.id}>{c.slot}: {c.state}</li>)}</ul>
        )}
      </section>

      <section className="grid">
        <button onClick={send(callCmd('operator1'))}>Call Operator 1</button>
        <button onClick={send(callCmd('lineman1'))}>Call Lineman 1</button>
        <button className="yes" onClick={send({ type: E.YES })}>Yes</button>
        <button className="no" onClick={send({ type: E.NO })}>No</button>
        <button onClick={send({ type: E.HOLD })}>Hold</button>
        <button onClick={send({ type: E.RESUME })}>Resume</button>
        <button onClick={send({ type: E.MERGE })}>Merge</button>
        <button className="no" onClick={send({ type: E.HANGUP })}>Hang up</button>
        <button onClick={send({ type: E.RETRY })}>Retry</button>
        <button onClick={send({ type: E.CANCEL })}>Cancel</button>
        <button onClick={send({ type: E.RESET })}>Reset</button>
      </section>

      {logging && (
        <section className="grid">
          <button onClick={send({ type: E.LOG_FEEDER, feeder: 2 })}>Feeder F 2</button>
          <button onClick={send({ type: E.LOG_STATUS, status: 'tripped' })}>Tripped</button>
          <button onClick={send({ type: E.LOG_STATUS, status: 'underLC' })}>Under LC</button>
          <button onClick={send({ type: E.LOG_STATUS, status: 'charged' })}>Charged</button>
          <button onClick={send({ type: E.LOG_SKIP })}>Skip</button>
        </section>
      )}

      <section>
        <h2>Activity (newest last)</h2>
        <ol className="log">{activity.map((a, i) => <li key={i}>{a}</li>)}</ol>
      </section>
    </main>
  );
}
