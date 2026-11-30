// Multilingual fuzzy command parser.
//   parseCommand(transcript, ctx) -> { kind, intent, slot, feeder, status, confidence, alternatives, heard, reason?, question?, followUp? }
//
// kind: 'command' (safe to act on) | 'ask' (need more words) | 'disambiguate' (two readings) |
//       'blocked' (understood, but not allowed right now) | 'unknown' (nothing matched).
// ctx:  { state, liveCalls, logStep, confirmPending, confidence (0..1, recogniser), followUp }
//       Build it from an orchestrator snapshot with contextFromSnapshot().
// Score = 0.5 * recogniser confidence + 0.3 * intent match quality + 0.2 * slot match quality; below 0.6 we ask again.

import { STATES as S, INTENTS as I, SLOT_IDS } from '../core/states.js';
import {
  INTENT_WORDS, JOIN_WORDS, ROLE_WORDS, NUMBER_WORDS, WEAK_NUMBER_WORDS,
  FEEDER_WORDS, STATUS_WORDS, FILLER_WORDS, INTENT_LABEL,
} from './lexicon.js';

const NATIVE_DIGITS = { '०': 0, '१': 1, '२': 2, '३': 3, '४': 4, '५': 5, '६': 6, '७': 7, '८': 8, '९': 9,
  '೦': 0, '೧': 1, '೨': 2, '೩': 3, '೪': 4, '೫': 5, '೬': 6, '೭': 7, '೮': 8, '೯': 9 };

// Step 1: lowercase, strip punctuation and joiners, native digits to ASCII, split letters from digits.
export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[\u200c\u200d]/g, '')
    .replace(/[०-९೦-೯]/g, (d) => String(NATIVE_DIGITS[d]))
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/\bl c\b/g, 'lc')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// ---------- index built once from the lexicon ----------

const exact = new Map(); // word -> [{ kind, value, q }]
const phrases = []; // { toks, kind, value }
const fuzzyPool = []; // { word, kind, value }  (ascii words of 4+ letters)

function add(phrase, kind, value, q = 1) {
  const toks = normalize(phrase).split(' ').filter(Boolean);
  if (!toks.length) return;
  if (toks.length > 1) {
    phrases.push({ toks, kind, value });
    return;
  }
  const list = exact.get(toks[0]) || [];
  if (!list.some((c) => c.kind === kind && c.value === value)) list.push({ kind, value, q });
  exact.set(toks[0], list);
  if (toks[0].length >= 4 && /^[a-z]+$/.test(toks[0]) && kind !== 'number' && kind !== 'filler') {
    fuzzyPool.push({ word: toks[0], kind, value });
  }
}

Object.entries(INTENT_WORDS).forEach(([intent, words]) => words.forEach((w) => add(w, 'intent', intent)));
Object.entries(ROLE_WORDS).forEach(([role, words]) => words.forEach((w) => add(w, 'role', role)));
Object.entries(NUMBER_WORDS).forEach(([n, words]) => words.forEach((w) => add(w, 'number', Number(n))));
Object.entries(WEAK_NUMBER_WORDS).forEach(([w, n]) => add(w, 'number', n, 0.9));
FEEDER_WORDS.forEach((w) => add(w, 'feeder', 'F'));
Object.entries(STATUS_WORDS).forEach(([st, words]) => words.forEach((w) => add(w, 'status', st)));
FILLER_WORDS.forEach((w) => add(w, 'filler', null));
phrases.sort((a, b) => b.toks.length - a.toks.length);
const joinWords = new Set(JOIN_WORDS.map((w) => normalize(w)));

// ---------- tokens to items ----------

function fuzzyCandidates(tok) {
  if (tok.length < 4 || !/^[a-z]+$/.test(tok)) return []; // short words must match exactly ("do" must not become "no")
  const max = tok.length <= 5 ? 1 : 2;
  let best = max + 1;
  let found = [];
  for (const p of fuzzyPool) {
    const d = levenshtein(tok, p.word);
    if (d > max || d === 0) continue;
    if (d < best) { best = d; found = []; }
    if (d === best) found.push({ kind: p.kind, value: p.value, q: d === 1 ? 0.85 : 0.7 });
  }
  return found;
}

// Returns items in spoken order: { i, text, cands: [{ kind, value, q }] }. Fillers are dropped.
function analyse(norm) {
  const toks = norm.split(' ').filter(Boolean);
  const claimed = toks.map(() => false);
  const items = [];
  for (const p of phrases) {
    for (let i = 0; i + p.toks.length <= toks.length; i += 1) {
      if (claimed.slice(i, i + p.toks.length).some(Boolean)) continue;
      if (p.toks.every((t, k) => toks[i + k] === t)) {
        for (let k = 0; k < p.toks.length; k += 1) claimed[i + k] = true;
        items.push({ i, text: p.toks.join(' '), cands: [{ kind: p.kind, value: p.value, q: 1 }] });
      }
    }
  }
  toks.forEach((tok, i) => {
    if (claimed[i]) return;
    let cands = exact.get(tok) ? exact.get(tok).map((c) => ({ ...c })) : [];
    if (!cands.length && /^\d+$/.test(tok)) cands = [{ kind: 'number', value: Number(tok), q: 1 }];
    if (!cands.length) cands = fuzzyCandidates(tok);
    if (cands.length && cands.every((c) => c.kind === 'filler')) return;
    items.push({ i, text: tok, cands });
  });
  return items.sort((a, b) => a.i - b.i);
}

