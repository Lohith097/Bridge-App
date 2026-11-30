import { useSyncExternalStore } from 'react';
import { settings } from '../runtime.js';
import { SIM_BEHAVIOURS } from '../core/simEngine.js';

const BEHAVIOUR_LABEL = {
  [SIM_BEHAVIOURS.ALWAYS_ANSWER]: 'Always answer',
  [SIM_BEHAVIOURS.RANDOM_NO_ANSWER]: 'Random no-answer',
  [SIM_BEHAVIOURS.FIRST_OPERATOR_NEVER]: 'First operator never answers',
};

// The settings Task 2 needs. Task 3 adds ring timeout, silence info, reset demo data and About.
export default function Settings() {
  const s = useSyncExternalStore(settings.subscribe, settings.get);
  return (
    <section className="screen">
      <h1>Settings</h1>

      <label className="field">Speech language (stays fixed, never switches by itself)
        <select value={s.language} onChange={(e) => settings.set({ language: e.target.value })}>
          <option value="en-IN">English (India)</option>
          <option value="hi-IN">Hindi</option>
          <option value="kn-IN">Kannada</option>
        </select>
      </label>

      <label className="field check">
        <input type="checkbox" checked={s.handsFree} onChange={(e) => settings.set({ handsFree: e.target.checked })} />
        Hands-free (Always listening)
      </label>

      <label className="field check">
        <input type="checkbox" checked={s.voiceReplies} onChange={(e) => settings.set({ voiceReplies: e.target.checked })} />
        Voice replies
      </label>

      <label className="field check">
        <input type="checkbox" checked={s.autoMerge} onChange={(e) => settings.set({ autoMerge: e.target.checked })} />
        Auto merge
      </label>

      <label className="field">Volume
        <input type="range" min="0" max="1" step="0.1" value={s.volume} onChange={(e) => settings.set({ volume: Number(e.target.value) })} />
      </label>

      <label className="field">Ring timeout
        <select value={s.ringTimeoutSec} onChange={(e) => settings.set({ ringTimeoutSec: Number(e.target.value) })}>
          {[10, 20, 30].map((n) => <option key={n} value={n}>{n} seconds</option>)}
        </select>
      </label>

      <label className="field">Simulation behaviour
        <select value={s.simBehaviour} onChange={(e) => settings.set({ simBehaviour: e.target.value })}>
          {Object.values(SIM_BEHAVIOURS).map((b) => <option key={b} value={b}>{BEHAVIOUR_LABEL[b]}</option>)}
        </select>
      </label>
    </section>
  );
}
