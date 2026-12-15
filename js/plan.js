// Pure plan/date logic for HealingPWA.
// Nothing in this file knows any dose, time, stop day or exercise from the
// clinical plan: every value is read from the plan object at runtime.
// Calendar days and clock displays are always evaluated in the plan timezone
// (Asia/Jerusalem), regardless of the device timezone.

export const DEFAULT_TIMEZONE = 'Asia/Jerusalem';
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

// ---------------------------------------------------------------------------
// Timezone + calendar dates
// ---------------------------------------------------------------------------

export function getPlanTimezone(plan) {
  const tz = plan && typeof plan.timezone === 'string' ? plan.timezone : '';
  if (tz) {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: tz }).format(new Date());
      return tz;
    } catch (_) {
      // fall through to the declared default
    }
  }
  return DEFAULT_TIMEZONE;
}

function partsFor(date, timeZone, options) {
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone, ...options });
  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return parts;
}

/** Calendar date (YYYY-MM-DD) of an instant in the given timezone. */
export function getDateKey(date, timeZone = DEFAULT_TIMEZONE) {
  const p = partsFor(date, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' });
  return `${p.year}-${p.month}-${p.day}`;
}

/** Minutes since local midnight of an instant in the given timezone. */
export function getClockMinutes(date, timeZone = DEFAULT_TIMEZONE) {
  const p = partsFor(date, timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const hour = Number(p.hour) % 24;
  return hour * 60 + Number(p.minute);
}

export function isValidDateKey(key) {
  const m = DATE_KEY_RE.exec(String(key || ''));
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function keyToUtc(key) {
  const m = DATE_KEY_RE.exec(key);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function utcToKey(ms) {
  const d = new Date(ms);
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Add calendar days to a YYYY-MM-DD key (pure calendar arithmetic, no DST). */
export function addDaysKey(key, days) {
  return utcToKey(keyToUtc(key) + days * DAY_MS);
}

/** b - a in calendar days. */
export function diffDays(a, b) {
  return Math.round((keyToUtc(b) - keyToUtc(a)) / DAY_MS);
}

/** ISO weekday of a calendar date: Monday=1 ... Sunday=7. */
export function weekdayISO(key) {
  const jsDay = new Date(keyToUtc(key)).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

export function formatNumericDateKey(key) {
  if (!isValidDateKey(key)) return '';
  const m = DATE_KEY_RE.exec(key);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function intlLocale(lang) {
  return lang === 'en' ? 'en-GB' : 'he-IL';
}

/** Format a calendar key for display without letting the device timezone shift it. */
export function formatDateKey(key, lang, options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) {
  if (!isValidDateKey(key)) return '';
  return new Intl.DateTimeFormat(intlLocale(lang), { timeZone: 'UTC', ...options }).format(new Date(keyToUtc(key) + 12 * 3600 * 1000));
}

export function formatWeekdayShort(key, lang) {
  return formatDateKey(key, lang, { weekday: 'short' });
}

export function formatDayNumber(key, lang) {
  return formatDateKey(key, lang, { day: 'numeric' });
}

/** Full current date at an instant, in the plan timezone. */
export function formatInstantDate(date, timeZone, lang) {
  return new Intl.DateTimeFormat(intlLocale(lang), {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/**
 * Exact marking timestamp: dd/mm/yyyy · HH:mm in the plan timezone.
 * The stored value is a full ISO instant; this is its display.
 */
export function formatMarkedAt(iso, timeZone, lang) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const p = partsFor(date, timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const hour = String(Number(p.hour) % 24).padStart(2, '0');
  return `${p.day}/${p.month}/${p.year} · ${hour}:${p.minute}`;
}

// ---------------------------------------------------------------------------
// Clock helpers
// ---------------------------------------------------------------------------

/** Valid wall-clock time for an input field: 00:00-23:59. */
export function sanitizeTime(value) {
  const m = TIME_RE.exec(String(value || ''));
  return m ? String(value) : null;
}

/** "HH:MM" -> minutes. Also accepts the display-only "24:00" sentinel. */
export function timeToMinutes(value) {
  const s = String(value || '');
  if (s === '24:00') return 24 * 60;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return null;
  return h * 60 + mi;
}

function uniqueSortedTimes(times) {
  const clean = [];
  for (const raw of Array.isArray(times) ? times : []) {
    const t = sanitizeTime(raw);
    if (t && !clean.includes(t)) clean.push(t);
  }
  return clean.sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
}

// ---------------------------------------------------------------------------
// Medication derivation
// ---------------------------------------------------------------------------

/** Last scheduled day number, or null when the plan gives no known stop day. */
export function getMedicationEndDay(med) {
  if (Number.isFinite(med && med.end_day)) return med.end_day;
  if (Number.isFinite(med && med.start_day) && Number.isFinite(med && med.duration_days)) {
    return med.start_day + med.duration_days - 1;
  }
  return null;
}

/**
 * Classify how a medication relates to a given day number.
 *
 * status:
 *  - scheduled: concrete times for today
 *  - as_needed: mode "as_needed" (never counted as missed)
 *  - needs_confirmation: conditional, phased-ambiguous or time-less entries
 *  - inactive: outside an explicit day range
 */
export function getMedicationState(med, day) {
  const mode = med && med.mode ? String(med.mode) : '';

  if (mode === 'as_needed') return { status: 'as_needed' };

  if (mode) {
    return {
      status: 'needs_confirmation',
      kind: 'conditional',
      replacesId: typeof med.replaces === 'string' ? med.replaces : null,
      timingAsWritten: typeof med.timing_as_written === 'string' ? med.timing_as_written : '',
    };
  }

  if (Array.isArray(med.phases) && med.phases.length > 0) {
    const idx = med.phases.findIndex(
      (phase) => phase && Number.isFinite(phase.start_day) && Number.isFinite(phase.end_day) && day >= phase.start_day && day <= phase.end_day
    );
    if (idx < 0) {
      return { status: 'needs_confirmation', kind: 'phase_outside', phases: med.phases, activePhaseIndex: -1 };
    }
    const phase = med.phases[idx];
    const times = uniqueSortedTimes(Array.isArray(phase.times) ? phase.times : med.times);
    const periods = Array.isArray(phase.periods) ? phase.periods.filter(Boolean) : null;
    const hasStatus = typeof phase.status === 'string' && phase.status.trim().length > 0;
    if (hasStatus || !periods || periods.length === 0 || times.length === 0) {
      return {
        status: 'needs_confirmation',
        kind: 'phase',
        phases: med.phases,
        activePhaseIndex: idx,
        timingAsWritten: typeof med.timing_as_written === 'string' ? med.timing_as_written : '',
      };
    }
    return { status: 'scheduled', times, endDay: getMedicationEndDay(med), activePhaseIndex: idx };
  }

  if (!Number.isFinite(med.start_day)) {
    return {
      status: 'needs_confirmation',
      kind: 'timing',
      timingAsWritten: typeof med.timing_as_written === 'string' ? med.timing_as_written : '',
    };
  }
  if (day < med.start_day) return { status: 'inactive' };

  const endDay = getMedicationEndDay(med);
  if (endDay !== null && day > endDay) return { status: 'inactive' };

  const times = uniqueSortedTimes(med.times);
  if (times.length === 0) {
    return {
      status: 'needs_confirmation',
      kind: 'timing',
      timingAsWritten: typeof med.timing_as_written === 'string' ? med.timing_as_written : '',
    };
  }
  return { status: 'scheduled', times, endDay };
}

function buildMedicationTasks(plan, day) {
  const tasks = [];
  const meds = Array.isArray(plan.medications) ? plan.medications : [];
  for (const med of meds) {
    if (!med || !med.id) continue;
    const state = getMedicationState(med, day);
    if (state.status !== 'scheduled') continue;
    for (const time of state.times) {
      tasks.push({
        id: `med:${med.id}:${time}`,
        type: 'medication',
        medId: med.id,
        time,
        timeLabel: time,
        sortMinutes: timeToMinutes(time),
        name: med.name || med.id,
        hebrewName: med.hebrew_name || '',
        dose: med.dose ?? null,
        doseUnit: med.dose_unit || '',
        strength: med.strength_as_written || '',
        purposeRaw: med.purpose || '',
        stopUnknown: state.endDay === null,
        untilDay: state.endDay,
      });
    }
  }
  return tasks;
}

function buildAsNeeded(plan, day) {
  const items = [];
  const meds = Array.isArray(plan.medications) ? plan.medications : [];
  for (const med of meds) {
    if (!med || !med.id) continue;
    const state = getMedicationState(med, day);

    // Optional doses attached to a scheduled medicine (e.g. the 24:00 entry).
    if (state.status === 'scheduled' && Array.isArray(med.optional_doses)) {
      med.optional_doses.forEach((opt, index) => {
        if (!opt) return;
        const display = String(opt.display_time || opt.time || '');
        const sortMinutes = timeToMinutes(display);
        items.push({
          id: `med:${med.id}:optional:${index}`,
          medId: med.id,
          source: 'optional',
          name: med.name || med.id,
          hebrewName: med.hebrew_name || '',
          dose: opt.dose ?? med.dose ?? null,
          doseUnit: opt.dose_unit || med.dose_unit || '',
          purposeRaw: med.purpose || '',
          timeLabel: display,
          nextDay: !opt.display_time && Number(opt.day_offset) > 0,
          conditionRaw: opt.condition || 'as_needed',
          timingAsWritten: '',
          alternatives: [],
          sortMinutes,
        });
      });
    }

    // Whole medicines whose mode is "as_needed".
    if (state.status === 'as_needed') {
      const start = Number.isFinite(med.start_day) ? med.start_day : null;
      const end = getMedicationEndDay(med);
      const started = start === null ? day >= 1 : day >= start;
      const notEnded = end === null || day <= end;
      if (!started || !notEnded) continue;
      const times = uniqueSortedTimes(med.times);
      items.push({
        id: `med:${med.id}:as_needed`,
        medId: med.id,
        source: 'mode',
        name: med.name || med.id,
        hebrewName: med.hebrew_name || '',
        dose: med.dose ?? null,
        doseUnit: med.dose_unit || '',
        purposeRaw: med.purpose || '',
        timeLabel: times.join(' · '),
        nextDay: false,
        conditionRaw: 'as_needed',
        timingAsWritten: med.timing_as_written || '',
        alternatives: Array.isArray(med.alternatives_as_written) ? med.alternatives_as_written.filter(Boolean) : [],
        sortMinutes: times.length ? timeToMinutes(times[0]) : null,
      });
    }
  }
  return items.sort((a, b) => {
    const av = a.sortMinutes === null ? Infinity : a.sortMinutes;
    const bv = b.sortMinutes === null ? Infinity : b.sortMinutes;
    return av - bv;
  });
}

function buildNeedsConfirmation(plan, day) {
  const items = [];
  const meds = Array.isArray(plan.medications) ? plan.medications : [];
  for (const med of meds) {
    if (!med || !med.id) continue;
    const state = getMedicationState(med, day);
    if (state.status !== 'needs_confirmation') continue;
    items.push({
      id: `confirm:${med.id}`,
      medId: med.id,
      kind: state.kind,
      name: med.name || med.id,
      hebrewName: med.hebrew_name || '',
      dose: med.dose ?? null,
      doseUnit: med.dose_unit || '',
      strength: med.strength_as_written || '',
      replacesId: state.replacesId || null,
      timingAsWritten: state.timingAsWritten || '',
      phases: Array.isArray(state.phases) ? state.phases : [],
      activePhaseIndex: Number.isInteger(state.activePhaseIndex) ? state.activePhaseIndex : -1,
    });
  }
  return items;
}

// ---------------------------------------------------------------------------
// Exercise derivation
// ---------------------------------------------------------------------------

/** Effective daily exercise window (user setting if editable and valid, else plan). */
export function getExerciseWindow(plan, settings) {
  const ex = (plan && plan.exercise) || {};
  const rules = (plan && plan.app_rules) || {};
  const editable = rules.exercise_window_editable !== false;
  const planWindow = ex.daytime_window || {};
  const planStart = sanitizeTime(planWindow.start);
  const planEnd = sanitizeTime(planWindow.end);
  const planValid = Boolean(planStart && planEnd && timeToMinutes(planStart) < timeToMinutes(planEnd));

  const custom = settings && settings.exerciseWindow ? settings.exerciseWindow : null;
  if (editable && custom) {
    const s = sanitizeTime(custom.start);
    const e = sanitizeTime(custom.end);
    if (s && e && timeToMinutes(s) < timeToMinutes(e)) {
      return {
        start: s,
        end: e,
        editable: true,
        isCustom: true,
        planStart: planValid ? planStart : null,
        planEnd: planValid ? planEnd : null,
        assumption: Boolean(planWindow.is_assumption),
        endInclusive: planWindow.end_inclusive !== false,
      };
    }
  }
  return {
    start: planValid ? planStart : null,
    end: planValid ? planEnd : null,
    editable,
    isCustom: false,
    planStart: planValid ? planStart : null,
    planEnd: planValid ? planEnd : null,
    assumption: Boolean(planWindow.is_assumption),
    endInclusive: planWindow.end_inclusive !== false,
  };
}

function exerciseAppliesToWeekday(days, weekday) {
  if (!Array.isArray(days) || days.length === 0) return true;
  return days.some((d) => Number(d) === weekday);
}

function buildExerciseTasks(plan, dateKey, day, settings) {
  const ex = plan && plan.exercise;
  if (!ex) return [];

  const startDay = Number.isFinite(ex.start_day) ? ex.start_day : 1;
  const endDay = Number.isFinite(ex.end_day)
    ? ex.end_day
    : Number.isFinite(ex.start_day) && Number.isFinite(ex.duration_days)
      ? ex.start_day + ex.duration_days - 1
      : null;
  if (day < startDay) return [];
  if (endDay !== null && day > endDay) return [];
  if (ex.enabled === false) return [];

  const weekday = weekdayISO(dateKey);
  if (!exerciseAppliesToWeekday(ex.days_of_week, weekday)) return [];

  const window = getExerciseWindow(plan, settings);
  const windowLabel = window.start && window.end ? `${window.start}–${window.end}` : '';
  const windowStartMinutes = window.start ? timeToMinutes(window.start) : null;

  const details = Array.isArray(ex.exercise_details) ? ex.exercise_details.filter((d) => d && d.id) : [];
  const specific = [];
  for (const detail of details) {
    if (detail.enabled === false) continue;
    if (Number.isFinite(detail.start_day) && day < detail.start_day) continue;
    if (Number.isFinite(detail.end_day) && day > detail.end_day) continue;
    const days = Array.isArray(detail.days_of_week) && detail.days_of_week.length > 0 ? detail.days_of_week : ex.days_of_week;
    if (!exerciseAppliesToWeekday(days, weekday)) continue;

    const times = uniqueSortedTimes(detail.times);
    const minutes = Number.isFinite(detail.minutes) ? detail.minutes : null;
    const timeLabel = times.length > 0 ? times.join(' · ') : windowLabel;
    let sortMinutes = null;
    if (times.length > 0) sortMinutes = timeToMinutes(times[0]);
    else if (windowStartMinutes !== null) sortMinutes = windowStartMinutes;

    specific.push({
      id: `exercise:${detail.id}`,
      type: 'exercise',
      exerciseId: String(detail.id),
      isSpecific: true,
      name: detail.name || detail.id,
      hebrewName: detail.hebrew_name || detail.hebrewName || '',
      instructions: detail.instructions || '',
      minutes,
      times,
      time: times.length > 0 ? times[0] : window.start || '',
      timeLabel,
      sortMinutes,
      window,
    });
  }
  if (specific.length > 0) return specific;

  // No specific exercises for today: fall back to the daily movement goal.
  const target = Number.isFinite(ex.frequency_minutes) ? ex.frequency_minutes : null;
  if (target === null) return [];
  return [
    {
      id: 'exercise:daily',
      type: 'exercise',
      exerciseId: null,
      isSpecific: false,
      name: '',
      hebrewName: '',
      instructions: '',
      minutes: target,
      times: [],
      time: window.start || '',
      timeLabel: windowLabel,
      sortMinutes: windowStartMinutes,
      window,
    },
  ];
}

// ---------------------------------------------------------------------------
// Day assembly, stats and next-up
// ---------------------------------------------------------------------------

export function computeDayNumber(day1Date, dateKey) {
  if (!isValidDateKey(day1Date) || !isValidDateKey(dateKey)) return null;
  return diffDays(day1Date, dateKey) + 1;
}

function compareTasks(a, b) {
  const av = a.sortMinutes === null ? Infinity : a.sortMinutes;
  const bv = b.sortMinutes === null ? Infinity : b.sortMinutes;
  if (av !== bv) return av - bv;
  if (a.type !== b.type) return a.type === 'medication' ? -1 : 1;
  return String(a.id).localeCompare(String(b.id));
}

/**
 * Derive everything shown for one calendar date.
 * day1Date may be null (then dayNumber is null and the day is empty).
 */
export function buildDay(plan, dateKey, day1Date, settings) {
  const dayNumber = computeDayNumber(day1Date, dateKey);
  if (dayNumber === null) {
    return {
      dateKey,
      dayNumber: null,
      tasks: [],
      medTasks: [],
      exerciseTasks: [],
      asNeeded: [],
      needsConfirmation: [],
      exerciseWindow: getExerciseWindow(plan, settings),
    };
  }
  const medTasks = buildMedicationTasks(plan, dayNumber);
  const exerciseTasks = buildExerciseTasks(plan, dateKey, dayNumber, settings);
  const tasks = [...medTasks, ...exerciseTasks].sort(compareTasks);
  return {
    dateKey,
    dayNumber,
    tasks,
    medTasks,
    exerciseTasks,
    asNeeded: buildAsNeeded(plan, dayNumber),
    needsConfirmation: buildNeedsConfirmation(plan, dayNumber),
    exerciseWindow: getExerciseWindow(plan, settings),
  };
}

const VALID_STATUSES = ['pending', 'completed', 'skipped', 'missed'];

export function entryFor(entries, dateKey, itemId) {
  const day = entries && entries[dateKey];
  const entry = day && day[itemId];
  if (entry && VALID_STATUSES.includes(entry.status)) return entry;
  return null;
}

export function statusFor(entries, dateKey, itemId) {
  const entry = entryFor(entries, dateKey, itemId);
  return entry ? entry.status : 'pending';
}

/** Completed / pending / skipped / missed counts for one derived day. */
export function getDayStats(day, entries) {
  const stats = { total: day.tasks.length, completed: 0, pending: 0, skipped: 0, missed: 0, pct: 0 };
  for (const task of day.tasks) {
    const status = statusFor(entries, day.dateKey, task.id);
    stats[status] += 1;
  }
  stats.pct = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
  return stats;
}

/**
 * Next pending task by clock time. Prefers the next upcoming pending task;
 * if every pending task is already in the past, returns the earliest one
 * flagged as past. Returns null when nothing is pending.
 */
export function pickNextUp(day, entries, nowMinutes) {
  const pending = day.tasks.filter((task) => statusFor(entries, day.dateKey, task.id) === 'pending').sort(compareTasks);
  if (pending.length === 0) return null;

  const upcoming = pending.find((task) => task.sortMinutes !== null && task.sortMinutes >= nowMinutes);
  if (upcoming) return { task: upcoming, upcoming: true };
  return { task: pending[0], upcoming: false };
}

/**
 * Last `count` calendar days ending at endKey (inclusive), oldest first,
 * each with its derived day, stats and weekday label data.
 */
export function buildRecentDays(plan, endKey, count, day1Date, settings, entries) {
  const days = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const dateKey = addDaysKey(endKey, -offset);
    const day = buildDay(plan, dateKey, day1Date, settings);
    days.push({ dateKey, day, stats: getDayStats(day, entries), isToday: offset === 0 });
  }
  return days;
}

/** Number of stored per-date status entries (for backup summaries). */
export function countEntries(entries) {
  let count = 0;
  if (!entries || typeof entries !== 'object') return 0;
  for (const date of Object.keys(entries)) {
    const day = entries[date];
    if (day && typeof day === 'object') count += Object.keys(day).length;
  }
  return count;
}
