// speechSynthesis wrapper.
//   const sp = createSpeaker({ getVolume, synth, Utterance })
//   sp.speak(text)       speak a line. A line spoken in a later tick cancels whatever is playing; several lines spoken in the
//                        same tick (one state transition) are queued and played in order.
//   sp.cancel()          stop everything now
//   sp.isSpeaking()      true from the first queued line until the last one ends
//   sp.onSpeakingChange(fn(bool)) -> off     (the voice controller waits for `false` before it starts listening)
//   sp.setEnabled(bool)  voice replies on/off (tones stay)     sp.setVolume(0..1)

const browserSynth = () => (typeof window === 'undefined' ? null : window.speechSynthesis || null);
const browserUtterance = () => (typeof window === 'undefined' ? null : window.SpeechSynthesisUtterance || null);

// Prefer an English (India) voice, then Hindi, then any English, then the browser default.
export function chooseVoice(voices = []) {
  const by = (test) => voices.find((v) => test((v.lang || '').replace('_', '-').toLowerCase()));
  return by((l) => l === 'en-in') || by((l) => l === 'hi-in') || by((l) => l.startsWith('en')) || null;
}

export function createSpeaker({ getVolume = () => 1, synth = browserSynth(), Utterance = browserUtterance(), rate = 0.95 } = {}) {
  const listeners = new Set();
  const timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h) };
  let enabled = true;
  let volume = null; // explicit override of getVolume
  let queue = [];
  let busy = false;
  let epoch = 0; // bumps on cancel so late events from old utterances are ignored
  let batchOpen = false;

  const notify = (v) => listeners.forEach((l) => l(v));

  function playNext(myEpoch) {
    if (myEpoch !== epoch) return;
    const text = queue.shift();
    if (text === undefined) {
      busy = false;
      notify(false);
      return;
    }
    busy = true;
    notify(true);
    let done = false;
    let guard = null;
    const finish = () => {
      if (done || myEpoch !== epoch) return;
      done = true;
      if (guard !== null) timers.clear(guard);
      playNext(myEpoch);
    };
    try {
      const u = new Utterance(text);
      const voice = chooseVoice(synth.getVoices ? synth.getVoices() : []);
      u.lang = voice ? voice.lang : 'en-IN';
      if (voice) u.voice = voice;
      u.rate = rate;
      u.volume = volume === null ? getVolume() : volume;
      u.onend = finish;
      u.onerror = finish;
      // Chrome sometimes never fires onend. Do not let the mic stay blocked forever.
      guard = timers.set(finish, Math.max(4000, text.length * 150));
      synth.speak(u);
    } catch {
      done = true;
      playNext(myEpoch);
    }
  }

  return {
    supported: !!(synth && Utterance),
    speak(text) {
      if (!enabled || !text || !synth || !Utterance) return;
      if (!batchOpen) {
        epoch += 1;
        queue = [];
        busy = false;
        try { synth.cancel(); } catch { /* ignore */ }
        batchOpen = true;
        Promise.resolve().then(() => { batchOpen = false; });
      }
      queue.push(text);
      if (!busy) playNext(epoch);
    },
    cancel() {
      epoch += 1;
      queue = [];
      batchOpen = false;
      try { if (synth) synth.cancel(); } catch { /* ignore */ }
      if (busy) {
        busy = false;
        notify(false);
      }
    },
    isSpeaking: () => busy,
    onSpeakingChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setEnabled(v) { enabled = !!v; if (!enabled) this.cancel(); },
    setVolume(v) { volume = Math.max(0, Math.min(1, v)); },
  };
}
