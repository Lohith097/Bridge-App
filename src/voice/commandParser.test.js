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
  it('"call operator for" is Operator 4 and "call lineman to" is Lineman 2: no question asked', () => {
    cmd('call operator for', idle, { intent: 'CALL', slot: 'operator4' });
    cmd('call lineman to', idle, { intent: 'CALL', slot: 'lineman2' });
    cmd('call operator too', idle, { intent: 'CALL', slot: 'operator2' });
    expect(parseCommand('call operator for', idle).kind).not.toBe('disambiguate');
  });
  it('a follow-up answer resolves the question: bare "four" after "call operator"', () => {
    const first = parseCommand('call operator', idle);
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

describe('bug fixes: hang up, confirmations, follow-up answers', () => {
  it('every hang-up wording works on an active call (connected, merged, ringing)', () => {
    ['hang up', 'disconnect', 'end', 'end call', 'cut', 'cut call', 'drop', 'kaat do'].forEach((w) => {
      cmd(w, connected, { intent: 'HANGUP' });
      cmd(w, merged, { intent: 'HANGUP' });
      cmd(w, { state: 'RINGING', liveCalls: 0 }, { intent: 'HANGUP' });
    });
  });
  it('"drop lineman 2" still drops one person, bare "drop" hangs up', () => {
    cmd('drop lineman 2', merged, { intent: 'DROP', slot: 'lineman2' });
    cmd('drop', merged, { intent: 'HANGUP' });
  });
  it('merge works on an active call with two parties, in every wording', () => {
    ['merge', 'marge', 'merge karo', 'merge madi', 'join', 'conference'].forEach((w) => cmd(w, twoCalls, { intent: 'MERGE' }));
  });
  it('yes variants: yeah, yep, yup, ok, okay, haan, houdu', () => {
    ['yeah', 'yep', 'yup', 'ok', 'okay', 'haan', 'houdu', 'yes please', 'yes sir'].forEach((w) => cmd(w, confirming, { intent: 'YES' }));
  });
  it('Bridge hearing itself ("no answer I will try") is not a NO', () => {
    expect(parseCommand('no answer', confirming).kind).toBe('unknown');
    expect(parseCommand('if no answer I will try operator 2', confirming).kind).not.toBe('command');
    expect(parseCommand('yes call it now please', confirming).kind).toBe('unknown');
  });
  it('the number question says "Say 1 to 4" and accepts a bare number or a full phrase', () => {
    const asked = parseCommand('call operator', idle);
    expect(asked.question).toBe('Which operator? Say 1 to 4.');
    const ctx = { ...idle, followUp: asked.followUp };
    cmd('1', ctx, { intent: 'CALL', slot: 'operator1' });
    cmd('one', ctx, { intent: 'CALL', slot: 'operator1' });
    cmd('two', ctx, { intent: 'CALL', slot: 'operator2' });
    cmd('ek', ctx, { intent: 'CALL', slot: 'operator1' });
    cmd('operator 3', ctx, { intent: 'CALL', slot: 'operator3' });
    cmd('lineman 1', ctx, { intent: 'CALL', slot: 'lineman1' });
    cmd('call lineman four', ctx, { intent: 'CALL', slot: 'lineman4' });
  });
});

describe('digits 1 to 4: every way Android Chrome might return them', () => {
  const WORDS = {
    1: ['1', '1.', 'One.', 'one', 'won', 'want', 'first', 'ek', 'ondu', 'number 1', 'Number one', '#1', '1st'],
    2: ['2', '2.', 'Two?', 'two', 'to', 'too', 'tu', 'second', 'do', 'eradu', 'number 2', '#2', '2nd'],
    3: ['3', '3!', 'three', 'tree', 'free', 'third', 'teen', 'mooru', 'number 3', '#3', '3rd'],
    4: ['4', '4,', 'four', 'for', 'fore', 'fourth', 'char', 'nalku', 'number 4', '#4', '4th'],
  };
  const prompt = { ...idle, followUp: { intent: 'CALL', role: 'operator' } };

  it('each spelling answers "Which operator? Say 1 to 4." (bare number, no extra words)', () => {
    [1, 2, 3, 4].forEach((n) => WORDS[n].forEach((w) => {
      const r = parseCommand(w, prompt);
      expect(`${w} -> ${r.kind}:${r.slot}`).toBe(`${w} -> command:operator${n}`);
    }));
  });
  it('each spelling works after a role, for operator and lineman', () => {
    [1, 2, 3, 4].forEach((n) => WORDS[n].forEach((w) => {
      expect(`${w} -> ${parseCommand(`call operator ${w}`, idle).slot}`).toBe(`${w} -> operator${n}`);
      expect(`${w} -> ${parseCommand(`call lineman ${w}`, idle).slot}`).toBe(`${w} -> lineman${n}`);
    }));
  });
  it('punctuation and capitals are stripped before matching', () => {
    cmd('Call Operator, ONE.', idle, { intent: 'CALL', slot: 'operator1' });
    cmd('CALL LINEMAN... FOR!', idle, { intent: 'CALL', slot: 'lineman4' });
  });
  it('a full phrase also answers the question ("lineman 3")', () => {
    cmd('lineman 3', prompt, { intent: 'CALL', slot: 'lineman3' });
  });
});

describe('alternatives: the first valid reading wins', () => {
  const prompt = { ...idle, followUp: { intent: 'CALL', role: 'operator' } };
  it('picks alternative #2 or #3 when #1 is not a command', () => {
    const r = parseAlternatives([
      { transcript: 'hmm', confidence: 0.6 },
      { transcript: '2', confidence: 0.4 },
      { transcript: 'two', confidence: 0.3 },
    ], prompt);
    expect(r.kind).toBe('command');
    expect(r.slot).toBe('operator2');
  });
  it('"call operator" in #1 does not hide "call operator 4" in #4', () => {
    const r = parseAlternatives([
      { transcript: 'call operator', confidence: 0.9 }, { transcript: 'cool operator', confidence: 0.5 },
      { transcript: 'call operators', confidence: 0.4 }, { transcript: 'call operator 4', confidence: 0.3 },
    ], idle);
    expect(r.slot).toBe('operator4');
  });
  it('when several alternatives are valid, the earliest (best) one wins, even with lower confidence', () => {
    const r = parseAlternatives([
      { transcript: 'call operator 1', confidence: 0.5 }, { transcript: 'call operator 2', confidence: 0.9 },
    ], idle);
    expect(r.slot).toBe('operator1');
  });
  it('handles five alternatives', () => {
    const alts = ['x', 'y', 'z', 'w', 'for'].map((t) => ({ transcript: t, confidence: 0.2 }));
    expect(parseAlternatives(alts, prompt).slot).toBe('operator4');
  });
});
