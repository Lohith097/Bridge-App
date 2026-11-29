import { describe, it, expect } from 'vitest';
import { parseCommand, parseAlternatives, normalize, levenshtein, contextFromSnapshot } from './commandParser.js';

// Contexts for the situations the parser must understand.
const idle = { state: 'IDLE', liveCalls: 0 };
const confirming = { state: 'CONFIRMING', liveCalls: 0, confirmPending: true };
const connected = { state: 'CONNECTED', liveCalls: 1 };
const twoCalls = { state: 'CONNECTED', liveCalls: 2 };
const merged = { state: 'MERGED', liveCalls: 3 };
const onHold = { state: 'ON_HOLD', liveCalls: 1 };
const error = { state: 'ERROR', liveCalls: 0 };
const logFeeder = { state: 'LOGGING', liveCalls: 0, logStep: 'feeder' };
const logStatus = { state: 'LOGGING', liveCalls: 0, logStep: 'status' };
const logConfirm = { state: 'LOGGING', liveCalls: 0, logStep: 'confirm', confirmPending: true };

const cmd = (text, ctx, expected) => {
  const r = parseCommand(text, ctx);
  expect(r.kind).toBe('command');
  Object.entries(expected).forEach(([k, v]) => expect(r[k]).toBe(v));
  return r;
};

describe('normalisation and fuzzy helpers', () => {
  it('lowercases, strips punctuation and splits letters from digits', () => {
    expect(normalize('  Call, OPERATOR-1!! ')).toBe('call operator 1');
    expect(normalize('F2')).toBe('f 2');
    expect(normalize('under L C')).toBe('under lc');
    expect(normalize('ऑपरेटर ४')).toBe('ऑपरेटर 4');
  });
  it('computes edit distance', () => {
    expect(levenshtein('merge', 'marge')).toBe(1);
    expect(levenshtein('call', 'call')).toBe(0);
    expect(levenshtein('hold', 'cold')).toBe(1);
  });
});

describe('calling in English, Hinglish, Kanglish and native script', () => {
  it('Auto call Operator 1', () => cmd('Auto call Operator 1', idle, { intent: 'CALL', slot: 'operator1' }));
  it('call lineman two', () => cmd('call lineman two', idle, { intent: 'CALL', slot: 'lineman2' }));
  it('operator ek ko lagao', () => cmd('operator ek ko lagao', idle, { intent: 'CALL', slot: 'operator1' }));
  it('operator ondu ge call madi', () => cmd('operator ondu ge call madi', idle, { intent: 'CALL', slot: 'operator1' }));
  it('dial operator 3', () => cmd('dial operator 3', idle, { intent: 'CALL', slot: 'operator3' }));
  it('phone lineman chaar', () => cmd('phone lineman chaar', idle, { intent: 'CALL', slot: 'lineman4' }));
  it('line man teen ko call karo', () => cmd('line man teen ko call karo', idle, { intent: 'CALL', slot: 'lineman3' }));
  it('Devanagari: ऑपरेटर एक को लगाओ', () => cmd('ऑपरेटर एक को लगाओ', idle, { intent: 'CALL', slot: 'operator1' }));
  it('Kannada script: ಆಪರೇಟರ್ ಒಂದು ಗೆ ಕರೆ ಮಾಡಿ', () => cmd('ಆಪರೇಟರ್ ಒಂದು ಗೆ ಕರೆ ಮಾಡಿ', idle, { intent: 'CALL', slot: 'operator1' }));
  it('tolerates misspelt words: "operater one call", "opretor 2 dial"', () => {
    cmd('operater one call', idle, { intent: 'CALL', slot: 'operator1' });
    cmd('opretor 2 dial', idle, { intent: 'CALL', slot: 'operator2' });
  });
  it('noisy: "call operator... uh... 3"', () => cmd('call operator... uh... 3', idle, { intent: 'CALL', slot: 'operator3' }));
  it('noisy: "umm CALL lineman four please!"', () => cmd('umm CALL lineman four please!', idle, { intent: 'CALL', slot: 'lineman4' }));
  it('"call operator number 2" ignores the word number', () => cmd('call operator number 2', idle, { intent: 'CALL', slot: 'operator2' }));
  it('"do" after a role is the number two, not "no"', () => cmd('call lineman do', idle, { intent: 'CALL', slot: 'lineman2' }));
});

