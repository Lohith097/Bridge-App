// Builds the app's single set of long-lived objects and connects them. Imported by the screens.
import { createEngine } from './core/callEngine.js';
import { contactsStore } from './core/contactsStore.js';
import { createOrchestrator } from './core/orchestrator.js';
import { createSettingsStore } from './core/settingsStore.js';
import { createRecognizer } from './voice/recognizer.js';
import { createSpeaker } from './voice/speaker.js';
import { createVoiceController } from './voice/voiceController.js';
import { createTones } from './audio/tones.js';

export const settings = createSettingsStore();
const engine = createEngine('simulation', { behaviour: settings.get().simBehaviour });
const tones = createTones({ getVolume: () => settings.get().volume });
const speaker = createSpeaker({ getVolume: () => settings.get().volume });

// Entries saved by the logging flow. Task 3 replaces this with the persistent logStore.
let sessionLog = [];
const logListeners = new Set();
export const logs = {
  getSnapshot: () => sessionLog,
  subscribe(fn) { logListeners.add(fn); return () => logListeners.delete(fn); },
};

export const orchestrator = createOrchestrator({
  engine,
  contacts: contactsStore,
  speaker,
  tones,
  settings: { autoMerge: settings.get().autoMerge, ringTimeoutMs: settings.get().ringTimeoutSec * 1000, confirmMs: 8000 },
  saveLog: (entry) => {
    sessionLog = [{ ...entry, ts: Date.now() }, ...sessionLog];
    logListeners.forEach((l) => l());
  },
});

export const recognizer = createRecognizer();
export const voice = createVoiceController({ orchestrator, recognizer, speaker, tones, getSettings: settings.get });
export const contacts = contactsStore;
export const engineMode = engine.mode;

// Apply settings now and whenever they change.
let lastHandsFree = settings.get().handsFree;
function applySettings() {
  const s = settings.get();
  orchestrator.updateSettings({ autoMerge: s.autoMerge, ringTimeoutMs: s.ringTimeoutSec * 1000 });
  engine.setBehaviour(s.simBehaviour);
  speaker.setEnabled(s.voiceReplies);
  speaker.setVolume(s.volume);
  if (s.handsFree !== lastHandsFree) {
    lastHandsFree = s.handsFree;
    voice.setHandsFree(s.handsFree); // runs inside the toggle's click, so the browser allows the mic to open
  }
}
applySettings();
settings.subscribe(applySettings);
