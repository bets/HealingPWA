// Versioned localStorage state for HealingPWA.
//
// State shape (schemaVersion 2):
// {
//   schemaVersion: 2,
//   settings: { day1Date, language, exerciseWindow, filter },
//   entries: { "YYYY-MM-DD": { "item-id": { status, markedAt } } },
//   reviewChecks: { "review-id": { checked: true, checkedAt } }
// }
//
// Entries are keyed by calendar date + item id, never by day number and never
// tied to the shape of the plan. Plan updates therefore never rewrite or prune
// anything here: new plan items simply have no history yet, removed plan items
// keep theirs. Unknown extra fields on the state are preserved as well.

import { isValidDateKey } from './plan.js';
import { normalizeLanguage } from './i18n.js';

export const SCHEMA_VERSION = 2;
export const STATE_KEY = 'healingPWA.state.v2';
export const LEGACY_KEYS = ['healingPWA.state.v1', 'healingPWA.state'];
export const STATUSES = ['pending', 'completed', 'skipped', 'missed'];
export const FILTERS = ['all', 'medication', 'exercise'];
const EXPORT_VERSION = 1;

export function defaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      day1Date: null,
      language: 'en', // interface is English-only; kept for state-schema compatibility
      exerciseWindow: null,
      filter: 'all',
    },
    entries: {},
    reviewChecks: {},
  };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeSettings(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const out = { ...src };
  out.day1Date = isValidDateKey(src.day1Date) ? src.day1Date : null;
  out.language = normalizeLanguage(src.language);
  out.filter = FILTERS.includes(src.filter) ? src.filter : 'all';
  if (isPlainObject(src.exerciseWindow) && /^\d{2}:\d{2}$/.test(src.exerciseWindow.start || '') && /^\d{2}:\d{2}$/.test(src.exerciseWindow.end || '')) {
    out.exerciseWindow = { start: src.exerciseWindow.start, end: src.exerciseWindow.end };
  } else {
    out.exerciseWindow = null;
  }
  return out;
}

function normalizeEntry(rawEntry) {
  if (!isPlainObject(rawEntry) || !STATUSES.includes(rawEntry.status)) return null;
  const entry = { ...rawEntry };
  if (entry.status === 'pending') return null; // pending is represented by absence of an entry
  if (typeof entry.markedAt !== 'string' || Number.isNaN(new Date(entry.markedAt).getTime())) return null;
  return entry;
}

function normalizeEntries(rawEntries) {
  const out = {};
  if (!isPlainObject(rawEntries)) return out;
  for (const dateKey of Object.keys(rawEntries)) {
    if (!isValidDateKey(dateKey)) continue;
    const rawDay = rawEntries[dateKey];
    if (!isPlainObject(rawDay)) continue;
    for (const itemId of Object.keys(rawDay)) {
      const entry = normalizeEntry(rawDay[itemId]);
      if (!entry) continue;
      if (!out[dateKey]) out[dateKey] = {};
      out[dateKey][itemId] = entry;
    }
  }
  return out;
}

function normalizeReviewChecks(rawChecks) {
  const out = {};
  if (!isPlainObject(rawChecks)) return out;
  for (const id of Object.keys(rawChecks)) {
    const raw = rawChecks[id];
    // v1 stored plain booleans; v2 stores { checked, checkedAt }.
    if (raw === true) {
      out[id] = { checked: true, checkedAt: null };
      continue;
    }
    if (!isPlainObject(raw) || raw.checked !== true) continue;
    out[id] = {
      ...raw,
      checked: true,
      checkedAt: typeof raw.checkedAt === 'string' && !Number.isNaN(new Date(raw.checkedAt).getTime()) ? raw.checkedAt : null,
    };
  }
  return out;
}

/**
 * Migrate schemaVersion 1 -> 2.
 * v1 used a flat `statuses` map. Keys of the form "YYYY-MM-DD|item-id" are
 * converted losslessly; top-level day1Date / exerciseWindow / language /
 * reviewChecks are carried over. Entries that already exist under `entries`
 * are merged in, never replaced or dropped.
 */
