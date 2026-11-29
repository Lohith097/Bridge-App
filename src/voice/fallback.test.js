import { describe, it, expect } from 'vitest';
import { initialFallback, recordFailure, recordSuccess, classifyError, languageFor, shouldRestart, BANNERS, LANGS } from './fallback.js';

describe('failure policy', () => {
  it('first failure says again and keeps voice on', () => {
    const r = recordFailure(initialFallback(), { type: 'no-speech' });
    expect(r.line).toBe('Sorry, say again.');
    expect(r.buttons).toBe(false);
    expect(r.fb.failCount).toBe(1);
  });
  it('low confidence reads back what was heard', () => {
    const r = recordFailure(initialFallback(), { type: 'low-confidence', heard: 'cool operator' });
    expect(r.line).toBe('I heard, cool operator. Say again.');
  });
  it('two failures in a row switch to buttons only', () => {
    const one = recordFailure(initialFallback(), { type: 'no-speech' });
    const two = recordFailure(one.fb, { type: 'low-confidence', heard: 'mumble' });
    expect(two.line).toBe('Please tap.');
    expect(two.fb.buttonsOnly).toBe(true);
  });
  it('one success re-enables voice', () => {
    const two = recordFailure(recordFailure(initialFallback(), { type: 'no-speech' }).fb, { type: 'no-speech' });
    const ok = recordSuccess(two.fb);
    expect(ok.failCount).toBe(0);
    expect(ok.buttonsOnly).toBe(false);
  });
});

describe('language rotation', () => {
  it('rotates en-IN, hi-IN, kn-IN on the first two failures with Auto', () => {
    let fb = initialFallback();
    expect(languageFor(fb, 'auto')).toBe('en-IN');
    fb = recordFailure(fb, { type: 'no-speech' }).fb;
    expect(languageFor(fb, 'auto')).toBe('hi-IN');
    fb = recordFailure(fb, { type: 'no-speech' }).fb;
    expect(languageFor(fb, 'auto')).toBe('kn-IN');
  });
  it('does not rotate when a language is fixed in Settings', () => {
    const r = recordFailure(initialFallback(), { type: 'no-speech' }, 'hi-IN');
    expect(r.rotated).toBe(false);
    expect(languageFor(r.fb, 'hi-IN')).toBe('hi-IN');
  });
  it('keeps the language that worked after a success', () => {
    const fb = recordFailure(initialFallback(), { type: 'no-speech' }).fb;
    expect(languageFor(recordSuccess(fb), 'auto')).toBe(LANGS[1]);
  });
});

describe('error classification and restarts', () => {
  it('mic denied, offline, no mic and unsupported give banners and buttons-only', () => {
    expect(classifyError('not-allowed')).toEqual({ banner: BANNERS.denied, buttonsOnly: true, tone: 'notUnderstood' });
    expect(classifyError('network').banner).toBe('Voice needs internet in Chrome');
    expect(classifyError('audio-capture').buttonsOnly).toBe(true);
    expect(classifyError('unsupported').banner).toBe('Use Chrome on Android or desktop');
  });
  it('no-speech is a failure, aborted is ignored', () => {
    expect(classifyError('no-speech').noSpeech).toBe(true);
    expect(classifyError('aborted').ignore).toBe(true);
  });
  it('restarts are capped at 3', () => {
    expect(shouldRestart(0)).toBe(true);
    expect(shouldRestart(2)).toBe(true);
    expect(shouldRestart(3)).toBe(false);
  });
});