describe('ask and disambiguation', () => {
  it('bare "call operator" asks for the number', () => {
    const r = parseCommand('call operator', idle);
    expect(r.kind).toBe('ask');
    expect(r.reason).toBe('missing-number');
    expect(r.followUp).toEqual({ intent: 'CALL', role: 'operator' });
  });
  it('"call 3" asks which role', () => {
    const r = parseCommand('call 3', idle);
    expect(r.kind).toBe('ask');
    expect(r.reason).toBe('missing-role');
  });
  it('"call operator for" is a disambiguation between Operator 4 and Operator 1', () => {
    const r = parseCommand('call operator for', idle);
    expect(r.kind).toBe('disambiguate');
    expect(r.alternatives.map((a) => a.slot)).toEqual(['operator4', 'operator1']);
    expect(r.question).toContain('Operator 4');
    expect(r.question).toContain('Operator 1');
  });
  it('a follow-up answer resolves the question: "four" after "call operator for"', () => {
    const first = parseCommand('call operator for', idle);
    cmd('four', { ...idle, followUp: first.followUp }, { intent: 'CALL', slot: 'operator4' });
    cmd('ek', { ...idle, followUp: { intent: 'CALL', role: 'lineman' } }, { intent: 'CALL', slot: 'lineman1' });
  });
  it('a number above four is refused', () => {
    expect(parseCommand('call operator 7', idle).reason).toBe('bad-number');
  });
  it('nonsense is unknown', () => {
    const r = parseCommand('banana smoothie', idle);
    expect(r.kind).toBe('unknown');
    expect(parseCommand('', idle).reason).toBe('empty');
  });
  it('low recogniser confidence asks again even for a clean command', () => {
    const r = parseCommand('call operator 1', { ...idle, confidence: 0.05 });
    expect(r.kind).toBe('ask'); // 0.5 * 0.05 + 0.3 + 0.2 = 0.525, below the 0.6 threshold
    expect(r.reason).toBe('low-confidence');
    expect(r.confidence).toBe(0.525);
  });
});

describe('confirmations and call control', () => {
  it('yes in three languages while confirming', () => {
    cmd('haan', confirming, { intent: 'YES' });
    cmd('houdu', confirming, { intent: 'YES' });
    cmd('ji haan', confirming, { intent: 'YES' });
    cmd('theek hai', confirming, { intent: 'YES' });
    cmd('ಹೌದು', confirming, { intent: 'YES' });
    cmd('हाँ', confirming, { intent: 'YES' });
  });
  it('no in three languages while confirming', () => {
    cmd('beda', confirming, { intent: 'NO' });
    cmd('nahi', confirming, { intent: 'NO' });
    cmd('ಬೇಡ', confirming, { intent: 'NO' });
    cmd('नहीं', confirming, { intent: 'NO' });
  });
  it('"cancel" means NO while confirming and CANCEL in an error', () => {
    cmd('cancel', confirming, { intent: 'NO' });
    cmd('cancel', error, { intent: 'CANCEL' });
  });
  it('merge variants with two calls', () => {
    cmd('merge', twoCalls, { intent: 'MERGE' });
    cmd('marge karo', twoCalls, { intent: 'MERGE' });
    cmd('merge madi', twoCalls, { intent: 'MERGE' });
    cmd('मर्ज', twoCalls, { intent: 'MERGE' });
  });
  it('add and drop with a slot', () => {
    cmd('add lineman 2', merged, { intent: 'ADD', slot: 'lineman2' });
    cmd('drop lineman 2', merged, { intent: 'DROP', slot: 'lineman2' });
    cmd('hata do lineman 2', merged, { intent: 'DROP', slot: 'lineman2' });
  });
  it('"jodo lineman 2" adds, bare "jodo" with two calls merges', () => {
    cmd('jodo lineman 2', merged, { intent: 'ADD', slot: 'lineman2' });
    cmd('जोड़ो', twoCalls, { intent: 'MERGE' });
  });
  it('hang up variants', () => {
    cmd('hang up', connected, { intent: 'HANGUP' });
    cmd('end call', connected, { intent: 'HANGUP' });
    cmd('kaat do', connected, { intent: 'HANGUP' });
    cmd('cut', connected, { intent: 'HANGUP' });
  });
  it('hold and resume', () => {
    cmd('hold', connected, { intent: 'HOLD' });
    cmd('ruko', connected, { intent: 'HOLD' });
    cmd('resume', onHold, { intent: 'RESUME' });
  });
  it('retry in an error state', () => cmd('retry', error, { intent: 'RETRY' }));
});