function migrateV1ToV2(raw) {
  const entries = normalizeEntries(raw.entries);
  const statuses = isPlainObject(raw.statuses) ? raw.statuses : {};
  for (const key of Object.keys(statuses)) {
    const sep = key.indexOf('|');
    if (sep < 0) continue;
    const dateKey = key.slice(0, sep);
    const itemId = key.slice(sep + 1);
    if (!isValidDateKey(dateKey) || !itemId) continue;
    const entry = normalizeEntry(statuses[key]);
    if (!entry) continue;
    if (!entries[dateKey]) entries[dateKey] = {};
    if (!entries[dateKey][itemId]) entries[dateKey][itemId] = entry;
  }

  // Some v1 snapshots nested statuses by day number with a day1Date. Those
  // cannot be mapped to calendar dates safely without a Day 1, so they are
  // preserved untouched under legacyStatuses instead of being discarded.
  const legacyStatuses = { ...(isPlainObject(raw.legacyStatuses) ? raw.legacyStatuses : {}) };
  if (isPlainObject(raw.statusesByDay)) {
    for (const day of Object.keys(raw.statusesByDay)) {
      if (!(day in legacyStatuses)) legacyStatuses[day] = raw.statusesByDay[day];
    }
  }

  const settingsSource = isPlainObject(raw.settings)
    ? raw.settings
    : {
        day1Date: raw.day1Date ?? null,
        language: raw.language ?? null,
        exerciseWindow: raw.exerciseWindow ?? null,
        filter: raw.filter ?? 'all',
      };

  const out = {
    ...raw,
    schemaVersion: SCHEMA_VERSION,
    settings: normalizeSettings(settingsSource),
    entries,
    reviewChecks: normalizeReviewChecks(raw.reviewChecks ?? raw.reviewed ?? raw.checks),
  };
  delete out.statuses;
  delete out.statusesByDay;
  delete out.day1Date;
  delete out.language;
  delete out.exerciseWindow;
  delete out.filter;
  delete out.reviewed;
  delete out.checks;
  delete out.version;
  if (Object.keys(legacyStatuses).length > 0) out.legacyStatuses = legacyStatuses;
  else delete out.legacyStatuses;
  return out;
}

/**
 * Normalize/migrate any candidate state object. Returns null when the object
 * is not recognizably a HealingPWA state.
 */
export function normalizeState(raw) {
  if (!isPlainObject(raw)) return null;
  const looksLikeState =
    'schemaVersion' in raw ||
    'version' in raw ||
    'entries' in raw ||
    'statuses' in raw ||
    'statusesByDay' in raw ||
    ('settings' in raw && isPlainObject(raw.settings));
  if (!looksLikeState) return null;

  const version = Number(raw.schemaVersion ?? raw.version ?? 2);
  let migrated;
  if (version <= 1) {
    migrated = migrateV1ToV2(raw);
  } else {
    migrated = {
      ...raw,
      schemaVersion: Math.max(SCHEMA_VERSION, Number.isFinite(version) ? version : SCHEMA_VERSION),
      settings: normalizeSettings(raw.settings),
      entries: normalizeEntries(raw.entries),
      reviewChecks: normalizeReviewChecks(raw.reviewChecks),
    };
  }
  // A state always carries the v2 collections even if an older/forward version lacked them.
  if (!('entries' in migrated)) migrated.entries = {};
  if (!('reviewChecks' in migrated)) migrated.reviewChecks = {};
  if (!('settings' in migrated)) migrated.settings = normalizeSettings(null);
  return migrated;
}

function readJson(storage, key) {
  const text = storage.getItem(key);
  if (text === null) return { found: false, raw: null, text: null };
  try {
    return { found: true, raw: JSON.parse(text), text };
  } catch (_) {
    return { found: true, raw: null, text, corrupt: true };
  }
}

/**
 * Load state with v2 -> v1 -> legacy fallback. Returns { state, notice } where
 * notice is one of null | 'migrated' | 'recovered' | 'unavailable'.
 */