const has = (it, kind) => it.cands.some((c) => c.kind === kind);
const pick = (it, kind) => it.cands.filter((c) => c.kind === kind).sort((a, b) => b.q - a.q)[0];

// ---------- context helpers ----------

export function contextFromSnapshot(snap, extra = {}) {
  const { state, ctx } = snap;
  const logStep = ctx.logDraft && ctx.logDraft.step;
  return {
    state,
    liveCalls: ctx.calls.filter((c) => c.state !== 'ringing').length,
    logStep,
    confirmPending: state === S.CONFIRMING || (state === S.LOGGING && logStep === 'confirm'),
    ...extra,
  };
}

const SLOT_INTENTS = new Set([I.CALL, I.ADD, I.DROP]);
const OPTIONAL_SLOT_INTENTS = new Set([I.HOLD, I.RESUME]);

function blockReason(intent, c) {
  const live = c.liveCalls || 0;
  switch (intent) {
    case I.YES: case I.NO: return c.confirmPending ? null : 'no-confirmation-pending';
    case I.RETRY: return c.state === S.ERROR ? null : 'nothing-to-retry';
    case I.CANCEL: return c.state === S.ERROR ? null : 'nothing-to-cancel';
    case I.MERGE: return live >= 2 && (c.state === S.CONNECTED || c.state === S.ON_HOLD) ? null : 'need-two-calls';
    case I.HOLD: return c.state === S.CONNECTED ? null : 'nothing-to-hold';
    case I.RESUME: return c.state === S.ON_HOLD ? null : 'nothing-on-hold';
    case I.DROP: return live >= 1 ? null : 'no-one-on-line';
    case I.FEEDER: case I.STATUS: case I.SKIP: return c.state === S.LOGGING ? null : 'not-logging';
    case I.CALL: case I.ADD: return c.state === S.LOGGING ? 'finish-logging' : null;
    default: return null;
  }
}

// ---------- the parser ----------

