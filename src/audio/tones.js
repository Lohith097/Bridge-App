// Audio cues from DESIGN.md section 5, generated with Web Audio (no audio files).
//   const tones = createTones({ getVolume })
//   tones.unlock()        create/resume the AudioContext. Call from a user tap (browsers block audio before the first tap).
//   tones.play(name)      listenStart | heard | notUnderstood | ringing ('ring') | connected | merged | error | saved
//   tones.stopRing()      stop the repeating ringback    tones.duck(bool)  lower everything while Bridge speaks

const NOTES = {
  listenStart: [{ f: 880, at: 0, d: 0.08 }],
  heard: [{ f: 660, at: 0, d: 0.05, g: 0.15 }],
  notUnderstood: [{ f: 220, at: 0, d: 0.15 }, { f: 220, at: 0.25, d: 0.15 }],
  connected: [{ f: 523, at: 0, d: 0.14 }, { f: 784, at: 0.16, d: 0.2 }],
  merged: [{ f: 523, at: 0, d: 0.12 }, { f: 659, at: 0.14, d: 0.12 }, { f: 784, at: 0.28, d: 0.2 }],
  error: [{ f: 150, at: 0, d: 0.4, type: 'sawtooth', g: 0.22 }],
  saved: [{ f: 784, at: 0, d: 0.12 }, { f: 1047, at: 0.13, d: 0.28 }],
};

// Indian-style ringback: a double pulse (440 + 480 Hz) for 1 s, then 2 s of silence.
const RING_PULSES = [{ at: 0, d: 0.4 }, { at: 0.6, d: 0.4 }];
const RING_PERIOD_MS = 3000;

const browserCtx = () => (typeof window === 'undefined' ? null : window.AudioContext || window.webkitAudioContext || null);

export function createTones({ getVolume = () => 0.8, AudioContextCtor = browserCtx(), setInterval: setIv = (f, ms) => setInterval(f, ms), clearInterval: clearIv = (h) => clearInterval(h) } = {}) {
  let ctx = null;
  let master = null;
  let ducked = false;
  let ringHandle = null;

  function ensure() {
    if (!AudioContextCtor) return null;
    if (!ctx) {
      ctx = new AudioContextCtor();
      master = ctx.createGain();
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    master.gain.value = getVolume() * (ducked ? 0.3 : 1);
    return ctx;
  }

  function beep(c, { f, at, d, type = 'sine', g = 0.25 }, offset = 0) {
    const t0 = c.currentTime + offset + at;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.value = f;
    // Short fade in and out so the tone does not click.
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(g, t0 + 0.01);
    gain.gain.setValueAtTime(g, t0 + Math.max(0.011, d - 0.02));
    gain.gain.linearRampToValueAtTime(0, t0 + d);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + d + 0.02);
  }

  function ringOnce() {
    const c = ensure();
    if (!c) return;
    RING_PULSES.forEach((p) => {
      beep(c, { f: 440, at: p.at, d: p.d, g: 0.12 });
      beep(c, { f: 480, at: p.at, d: p.d, g: 0.12 });
    });
  }

  const api = {
    supported: !!AudioContextCtor,
    unlock() { ensure(); },
    play(name) {
      if (name === 'ring' || name === 'ringing') {
        if (ringHandle !== null) return;
        ringOnce();
        ringHandle = setIv(ringOnce, RING_PERIOD_MS);
        return;
      }
      const notes = NOTES[name];
      if (!notes) return;
      if (name !== 'listenStart' && name !== 'heard') api.stopRing(); // a result tone replaces the ringback
      const c = ensure();
      if (c) notes.forEach((n) => beep(c, n));
    },
    stopRing() {
      if (ringHandle !== null) {
        clearIv(ringHandle);
        ringHandle = null;
      }
    },
    isRinging: () => ringHandle !== null,
    duck(v) {
      ducked = !!v;
      if (master) master.gain.value = getVolume() * (ducked ? 0.3 : 1);
    },
    noteNames: Object.keys(NOTES),
  };
  return api;
}