export function loadState(storage = globalThis.localStorage) {
  try {
    const current = readJson(storage, STATE_KEY);
    if (current.found && !current.corrupt) {
      const normalized = normalizeState(current.raw);
      if (normalized) {
        const serialized = JSON.stringify(normalized);
        if (serialized !== current.text) storage.setItem(STATE_KEY, serialized);
        return { state: normalized, notice: null };
      }
    }
    if (current.found) {
      // Keep the unreadable payload aside before starting a fresh v2 state.
      try {
        storage.setItem(`healingPWA.state.corrupt.${Date.now()}`, current.text ?? '');
      } catch (_) {
        /* storage may be full; recovery still proceeds */
      }
    }

    for (const legacyKey of LEGACY_KEYS) {
      const legacy = readJson(storage, legacyKey);
      if (legacy.found && !legacy.corrupt) {
        const normalized = normalizeState(legacy.raw);
        if (normalized) {
          // Leave the legacy key in place as a safety copy; v2 now takes precedence.
          storage.setItem(STATE_KEY, JSON.stringify(normalized));
          return { state: normalized, notice: 'migrated' };
        }
      }
    }
    return { state: defaultState(), notice: current.found ? 'recovered' : null };
  } catch (_) {
    return { state: defaultState(), notice: 'unavailable' };
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage.setItem(STATE_KEY, JSON.stringify(state));
    return true;
  } catch (_) {
    return false;
  }
}

/** Guarded reset helper: the UI asks for explicit confirmation before calling this. */
export function resetAllState(storage = globalThis.localStorage) {
  try {
    storage.removeItem(STATE_KEY);
    for (const key of LEGACY_KEYS) storage.removeItem(key);
  } catch (_) {
    /* ignore removal errors; a fresh state is still written below */
  }
  const fresh = defaultState();
  saveState(fresh, storage);
  return fresh;
}

export function setEntryStatus(state, dateKey, itemId, status) {
  if (!isValidDateKey(dateKey)) return null;
  if (!STATUSES.includes(status)) return null;
  if (!isPlainObject(state.entries)) state.entries = {};

  if (status === 'pending') {
    if (state.entries[dateKey]) {
      delete state.entries[dateKey][itemId];
      if (Object.keys(state.entries[dateKey]).length === 0) delete state.entries[dateKey];
    }
    return null;
  }
  if (!state.entries[dateKey]) state.entries[dateKey] = {};
  const entry = { status, markedAt: new Date().toISOString() };
  state.entries[dateKey][itemId] = entry;
  return entry;
}

export function setReviewChecked(state, reviewId, checked) {
  if (!reviewId) return;
  if (!isPlainObject(state.reviewChecks)) state.reviewChecks = {};
  if (checked) state.reviewChecks[reviewId] = { checked: true, checkedAt: new Date().toISOString() };
  else delete state.reviewChecks[reviewId];
}

export function makeExport(state) {
  return {
    app: 'HealingPWA',
    exportVersion: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    state: clone(state),
  };
}

/**
 * Parse an exported backup (or a raw state object). Throws Error with code
 * 'empty' or 'invalid' so the UI can show the matching message.
 */
export function parseImport(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) {
    const err = new Error('empty');
    err.code = 'empty';
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (_) {
    const err = new Error('invalid');
    err.code = 'invalid';
    throw err;
  }
  let candidate = parsed;
  if (isPlainObject(parsed) && 'state' in parsed) {
    if (parsed.app !== undefined && parsed.app !== 'HealingPWA') {
      const err = new Error('invalid');
      err.code = 'invalid';
      throw err;
    }
    candidate = parsed.state;
  }
  const normalized = normalizeState(candidate);
  if (!normalized) {
    const err = new Error('invalid');
    err.code = 'invalid';
    throw err;
  }
  let entryCount = 0;
  for (const dateKey of Object.keys(normalized.entries || {})) {
    const day = normalized.entries[dateKey];
    if (isPlainObject(day)) entryCount += Object.keys(day).length;
  }
  return { state: normalized, entryCount, day1Date: normalized.settings.day1Date || null };
}

// Kept for future additive merges; not used by the UI today.
export function mergeReviewChecks(base, incoming) {
  return { ...(isPlainObject(base) ? base : {}), ...(isPlainObject(incoming) ? incoming : {}) };
}