describe('logging words', () => {
  it('feeder forms: "F 2", "feeder two", "eff two", "F do"', () => {
    cmd('F 2', logFeeder, { intent: 'FEEDER', feeder: 2 });
    cmd('feeder two', logFeeder, { intent: 'FEEDER', feeder: 2 });
    cmd('eff two', logFeeder, { intent: 'FEEDER', feeder: 2 });
    cmd('F do', logFeeder, { intent: 'FEEDER', feeder: 2 });
    cmd('feeder twelve', logFeeder, { intent: 'FEEDER', feeder: 12 });
  });
  it('a bare number answers "Which feeder?"', () => cmd('seven', logFeeder, { intent: 'FEEDER', feeder: 7 }));
  it('feeder and status in one sentence', () => cmd('feeder 3 tripped', logFeeder, { intent: 'FEEDER', feeder: 3, status: 'tripped' }));
  it('feeder 25 is refused', () => expect(parseCommand('feeder 25', logFeeder).reason).toBe('bad-feeder'));
  it('status words including the misheard ones', () => {
    cmd('stripped', logStatus, { intent: 'STATUS', status: 'tripped' });
    cmd('under LC', logStatus, { intent: 'STATUS', status: 'underLC' });
    cmd('under L C', logStatus, { intent: 'STATUS', status: 'underLC' });
    cmd('line clear', logStatus, { intent: 'STATUS', status: 'underLC' });
    cmd('charged', logStatus, { intent: 'STATUS', status: 'charged' });
    cmd('test charged', logStatus, { intent: 'STATUS', status: 'charged' });
  });
  it('yes saves and skip skips', () => {
    cmd('yes', logConfirm, { intent: 'YES' });
    cmd('skip', logFeeder, { intent: 'SKIP' });
  });
});

describe('context rules', () => {
  it('YES and NO are blocked when nothing is pending', () => {
    expect(parseCommand('yes', idle).reason).toBe('no-confirmation-pending');
    expect(parseCommand('no', connected).kind).toBe('blocked');
  });
  it('MERGE is blocked with fewer than two calls', () => {
    expect(parseCommand('merge', connected).reason).toBe('need-two-calls');
    expect(parseCommand('merge', idle).kind).toBe('blocked');
  });
  it('feeder and status words are blocked outside logging', () => {
    expect(parseCommand('F 2', idle).reason).toBe('not-logging');
    expect(parseCommand('charged', connected).reason).toBe('not-logging');
  });
  it('calling is blocked while logging', () => {
    expect(parseCommand('call operator 1', logFeeder).reason).toBe('finish-logging');
  });
  it('hold needs an active call, retry needs an error', () => {
    expect(parseCommand('hold', idle).reason).toBe('nothing-to-hold');
    expect(parseCommand('retry', idle).reason).toBe('nothing-to-retry');
  });
});

describe('alternatives and snapshots', () => {
  it('picks the best reading across recogniser alternatives', () => {
    const r = parseAlternatives([
      { transcript: 'cool operator', confidence: 0.9 },
      { transcript: 'call operator 2', confidence: 0.6 },
    ], idle);
    expect(r.kind).toBe('command');
    expect(r.slot).toBe('operator2');
  });
  it('builds a parser context from an orchestrator snapshot', () => {
    const snap = { state: 'LOGGING', ctx: { calls: [], logDraft: { step: 'confirm' } } };
    expect(contextFromSnapshot(snap)).toEqual({ state: 'LOGGING', liveCalls: 0, logStep: 'confirm', confirmPending: true });
  });
});
