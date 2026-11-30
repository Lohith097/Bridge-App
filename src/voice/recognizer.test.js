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
  const mkResult = (alts, isFinal) => Object.assign(alts.map(([transcript, confidence]) => ({ transcript, confidence })), { isFinal });
  return {
    Impl: Fake, made, last,
    result: (alts) => last().onresult({ resultIndex: 0, results: [mkResult(alts, true)] }),
    interim: (alts) => last().onresult({ resultIndex: 0, results: [mkResult(alts, false)] }),
  };
}

function makeClock() {
  let id = 0; const q = new Map();
  return { setTimer: (fn, ms) => { q.set(++id, { fn, ms }); return id; }, clearTimer: (h) => q.delete(h), fire: () => { const all = [...q.values()]; q.clear(); all.forEach((t) => t.fn()); } };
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

  it('configures language, interim results (never acted on) and 5 alternatives', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    rec.start('hi-IN');
    expect(f.last().lang).toBe('hi-IN');
    expect(f.last().interimResults).toBe(true);
    expect(f.last().maxAlternatives).toBe(5);
    expect(rec.status()).toBe('listening');
  });

  it('delivers interim words as "interim" and only final words as "result"', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    const results = []; const interims = [];
    rec.on('result', (r) => results.push(r.transcript));
    rec.on('interim', (r) => interims.push(r.transcript));
    rec.start();
    f.interim([['call oper', 0]]);
    f.interim([['call operator', 0]]);
    expect(results).toEqual([]);
    expect(interims).toEqual(['call oper', 'call operator']);
    f.result([['call operator 1', 0.9]]);
    expect(results).toEqual(['call operator 1']);
  });

  it('delivers a final result with alternatives and ends without restarting', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    const got = []; let ends = 0;
    rec.on('result', (r) => got.push(r));
    rec.on('end', () => { ends += 1; });
    rec.start('en-IN');
    f.result([['call operator 1', 0.9], ['call operator one', 0.7]]);
    f.last().onend();
    expect(got[0].alternatives).toHaveLength(2);
    expect(f.made).toHaveLength(1);
    expect(ends).toBe(1);
    expect(rec.isActive()).toBe(false);
  });

  it('restarts up to 3 times when Chrome ends with nothing, then gives up', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    let ends = 0; let starts = 0;
    rec.on('end', () => { ends += 1; });
    rec.on('start', () => { starts += 1; });
    rec.start();
    for (let i = 0; i < 4; i += 1) f.last().onend();
    expect(f.made).toHaveLength(4);
    expect(ends).toBe(1);
    expect(starts).toBe(1);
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

  it('abort() force-closes at once (even if Chrome never fires onend), emits end, and silences the old instance', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    let ends = 0;
    rec.on('end', () => { ends += 1; });
    rec.start();
    const first = f.last();
    rec.abort();
    expect(first.aborted).toBe(true);
    expect(first.onresult).toBe(null);
    expect(rec.isActive()).toBe(false);
    expect(ends).toBe(1);
    expect(rec.start()).toBe(true); // can start again immediately
  });

  it('aborts and detaches the previous instance whenever a new one is launched', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    rec.start();
    const first = f.last();
    first.onend(); // restart path creates instance 2
    expect(f.made).toHaveLength(2);
    expect(first.aborted).toBe(true);
    expect(first.onend).toBe(null);
  });

  it('a watchdog force-closes a session that never ends', () => {
    const f = makeFake(); const clock = makeClock();
    const rec = createRecognizer({ Impl: f.Impl, ...clock });
    const seen = [];
    rec.on('error', (e) => seen.push(e.type));
    rec.on('end', () => seen.push('end'));
    rec.start();
    clock.fire();
    expect(seen).toEqual(['stalled', 'end']);
    expect(rec.isActive()).toBe(false);
    expect(f.made[0].aborted).toBe(true);
  });

  it('refuses to start twice at once', () => {
    const f = makeFake();
    const rec = createRecognizer({ Impl: f.Impl });
    expect(rec.start()).toBe(true);
    expect(rec.start()).toBe(false);
    expect(f.made).toHaveLength(1);
  });
});
