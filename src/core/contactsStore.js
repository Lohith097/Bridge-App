// 8 fixed contact slots, persisted to localStorage with a silent fallback to memory.

import { SLOT_IDS } from './states.js';

const KEY = 'bridge.contacts.v1';

// Fake numbers only.
export const SEED = Object.freeze([
  { id: 'operator1', label: 'Dommasandra', phone: '0000000001', backupId: 'operator2' },
  { id: 'operator2', label: 'Sarjapur', phone: '0000000002', backupId: null },
  { id: 'operator3', label: 'Hebbal', phone: '0000000003', backupId: null },
  { id: 'operator4', label: 'Whitefield', phone: '0000000004', backupId: null },
  { id: 'lineman1', label: 'Ravi, Sarjapur', phone: '0000000005', backupId: null },
  { id: 'lineman2', label: 'Suresh, Dommasandra', phone: '0000000006', backupId: null },
  { id: 'lineman3', label: 'Mahesh, Hebbal', phone: '0000000007', backupId: null },
  { id: 'lineman4', label: 'Kiran, Whitefield', phone: '0000000008', backupId: null },
]);

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function isValid(list) {
  return Array.isArray(list)
    && list.length === SLOT_IDS.length
    && SLOT_IDS.every((id) => list.some((c) => c && c.id === id && typeof c.label === 'string' && typeof c.phone === 'string'));
}

export function createContactsStore({ storage = defaultStorage() } = {}) {
  const seed = () => SEED.map((c) => ({ ...c }));
  let cache = null;

  function persist() {
    if (!storage) return;
    try { storage.setItem(KEY, JSON.stringify(cache)); } catch { /* quota or private mode: stay in memory */ }
  }

  function load() {
    if (storage) {
      try {
        const raw = storage.getItem(KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (isValid(parsed)) return SLOT_IDS.map((id) => ({ backupId: null, ...parsed.find((c) => c.id === id) }));
        }
      } catch { /* corrupt data: fall through to seed */ }
    }
    return seed();
  }

  cache = load();
  persist();

  return {
    getAll() { return cache.map((c) => ({ ...c })); },

    get(id) {
      const c = cache.find((x) => x.id === id);
      return c ? { ...c } : null;
    },

    update(id, patch = {}) {
      const c = cache.find((x) => x.id === id);
      if (!c) throw new Error(`Unknown slot: ${id}`);
      if ('label' in patch) c.label = String(patch.label).trim();
      if ('phone' in patch) c.phone = String(patch.phone).trim();
      if ('backupId' in patch) {
        const b = patch.backupId || null;
        if (b !== null && (!SLOT_IDS.includes(b) || b === id)) throw new Error(`Invalid backup slot: ${b}`);
        c.backupId = b;
      }
      persist();
      return { ...c };
    },

    reset() {
      cache = seed();
      persist();
      return this.getAll();
    },

    // { operator1: { id, label, backupId }, ... } for the state machine's ctx.contacts
    toContext() {
      const out = {};
      cache.forEach((c) => { out[c.id] = { id: c.id, label: c.label, backupId: c.backupId }; });
      return out;
    },
  };
}

export const contactsStore = createContactsStore();