export function parseCommand(transcript, ctx = {}) {
  const heard = normalize(transcript);
  const rc = ctx.confidence > 0 ? Math.min(ctx.confidence, 1) : 0.85; // 0 or missing means "unknown"
  const out = (kind, extra = {}) => ({
    kind, intent: null, slot: null, feeder: null, status: null, confidence: 0, alternatives: [], heard, ...extra,
  });
  if (!heard) return out('unknown', { reason: 'empty' });

  const items = analyse(heard);
  const fu = ctx.followUp || null;

  // Intent words. A word that is both CANCEL and NO means NO only while a confirmation is pending.
  const entries = [];
  items.forEach((it) => {
    const best = new Map();
    it.cands.filter((c) => c.kind === 'intent').forEach((c) => {
      if (!best.has(c.value) || best.get(c.value).q < c.q) best.set(c.value, c);
    });
    if (best.has(I.NO) && best.has(I.CANCEL)) best.delete(ctx.confirmPending ? I.CANCEL : I.NO);
    if (!best.size) return;
    const sorted = [...best.values()].sort((a, b) => b.q - a.q);
    entries.push({ it, top: sorted[0], second: sorted[1] });
  });
  entries.sort((a, b) => b.top.q - a.top.q || a.it.i - b.it.i);
  const primary = entries[0] || null;

  if (primary && primary.second && primary.top.q - primary.second.q <= 0.1) {
    const a = primary.top.value;
    const b = primary.second.value;
    return out('disambiguate', {
      intent: a,
      alternatives: [{ intent: a }, { intent: b }],
      confidence: 0.5,
      question: `Did you mean ${INTENT_LABEL[a]} or ${INTENT_LABEL[b]}? Say ${INTENT_LABEL[a]} or ${INTENT_LABEL[b]}.`,
    });
  }

  // Slot parts: a role word and the number next to it.
  const roleIdx = items.findIndex((it) => has(it, 'role'));
  const roleCand = roleIdx >= 0 ? pick(items[roleIdx], 'role') : null;
  let numIt = null;
  if (roleIdx >= 0) {
    for (let j = roleIdx + 1; j <= roleIdx + 3 && j < items.length && !numIt; j += 1) if (has(items[j], 'number')) numIt = items[j];
    for (let j = roleIdx - 1; j >= Math.max(0, roleIdx - 2) && !numIt; j -= 1) if (has(items[j], 'number')) numIt = items[j];
  } else {
    numIt = items.find((it) => has(it, 'number')) || null;
  }

  // Feeder and status parts (only acted on while logging).
  const fIdx = items.findIndex((it) => has(it, 'feeder'));
  let feeder = null;
  let feederQ = 1;
  if (fIdx >= 0) {
    for (let j = fIdx + 1; j <= fIdx + 2 && j < items.length && feeder === null; j += 1) {
      if (has(items[j], 'number')) feeder = pick(items[j], 'number').value;
    }
    feederQ = pick(items[fIdx], 'feeder').q;
  }
  const statusIt = items.find((it) => has(it, 'status')) || null;

  // Decide the intent.
  let intent = primary ? primary.top.value : null;
  let intentQ = primary ? primary.top.q : 1;
  let joinWord = primary ? joinWords.has(primary.it.text) : false;
  if (!intent) {
    if (fIdx >= 0) { intent = I.FEEDER; intentQ = feederQ; }
    else if (statusIt) { intent = I.STATUS; intentQ = pick(statusIt, 'status').q; }
    else if (ctx.state === S.LOGGING && ctx.logStep === 'feeder' && numIt && !roleCand) {
      intent = I.FEEDER;
      feeder = pick(numIt, 'number').value;
    } else if (fu) {
      intent = fu.intent;
    }
  }
  if (!intent) return out('unknown', { reason: 'no-match' });

  if (joinWord) {
    if (roleCand) intent = I.ADD;
    else intent = (ctx.liveCalls || 0) >= 2 ? I.MERGE : I.ADD;
  }
  if (intent === I.CANCEL && ctx.confirmPending) intent = I.NO;
  // A bare "drop" (no name, no number) means hang up. "drop lineman 2" still drops one person.
  if (intent === I.DROP && primary && primary.it.text === 'drop' && !roleCand && !numIt && !(fu && fu.intent === I.DROP)) intent = I.HANGUP;
  // A yes/no must be a short, clean answer. This stops Bridge's own "If no answer I will try..." being heard as NO.
  if ((intent === I.YES || intent === I.NO) && (items.length > 3 || items.some((it) => !it.cands.length))) {
    return out('unknown', { reason: 'not-a-confirmation' });
  }

  const blocked = blockReason(intent, ctx);
  if (blocked) return out('blocked', { intent, reason: blocked, confidence: rc });

  // Slot.
  let slot = null;
  let slotQ = 1;
  if (SLOT_INTENTS.has(intent) || OPTIONAL_SLOT_INTENTS.has(intent) || (fu && fu.intent === intent)) {
    const useFu = fu && fu.intent === intent;
    const role = roleCand ? roleCand.value : useFu ? fu.role : null;
    const roleQ = roleCand ? roleCand.q : 1;
    const numCand = numIt ? pick(numIt, 'number') : null;
    const n = numCand ? numCand.value : useFu ? fu.number : null;
    const numQ = numCand ? numCand.q : 1;

    if (SLOT_INTENTS.has(intent) || role || n) {
      const ask = (reason, question, followUp) => out('ask', { intent, reason, question, followUp, confidence: rc });
      if (!role && !n) return ask('missing-slot', 'Operator or lineman, and which number?', { intent });
      if (!n) return ask('missing-number', `Which ${role}? Say 1 to 4.`, { intent, role });
      if (!role) return ask('missing-role', 'Operator or lineman?', { intent, number: n });
      if (n < 1 || n > 4) return ask('bad-number', 'Say a number from 1 to 4.', { intent, role });

      slot = `${role}${n}`;
      if (!SLOT_IDS.includes(slot)) return ask('bad-number', 'Say a number from 1 to 4.', { intent, role });
      slotQ = (roleQ + numQ) / 2;
    }
  }

  // Feeder and status parts.
  let status = null;
  if (intent === I.FEEDER) {
    if (feeder === null || feeder < 1 || feeder > 20) {
      return out('ask', { intent, reason: 'bad-feeder', question: 'Say a feeder number, 1 to 20.', confidence: rc });
    }
    if (statusIt) status = pick(statusIt, 'status').value;
  }
  if (intent === I.STATUS) status = pick(statusIt, 'status').value;

  const score = 0.5 * rc + 0.3 * intentQ + 0.2 * slotQ;
  const result = out('command', {
    intent, slot, feeder: intent === I.FEEDER ? feeder : null, status, confidence: Number(score.toFixed(3)),
  });
  if (score < 0.6) return { ...result, kind: 'ask', reason: 'low-confidence' };
  return result;
}

// Parse every alternative the recogniser returned (Chrome orders them best first). The FIRST one that parses to a valid
// command or slot wins: on Android "2" or "4" is often alternative #2 or #3 while #1 is "to" or "for". If none is a
// command, keep the most informative reading (ask > blocked > unknown).
const RANK = { command: 5, disambiguate: 4, ask: 3, blocked: 2, unknown: 1 };
export function parseAlternatives(alternatives, ctx = {}) {
  const parsed = (alternatives || []).map((a) => parseCommand(a.transcript, { ...ctx, confidence: a.confidence }));
  if (!parsed.length) return parseCommand('', ctx);
  const firstCommand = parsed.find((p) => p.kind === 'command');
  if (firstCommand) return firstCommand;
  return parsed.reduce((best, p) => {
    if (RANK[p.kind] !== RANK[best.kind]) return RANK[p.kind] > RANK[best.kind] ? p : best;
    return p.confidence > best.confidence ? p : best;
  });
}
