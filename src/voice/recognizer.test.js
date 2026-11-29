import { describe, it, expect } from 'vitest';
import { createRecognizer } from './recognizer.js';

// A fake SpeechRecognition that the test drives by hand.
function makeFake() {
  const made = [];
  class Fake {
    constructor() { made.push(this); }
    start() { this.started = true; this.onstart && this.onstart(); }
    stop() { this.stopped = true; }
    abort() { this.aborted = true; }
  }
  const last = () => made[made.length - 1];
  const result = (alts) => last().onresult({ results: [alts.map(([transcript, confidence]) => ({ transcript, confidence }))] });
  return { Impl: Fake, made, last, result };
}

describe('recognizer', () => {
  it('reports unsupported browsers clearly', () => {
    const rec = createRecognizer({ Impl: null });
    const errors = [];
    rec.on('error', (e) => errors.push(e.type));
    expect(rec.supported).toBe(false);
    expect(rec.status()).toBe('unsupported');
    expect(rec.start()).toBe(false);
    expect(errors).toEqual(['unsupported']);
  });

  it('configures language, no interim results and 3 alternatives', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    rec.start('hi-IN');
    expect(f.last().lang).toBe('hi-IN');
    expect(f.last().interimResults).toBe(false);
    expect(f.last().maxAlternatives).toBe(3);
    expect(rec.status()).toBe('listening');
  });

  it('delivers a result with alternatives and ends without restarting', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    const got = [];
    let ends = 0;
    rec.on('result', (r) => got.push(r));
    rec.on('end', () => { ends += 1; });
    rec.start('en-IN');
    f.result([['call operator 1', 0.9], ['call operator one', 0.7]]);
    f.last().onend();
    expect(got[0].transcript).toBe('call operator 1');
    expect(got[0].alternatives).toHaveLength(2);
    expect(f.made).toHaveLength(1);
    expect(ends).toBe(1);
    expect(rec.isActive()).toBe(false);
  });

  it('restarts up to 3 times when Chrome ends with nothing, then gives up', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    let ends = 0;
    let starts = 0;
    rec.on('end', () => { ends += 1; });
    rec.on('start', () => { starts += 1; });
    rec.start();
    for (let i = 0; i < 4; i += 1) f.last().onend();
    expect(f.made).toHaveLength(4); // the first start plus 3 restarts
    expect(ends).toBe(1);
    expect(starts).toBe(1); // restarts are silent
    expect(rec.isActive()).toBe(false);
  });

  it('does not restart after an error, and passes the error type on', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    const errs = [];
    rec.on('error', (e) => errs.push(e.type));
    rec.start();
    f.last().onerror({ error: 'no-speech' });
    f.last().onend();
    expect(errs).toEqual(['no-speech']);
    expect(f.made).toHaveLength(1);
  });

  it('abort() prevents restarts and ignores events from old instances', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    rec.start();
    const first = f.last();
    rec.abort();
    expect(first.aborted).toBe(true);
    first.onend();
    expect(f.made).toHaveLength(1);
  });

  it('refuses to start twice at once', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    expect(rec.start()).toBe(true);
    expect(rec.start()).toBe(false);
    expect(f.made).toHaveLength(1);
  });
});
