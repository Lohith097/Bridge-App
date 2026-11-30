import { describe, it, expect } from 'vitest';
import { createSpeaker, chooseVoice, estimateMs } from './speaker.js';

function makeFakes() {
  const spoken = [];
  const synth = {
    cancels: 0,
    getVoices: () => [{ lang: 'en-US', name: 'US' }, { lang: 'hi-IN', name: 'HI' }, { lang: 'en-IN', name: 'IN' }],
    speak: (u) => spoken.push(u),
    cancel() { this.cancels += 1; },
  };
  class Utterance { constructor(text) { this.text = text; } }
  return { synth, Utterance, spoken };
}
const tick = () => Promise.resolve().then(() => Promise.resolve());

describe('speaker', () => {
  it('prefers en-IN, then hi-IN, then any English voice', () => {
    expect(chooseVoice([{ lang: 'en-US' }, { lang: 'en_IN' }]).lang).toBe('en_IN');
    expect(chooseVoice([{ lang: 'en-US' }, { lang: 'hi-IN' }]).lang).toBe('hi-IN');
    expect(chooseVoice([{ lang: 'fr-FR' }, { lang: 'en-GB' }]).lang).toBe('en-GB');
    expect(chooseVoice([{ lang: 'fr-FR' }])).toBeNull();
  });

  it('speaks with rate 0.95, the chosen voice and the volume setting', () => {
    const f = makeFakes();
    const sp = createSpeaker({ ...f, getVolume: () => 0.4 });
    sp.speak('Hello');
    expect(f.spoken[0].text).toBe('Hello');
    expect(f.spoken[0].rate).toBe(0.95);
    expect(f.spoken[0].volume).toBe(0.4);
    expect(f.spoken[0].lang).toBe('en-IN');
  });

  it('cancels earlier speech before speaking a new line', async () => {
    const f = makeFakes();
    const sp = createSpeaker(f);
    sp.speak('first');
    await tick();
    sp.speak('second');
    expect(f.synth.cancels).toBe(2);
    expect(f.spoken.map((u) => u.text)).toEqual(['first', 'second']);
  });

  it('queues lines spoken in the same tick and plays them in order', async () => {
    const f = makeFakes();
    const sp = createSpeaker(f);
    sp.speak('one');
    sp.speak('two');
    expect(f.spoken).toHaveLength(1);
    f.spoken[0].onend();
    expect(f.spoken.map((u) => u.text)).toEqual(['one', 'two']);
    await tick();
  });

  it('reports speaking changes, and only goes idle after the last line', () => {
    const f = makeFakes();
    const sp = createSpeaker(f);
    const seen = [];
    sp.onSpeakingChange((v) => seen.push(v));
    sp.speak('a');
    sp.speak('b');
    expect(sp.isSpeaking()).toBe(true);
    f.spoken[0].onend();
    expect(sp.isSpeaking()).toBe(true);
    f.spoken[1].onend();
    expect(sp.isSpeaking()).toBe(false);
    expect(seen[seen.length - 1]).toBe(false);
  });

  it('ignores late events from cancelled speech', async () => {
    const f = makeFakes();
    const sp = createSpeaker(f);
    sp.speak('old');
    const old = f.spoken[0];
    await tick();
    sp.speak('new');
    old.onend();
    expect(sp.isSpeaking()).toBe(true);
    expect(f.spoken).toHaveLength(2);
  });

  it('cancel() goes idle immediately and disabled speakers stay silent', () => {
    const f = makeFakes();
    const sp = createSpeaker(f);
    sp.speak('x');
    sp.cancel();
    expect(sp.isSpeaking()).toBe(false);
    sp.setEnabled(false);
    sp.speak('y');
    expect(f.spoken).toHaveLength(1);
  });

  it('safety timeout: if onend never fires, cancel after the estimate + 2 s and move on', () => {
    const f = makeFakes();
    const pending = [];
    const timers = { set: (fn, ms) => { pending.push({ fn, ms }); return pending.length; }, clear: () => {} };
    const sp = createSpeaker({ ...f, timers });
    sp.speak('Calling Operator 1, Dommasandra. Say yes to call.');
    sp.speak('second line');
    expect(pending[0].ms).toBe(estimateMs('Calling Operator 1, Dommasandra. Say yes to call.') + 2000);
    const cancelsBefore = f.synth.cancels;
    pending[0].fn(); // the guard fires; onend never came
    expect(f.synth.cancels).toBe(cancelsBefore + 1);
    expect(f.spoken).toHaveLength(2); // the queue moved on to the next line
    pending[1].fn();
    expect(sp.isSpeaking()).toBe(false);
  });

  it('remembers recent lines so Bridge can ignore hearing itself', () => {
    const f = makeFakes();
    const sp = createSpeaker(f);
    sp.speak('If no answer I will try Operator 2.');
    expect(sp.recentLines()).toEqual(['If no answer I will try Operator 2.']);
  });
});
