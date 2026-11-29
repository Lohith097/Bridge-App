// App settings, persisted to localStorage (falls back to memory). Task 3 builds the full Settings screen on top of this.
const KEY = 'bridge.settings.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  autoMerge: false,
  ringTimeoutSec: 20, // 10, 20 or 30
  language: 'auto', // auto | en-IN | hi-IN | kn-IN
  voiceReplies: true,
  volume: 0.8,
  simulationMode: true,
  simBehaviour: 'alwaysAnswer', // alwaysAnswer | randomNoAnswer | firstOperatorNeverAnswers
});

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function createSettingsStore({ storage = defaultStorage() } = {}) {
  let values = { ...DEFAULT_SETTINGS };
  if (storage) {
    try {
      const raw = storage.getItem(KEY);
      if (raw) values = { ...values, ...JSON.parse(raw) };
    } catch { /* corrupt or blocked: use defaults */ }
  }
  const listeners = new Set();
  let snapshot = { ...values };
  const persist = () => {
    if (!storage) return;
    try { storage.setItem(KEY, JSON.stringify(values)); } catch { /* stay in memory */ }
  };
  return {
    get: () => snapshot,
    set(patch) {
      values = { ...values, ...patch };
      snapshot = { ...values };
      persist();
      listeners.forEach((l) => l());
    },
    reset() {
      values = { ...DEFAULT_SETTINGS };
      snapshot = { ...values };
      persist();
      listeners.forEach((l) => l());
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
