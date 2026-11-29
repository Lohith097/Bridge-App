import { describe, it, expect } from 'vitest';
import { createTones } from './tones.js';

function fakeAudio() {
  const oscs = [];
  class Ctx {
    constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() {
      const o = { type: 'sine', frequency: { value: 0 }, connect() {}, start(t) { o.t = t; }, stop() {} };
      oscs.push(o);
      return o;
    }
  }
  return { Ctx, oscs };
}

describe('tones', () => {
  it('creates no AudioContext until the first tap (unlock) or play', () => {
    let made = 0;
    const { Ctx } = fakeAudio();
    createTones({ AudioContextCtor: class extends Ctx { constructor() { super(); made += 1; } } });
    expect(made).toBe(0);
  });

  it('plays the DESIGN.md frequencies', () => {
    const { Ctx, oscs } = fakeAudio();
    const tones = createTones({ AudioContextCtor: Ctx });
    tones.unlock();
    tones.play('listenStart');
    tones.play('heard');
    tones.play('connected');
    tones.play('merged');
    tones.play('notUnderstood');
    tones.play('error');
    tones.play('saved');
    expect(oscs.map((o) => o.frequency.value)).toEqual([880, 660, 523, 784, 523, 659, 784, 220, 220, 150, 784, 1047]);
  });

  it('ringback repeats until a result tone or stopRing', () => {
    const { Ctx, oscs } = fakeAudio();
    let tick = null;
    const tones = createTones({
      AudioContextCtor: Ctx,
      setInterval: (fn) => { tick = fn; return 1; },
      clearInterval: () => { tick = null; },
    });
    tones.play('ring');
    expect(tones.isRinging()).toBe(true);
    expect(oscs.map((o) => o.frequency.value)).toEqual([440, 480, 440, 480]);
    tick();
    expect(oscs).toHaveLength(8);
    tones.play('connected');
    expect(tones.isRinging()).toBe(false);
  });

  it('is a safe no-op without Web Audio', () => {
    const tones = createTones({ AudioContextCtor: null });
    tones.unlock();
    tones.play('error');
    expect(tones.supported).toBe(false);
  });
});
