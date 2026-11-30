import { describe, it, expect } from 'vitest';
import { initialFallback, recordFailure, recordSuccess, classifyError, languageFor, shouldRestart, BANNERS } from './fallback.js';

describe('failure policy', () => {
  it('first failure says again and keeps voice on', () => {
    const r = recordFailure(initialFallback(), { type: 'no-speech' });
    expect(r.line).toBe('Sorry, say again.');
    expect(r.buttons).toBe(false);
    expect(r.fb.failCount).toBe(1);
  });
  it('low confidence reads back what was heard', () => {
    expect(recordFailure(initialFallback(), { type: 'low-confidence', heard: 'cool operator' }).line).toBe('I heard, cool operator. Say again.');
  });
  it('two failures in a row switch to buttons only', () => {
    const one = recordFailure(initialFallback(), { type: 'no-speech' });
    const two = recordFailure(one.fb, { type: 'low-confidence', heard: 'mumble' });
    expect(two.line).toBe('Please tap.');
    expect(two.fb.buttonsOnly).toBe(true);
  });
  it('one success (or a mic tap) re-enables voice', () => {
    const two = recordFailure(recordFailure(initialFallback(), { type: 'no-speech' }).fb, { type: 'no-speech' });
    const ok = recordSuccess(two.fb);
    expect(ok.failCount).toBe(0);
    expect(ok.buttonsOnly).toBe(false);
  });
});

describe('language is never rotated automatically', () => {
  it('defaults to en-IN, including for the old "auto" setting', () => {
    expect(languageFor(initialFallback(), 'auto')).toBe('en-IN');
    expect(languageFor(initialFallback(), undefined)).toBe('en-IN');
  });
  it('failures do not change the language', () => {
    let fb = initialFallback();
    for (let i = 0; i < 5; i += 1) fb = recordFailure(fb, { type: 'no-speech' }).fb;
    expect(languageFor(fb, 'en-IN')).toBe('en-IN');
    expect(fb.langIndex).toBe(undefined);
  });
  it('a language chosen in Settings is used as is', () => {
    expect(languageFor(initialFallback(), 'hi-IN')).toBe('hi-IN');
    expect(languageFor(initialFallback(), 'kn-IN')).toBe('kn-IN');
  });
});

describe('error classification and restarts', () => {
  it('mic denied, offline, no mic and unsupported give banners and buttons-only', () => {
    expect(classifyError('not-allowed')).toEqual({ banner: BANNERS.denied, buttonsOnly: true, tone: 'notUnderstood' });
    expect(classifyError('network').banner).toBe('Voice needs internet in Chrome');
    expect(classifyError('audio-capture').buttonsOnly).toBe(true);
    expect(classifyError('unsupported').banner).toBe('Use Chrome on Android or desktop');
  });
  it('an unsupported language shows a banner but keeps voice on', () => {
    const c = classifyError('language-not-supported');
    expect(c.banner).toBe(BANNERS.language);
    expect(c.buttonsOnly).toBe(false);
  });
  it('no-speech is a failure, aborted and stalled are ignored', () => {
    expect(classifyError('no-speech').noSpeech).toBe(true);
    expect(classifyError('aborted').ignore).toBe(true);
    expect(classifyError('stalled').ignore).toBe(true);
  });
  it('restarts are capped at 3', () => {
    expect(shouldRestart(2)).toBe(true);
    expect(shouldRestart(3)).toBe(false);
  });
});
