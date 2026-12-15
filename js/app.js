// HealingIM (HealingPWA repo) — runtime UI. No build step, no dependencies, no notifications.
// All clinical facts are read from the plan JSON (PLAN_FILENAME) at load.

import { translate } from './i18n.js';
import {
  DEFAULT_TIMEZONE,
  getPlanTimezone,
  getDateKey,
  getClockMinutes,
  isValidDateKey,
  computeDayNumber,
  buildDay,
  getDayStats,
  pickNextUp,
  buildRecentDays,
  formatDateKey,
  formatWeekdayShort,
  formatDayNumber,
  formatInstantDate,
  formatMarkedAt,
  formatNumericDateKey,
  timeToMinutes,
  sanitizeTime,
  entryFor,
  getExerciseWindow,
} from './plan.js';
import {
  FILTERS,
  STATUSES,
  loadState,
  saveState,
  resetAllState,
  setEntryStatus,
  setReviewChecked,
  makeExport,
  parseImport,
  defaultState,
} from './store.js';

// Single active plan filename for the app; `tools/prepare_site.py` rewrites
// this line in the built `_site/js/app.js` from the repo-root `plan.filename`.
const PLAN_FILENAME = 'patient_recovery_core_v1_1.json';
const PLAN_URL = './' + PLAN_FILENAME;
const PLAN_FILE_NAME = PLAN_FILENAME;
const INSTALL_DISMISS_KEY = 'healingPWA.installDismissed';

const appEl = document.getElementById('app');

let plan = null;
let state = defaultState();
const lang = 'en';
let tz = DEFAULT_TIMEZONE;
let view = 'dashboard';
let activeNav = 'overview';
let lastRenderedDateKey = null;
let loadNotice = null;
let toastTimer = null;

// Install ("Add to Home Screen") state. The deferred event is deliberately kept
// in memory only; the dismissal flag is a small localStorage preference so the
// Today banner does not nag on every visit.
let deferredInstallPrompt = null;
let installOutcome = 'idle'; // idle | accepted | dismissed | installed

const ui = {
  onboardingDraft: '',
  onboardingError: false,
  settingsDraft: null,
  formError: null,
  notice: null,
  dialog: null,
  pendingImport: null,
  importSummary: null,
  toast: null,
  focusItem: null,
};

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function t(key, vars = {}, fallback = null) {
  return translate(lang, key, vars, fallback);
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function nowParts() {
  const now = new Date();
  return {
    now,
    dateKey: getDateKey(now, tz),
    minutes: getClockMinutes(now, tz),
    dateLabel: formatInstantDate(now, tz, lang),
  };
}

function effectiveDay1() {
  if (isValidDateKey(state.settings.day1Date)) return state.settings.day1Date;
  const fromPlan = plan && plan.activation ? plan.activation.discharge_date : null;
  return isValidDateKey(fromPlan) ? fromPlan : null;
}

function ruleEditableWindow() {
  return !(plan && plan.app_rules && plan.app_rules.exercise_window_editable === false);
}

function planWindowValues() {
  const w = (plan && plan.exercise && plan.exercise.daytime_window) || {};
  return { start: sanitizeTime(w.start) || '', end: sanitizeTime(w.end) || '' };
}

function persist() {
  return saveState(state);
}

function setToast(key, vars = {}) {
  ui.toast = { key, vars };
}

// ---------------------------------------------------------------------------
// Icons and brand mark (inline, local, no external assets)
// ---------------------------------------------------------------------------

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.5 1.5L7.5 5"/><path d="m3.5 12 1.5 1.5L7.5 11"/><path d="m3.5 18 1.5 1.5L7.5 17"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 5.5v15.5"/><path d="M8 7.5h8M8 11.5h6"/>',
  sliders: '<path d="M4 6h8M17 6h3M4 12h3M12 12h8M4 18h7M16 18h4"/><circle cx="14.5" cy="6" r="2.2"/><circle cx="9.5" cy="12" r="2.2"/><circle cx="13.5" cy="18" r="2.2"/>',
  bellOff: '<path d="M3.5 3.5l17 17"/><path d="M7.5 8.2A5.5 5.5 0 0 1 17.5 11c0 4 2 5.5 2 5.5H8"/><path d="M6 16.5c0-2 1.5-2 1.5-8.3"/><path d="M10 21h4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  skip: '<path d="m5.5 6 7.5 6-7.5 6z"/><path d="M18.5 6v12"/>',
  circleX: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  circle: '<circle cx="12" cy="12" r="8.5"/>',
  pill: '<path d="m10.5 20.5 10-10a5 5 0 0 0-7-7l-10 10a5 5 0 0 0 7 7Z"/><path d="m8.5 8.5 7 7"/>',
  activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
  alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a13 13 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  download: '<path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M4 20h16"/>',
  upload: '<path d="M12 16V4M7.5 8.5 12 4l4.5 4.5M4 20h16"/>',
  reset: '<path d="M4 4v6h6"/><path d="M5.5 15a8 8 0 1 0 1.5-8.5L4 10"/>',
  heart: '<path d="M20.8 5.6a5.3 5.3 0 0 0-7.5 0L12 6.9l-1.3-1.3a5.3 5.3 0 0 0-7.5 7.5L12 21l8.8-7.9a5.3 5.3 0 0 0 0-7.5Z"/>',
  hexagram: '<path d="M12 3.2 20.4 17.8H3.6Z"/><path d="M12 20.8 3.6 6.2h16.8Z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1 0l2-2A5 5 0 0 0 12 4l-1 1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20l1-1"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
};

function icon(name, size = 20, extraClass = '') {
  return `<svg class="icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
}

// Star of David (hexagram with a hexagonal hole) on the 48x48 brand tile.
// Same geometry as icons/*.png (see make_icons.py): outer radius 12.194,
// inner radius R/sqrt(3), hole radius 0.38*R.
const BRAND_STAR_PATH = 'M34.56 17.9 27.52 17.9 24 11.81 20.48 17.9 13.44 17.9 16.96 24 13.44 30.1 20.48 30.1 24 36.19 27.52 30.1 34.56 30.1 31.04 24Z M28.63 24 26.32 19.99 21.68 19.99 19.37 24 21.68 28.01 26.32 28.01Z';

function brandMark(variant = 'purple', size = 42) {
  const onLight = variant === 'purple'; // purple tile, white hexagram
  const bg = onLight ? '#5b3fd6' : '#ffffff';
  const star = onLight ? '#ffffff' : '#5b3fd6';
  return `<svg class="brand-mark" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><rect width="48" height="48" rx="14" fill="${bg}"/><path fill-rule="evenodd" d="${BRAND_STAR_PATH}" fill="${star}"/></svg>`;
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

function doseLabel(dose, unit) {
  if (dose === null || dose === undefined || dose === '') return '';
  const unitKey = `unit.${String(unit || '').toLowerCase()}.${Number(dose) === 1 ? 'one' : 'many'}`;
  const unitText = unit ? t(unitKey, {}, String(unit)) : '';
  return unitText ? t('task.doseLabel', { dose, unit: unitText }) : String(dose);
}

function purposeLabel(raw) {
  if (!raw) return '';
  return t(`purpose.${String(raw).toLowerCase()}`, {}, String(raw));
}

function periodLabel(raw) {
  if (!raw) return '';
  return t(`period.${String(raw).toLowerCase()}`, {}, String(raw));
}

function displayNames(item) {
  // English is always the primary label. Where the plan JSON carries a Hebrew
  // name (e.g. רוקסט פלוס / אופטלגין), it is shown as a secondary hint.
  return {
    primary: item.name || item.hebrewName || '',
    secondary: item.hebrewName && item.name && item.hebrewName !== item.name ? item.hebrewName : '',
  };
}

function nameHtml(primary, secondary) {
  return `${esc(primary)}${secondary ? ` <span class="task-alt task-alt--he" lang="he" dir="rtl">${esc(secondary)}</span>` : ''}`;
}

function formatWhen(iso) {
  return iso ? formatMarkedAt(iso, tz, lang) : '';
}

function statusIcon(status) {
  return { pending: 'circle', completed: 'check', skipped: 'skip', missed: 'circleX' }[status] || 'circle';
}

function dayLabelFor(n) {
  return n === null ? '' : t('common.day', { n });
}

function greetingHtml(dayNumber) {
  if (dayNumber === null) return '';
  if (dayNumber < 1) return `<h1 class="hero-title"><span class="grad-text">${esc(t('header.beforeDayOne'))}</span></h1>`;
  return `<h1 class="hero-title">${esc(t('header.hello'))} <span class="grad-text">${esc(t('header.day', { n: dayNumber }))}</span></h1>`;
}

// ---------------------------------------------------------------------------
// Shell fragments
// ---------------------------------------------------------------------------

function navButton(target, iconName, label) {
  const active = activeNav === target;
  return `<button type="button" class="nav-btn ${active ? 'is-active' : ''}" data-action="nav" data-nav="${target}" ${active ? 'aria-current="page"' : ''}>${icon(iconName, 19)}<span>${esc(label)}</span></button>`;
}

function renderSidebar() {
  const version = (plan && plan.schema_version) || '—';
  return `<aside class="sidebar">
    <div class="brand">
      ${brandMark('light', 44)}
      <div class="brand-text"><div class="brand-name">${esc(t('app.name'))}</div><div class="brand-sub">${esc(t('brand.tagline'))}</div></div>
    </div>
    <nav class="nav" aria-label="${esc(t('aria.mainNav'))}">
      ${navButton('overview', 'home', t('sidebar.overview'))}
      ${navButton('tasks', 'tasks', t('sidebar.tasks'))}
      ${navButton('guidance', 'book', t('sidebar.guidance'))}
      <div class="nav-sep" aria-hidden="true"></div>
      ${navButton('settings', 'sliders', t('sidebar.settings'))}
    </nav>
    <div class="sidebar-foot">
      <div class="side-badge">${icon('bellOff', 15)}<span>${esc(t('sidebar.remindersOff'))}</span></div>
      <div class="side-private">${icon('lock', 14)}<span>${esc(t('sidebar.private'))}</span></div>
      <div class="side-version">${esc(t('sidebar.planVersion', { v: version }))}</div>
    </div>
  </aside>`;
}

function currentDayNumber() {
  const day1 = effectiveDay1();
  if (!day1) return null;
  return computeDayNumber(day1, getDateKey(new Date(), tz));
}

function renderMobileTopbar() {
  const n = currentDayNumber();
  const pill = n !== null && n >= 1 ? t('header.day', { n }) : t('common.today');
  return `<header class="mobile-topbar">
    <div class="brand brand--mobile">
      ${brandMark('purple', 36)}
      <div class="brand-text"><div class="brand-name">${esc(t('app.name'))}</div><div class="brand-sub">${esc(t('brand.tagline'))}</div></div>
    </div>
    <span class="mobile-day-pill">${esc(pill)}</span>
  </header>`;
}

function renderBottomNav() {
  const items = [
    { target: 'tasks', iconName: 'tasks', label: t('nav.today') },
    { target: 'overview', iconName: 'home', label: t('sidebar.overview') },
    { target: 'guidance', iconName: 'book', label: t('nav.guidance') },
    { target: 'settings', iconName: 'sliders', label: t('sidebar.settings') },
  ];
  return `<nav class="bottom-nav" aria-label="${esc(t('aria.mobileNav'))}">
    ${items.map((item) => {
      const active = activeNav === item.target;
      return `<button type="button" class="bottom-nav-btn ${active ? 'is-active' : ''}" data-action="nav" data-nav="${item.target}" ${active ? 'aria-current="page"' : ''}>${icon(item.iconName, 22)}<span>${esc(item.label)}</span></button>`;
    }).join('')}
  </nav>`;
}

function renderHero(dayNumber, now) {
  const subtitle = dayNumber !== null && dayNumber < 1
    ? t('header.subtitleBefore', { days: 1 - dayNumber })
    : t('header.subtitle');
  const version = (plan && plan.schema_version) || '—';
  return `<header class="hero card" id="hero">
    <div class="hero-copy">
      <p class="eyebrow">${icon('calendar', 15)}<span>${esc(now.dateLabel)}</span></p>
      ${greetingHtml(dayNumber)}
      <p class="hero-sub">${esc(subtitle)}</p>
    </div>
    <div class="plan-chip">
      <div class="plan-chip-mark">${brandMark('purple', 42)}</div>
      <div class="plan-chip-text"><strong>${esc(t('header.planChip'))}</strong><small>${esc(t('header.planChipSub', { v: version }))}</small></div>
    </div>
  </header>`;
}

function renderStats(stats) {
  const cards = [
    { key: 'completed', cls: 'done', iconName: 'check', value: stats.completed, label: t('stats.done'), sub: t('stats.subDone', { pct: stats.pct }) },
    { key: 'pending', cls: 'pending', iconName: 'clock', value: stats.pending, label: t('stats.pending'), sub: t('stats.subPending') },
    { key: 'skipped', cls: 'skipped', iconName: 'skip', value: stats.skipped, label: t('stats.skipped'), sub: t('stats.subSkipped') },
    { key: 'missed', cls: 'missed', iconName: 'circleX', value: stats.missed, label: t('stats.missed'), sub: t('stats.subMissed') },
  ];
  return `<section class="stats-grid" id="overview" aria-label="${esc(t('aria.stats'))}">
    ${cards.map((c) => `<article class="stat-card card stat-${c.cls}">
      <div class="stat-icon">${icon(c.iconName, 20)}</div>
      <div class="stat-body">
        <span class="stat-label">${esc(c.label)}</span>
        <strong class="stat-value">${c.value}</strong>
        <span class="stat-sub">${esc(c.sub)}</span>
      </div>
    </article>`).join('')}
  </section>`;
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

function taskMeta(task) {
  const bits = [];
  if (task.type === 'medication') {
    const d = doseLabel(task.dose, task.doseUnit);
    if (d) bits.push(`<span class="meta-pill meta-pill--dose">${esc(d)}</span>`);
    const p = purposeLabel(task.purposeRaw);
    if (p) bits.push(`<span class="meta-text">${esc(p)}</span>`);
  } else {
    if (Number.isFinite(task.minutes)) bits.push(`<span class="meta-pill">${esc(t('task.minutes', { n: task.minutes }))}</span>`);
    const w = task.window || {};
    if (task.isSpecific && task.times && task.times.length > 0 && w.start && w.end) {
      bits.push(`<span class="meta-text">${esc(t('task.window', { start: w.start, end: w.end }))}</span>`);
    }
  }
  return bits.join('');
}

function taskInstructions(task) {
  if (task.type !== 'exercise') return '';
  if (task.isSpecific) return task.instructions || '';
  const w = task.window || {};
  if (w.start && w.end) {
    return t('exercise.dailyInstructions', { minutes: task.minutes, start: w.start, end: w.end });
  }
  return t('exercise.dailyInstructionsNoWindow', { minutes: task.minutes });
}

function renderTask(task, dateKey) {
  const entry = entryFor(state.entries, dateKey, task.id);
  const status = entry ? entry.status : 'pending';
  const hasMark = !!(entry && entry.markedAt);
  const when = hasMark ? formatWhen(entry.markedAt) : '';
  const names = task.type === 'exercise' && !task.isSpecific
    ? { primary: t('exercise.dailyName'), secondary: '' }
    : displayNames(task);
  const isExercise = task.type === 'exercise';
  const instructions = taskInstructions(task);

  let stopChip = '';
  if (task.type === 'medication') {
    stopChip = task.stopUnknown
      ? `<span class="meta-warn">${icon('alert', 14)}<span>${esc(t('task.stopUnknown'))}</span></span>`
      : `<span class="meta-pill meta-pill--until">${esc(t('task.untilDay', { day: task.untilDay }))}</span>`;
  }

  return `<article class="task task--${status}" data-task-id="${esc(task.id)}" data-type="${task.type}" role="listitem">
    <div class="task-icon task-icon--${isExercise ? 'exercise' : 'medication'}">${icon(isExercise ? 'activity' : 'pill', 22)}</div>
    <div class="task-main">
      <div class="task-head">
        <h3 class="task-name">${nameHtml(names.primary, names.secondary)}</h3>
        <span class="status-pill status-pill--${status}">${icon(statusIcon(status), 14)}<span>${esc(t(`status.${status}`))}</span></span>
      </div>
      <div class="task-meta">
        <span class="time-chip ${isExercise ? 'time-chip--exercise' : ''}">${icon('clock', 13)}<span dir="ltr">${esc(task.timeLabel)}</span></span>
        ${taskMeta(task)}
      </div>
      ${stopChip ? `<div class="task-stopline">${stopChip}</div>` : ''}
      ${instructions ? `<p class="task-instructions">${esc(instructions)}</p>` : ''}
      <div class="task-foot">
        <div class="mark-info ${hasMark ? 'is-marked' : ''}">${icon(hasMark ? 'clock' : 'circle', 15)}<span>${hasMark ? esc(t('status.marked', { when })) : esc(t('status.unmarked'))}</span></div>
        <div class="status-actions" role="group" aria-label="${esc(t('status.groupLabel', { name: names.primary }))}">
          ${STATUSES.map((s) => `<button type="button" class="status-btn status-btn--${s} ${status === s ? 'is-active' : ''}" data-action="set-status" data-date="${esc(dateKey)}" data-item="${esc(task.id)}" data-status="${s}" aria-pressed="${status === s}">${icon(statusIcon(s), 15)}<span>${esc(t(`statusBtn.${s}`))}</span></button>`).join('')}
        </div>
      </div>
    </div>
  </article>`;
}

function renderAsNeededItem(item) {
  const names = displayNames(item);
  const d = doseLabel(item.dose, item.doseUnit);
  const time = item.timeLabel
    ? `<span class="time-chip time-chip--orange">${icon('clock', 13)}<span dir="ltr">${esc(item.timeLabel)}</span></span>`
    : '';
  const nextDay = item.nextDay ? ` <span class="meta-text">(${esc(t('asNeeded.nextDay'))})</span>` : '';
  const condition = item.conditionRaw ? t(`asNeeded.condition.${item.conditionRaw}`, {}, item.conditionRaw) : '';
  const note = item.source === 'optional'
    ? t('asNeeded.optionalNote')
    : (item.timingAsWritten || t('asNeeded.optionalNote'));

  return `<article class="info-item">
    <div class="info-icon info-icon--orange">${icon('pill', 18)}</div>
    <div class="info-body">
      <div class="info-title-row">
        <h4 class="info-name">${nameHtml(names.primary, names.secondary)}</h4>
        <div class="info-badges">${time}${nextDay}<span class="soft-pill soft-pill--orange">${esc(t('asNeeded.badge'))}</span></div>
      </div>
      <div class="task-meta">
        ${d ? `<span class="meta-pill meta-pill--dose">${esc(d)}</span>` : ''}
        ${purposeLabel(item.purposeRaw || '') ? `<span class="meta-text">${esc(purposeLabel(item.purposeRaw))}</span>` : ''}
        ${condition ? `<span class="meta-text">${esc(condition)}</span>` : ''}
      </div>
      <p class="info-note">${esc(note)}</p>
      ${item.alternatives && item.alternatives.length ? `<p class="info-note info-note--muted">${esc(t('asNeeded.alternatives', { list: item.alternatives.join(', ') }))}</p>` : ''}
    </div>
  </article>`;
}

function medLookup(id) {
  const list = (plan && plan.medications) || [];
  const med = list.find((m) => m && m.id === id);
  if (!med) return null;
  const names = displayNames({ name: med.name || med.id, hebrewName: med.hebrew_name || '' });
  return { med, names };
}

function phaseListHtml(item) {
  if (!item.phases || item.phases.length === 0) return '';
  return `<ul class="phase-list">
    ${item.phases.map((phase, index) => {
      const isCurrent = index === item.activePhaseIndex;
      const range = Number.isFinite(phase.start_day) && Number.isFinite(phase.end_day)
        ? t('confirm.phaseRange', { start: phase.start_day, end: phase.end_day })
        : '';
      const periods = Array.isArray(phase.periods) ? phase.periods.filter(Boolean).map(periodLabel).join(' · ') : '';
      return `<li class="phase-item ${isCurrent ? 'is-current' : ''}">
        <div class="phase-line">
          <span class="phase-range">${esc(range)}</span>
          ${periods ? `<span class="phase-periods">${esc(periods)}</span>` : ''}
          ${isCurrent ? `<span class="soft-pill soft-pill--purple">${esc(t('confirm.currentPhase'))}</span>` : ''}
        </div>
        ${phase.status ? `<p class="plan-quote"><span>${esc(t('confirm.planWording'))}:</span> ${esc(phase.status)}</p>` : ''}
      </li>`;
    }).join('')}
  </ul>`;
}

function renderNeedsConfirmationItem(item) {
  const names = displayNames(item);
  const d = doseLabel(item.dose, item.doseUnit);
  let body = '';

  if (item.kind === 'conditional') {
    const target = item.replacesId ? medLookup(item.replacesId) : null;
    const replacesName = target ? target.names.primary : (item.replacesId || '—');
    body = `<p class="confirm-lead">${esc(t('confirm.conditional', { replaces: replacesName }))}</p>
            <p class="confirm-auto">${icon('alert', 15)}<span>${esc(t('confirm.autoNote'))}</span></p>`;
  } else if (item.kind === 'phase' || item.kind === 'phase_outside') {
    body = `<p class="confirm-lead">${esc(t(item.kind === 'phase' ? 'confirm.phase' : 'confirm.phaseOutside'))}</p>
            ${phaseListHtml(item)}`;
  } else {
    body = `<p class="confirm-lead">${esc(t('confirm.timing'))}</p>
            ${item.timingAsWritten ? `<p class="plan-quote"><span>${esc(t('confirm.planWording'))}:</span> ${esc(item.timingAsWritten)}</p>` : ''}`;
  }

  return `<article class="info-item info-item--confirm">
    <div class="info-icon info-icon--amber">${icon('alert', 18)}</div>
    <div class="info-body">
      <div class="info-title-row">
        <h4 class="info-name">${nameHtml(names.primary, names.secondary)}</h4>
        <div class="info-badges">${d ? `<span class="meta-pill">${esc(d)}</span>` : ''}<span class="soft-pill soft-pill--amber">${esc(t('confirm.badge'))}</span></div>
      </div>
      ${body}
    </div>
  </article>`;
}

function renderTasksCard(day, stats, dateKey) {
  const filter = FILTERS.includes(state.settings.filter) ? state.settings.filter : 'all';
  const visible = filter === 'all' ? day.tasks : day.tasks.filter((task) => task.type === filter);
  const showMedSections = filter !== 'exercise';

  let emptyHeading = 'tasks.emptyTitle';
  let emptyBody = 'tasks.emptyBody';
  if (filter === 'medication') {
    emptyHeading = 'tasks.emptyMedTitle';
    emptyBody = 'tasks.emptyMedBody';
  } else if (filter === 'exercise') {
    emptyHeading = 'tasks.emptyExerciseTitle';
    emptyBody = 'tasks.emptyExerciseBody';
  }

  const filterButtons = FILTERS.map((f) => `<button type="button" class="filter-btn ${filter === f ? 'is-active' : ''}" data-action="filter" data-filter="${f}" aria-pressed="${filter === f}">${esc(t(`tasks.filter.${f}`))}</button>`).join('');

  const dateLabel = formatDateKey(dateKey, lang, { weekday: 'long', day: 'numeric', month: 'long' });
  const subtitle = day.dayNumber !== null && day.dayNumber >= 1
    ? t('tasks.subtitle', { day: dayLabelFor(day.dayNumber), date: dateLabel })
    : dateLabel;

  const asNeeded = showMedSections && day.asNeeded.length > 0 ? `<section class="sub-section" aria-labelledby="asneeded-title">
    <div class="sub-head">
      <div><h3 id="asneeded-title">${icon('clock', 18)}<span>${esc(t('asNeeded.title'))}</span></h3><p>${esc(t('asNeeded.subtitle'))}</p></div>
      <span class="soft-pill soft-pill--orange">${esc(t('asNeeded.notCounted'))}</span>
    </div>
    <div class="info-list">${day.asNeeded.map(renderAsNeededItem).join('')}</div>
  </section>` : '';

  const confirmation = showMedSections && day.needsConfirmation.length > 0 ? `<section class="sub-section" aria-labelledby="confirm-title">
    <div class="sub-head">
      <div><h3 id="confirm-title">${icon('alert', 18)}<span>${esc(t('confirm.title'))}</span></h3><p>${esc(t('confirm.subtitle'))}</p></div>
    </div>
    <div class="info-list">${day.needsConfirmation.map(renderNeedsConfirmationItem).join('')}</div>
  </section>` : '';

  return `<div class="card-head tasks-head">
      <div class="tasks-heading">
        <p class="card-eyebrow">${esc(day.dayNumber !== null && day.dayNumber >= 1 ? dayLabelFor(day.dayNumber) : t('common.today'))}</p>
        <h2 id="tasks-title">${esc(t('tasks.title'))}</h2>
        <p class="card-sub">${esc(subtitle)}</p>
      </div>
      <div class="filter-tabs" role="group" aria-label="${esc(t('aria.filter'))}">${filterButtons}</div>
    </div>
    <div class="progress-row">
      <div class="progress-track" role="presentation"><span style="width:${stats.pct}%"></span></div>
      <span class="progress-text">${esc(t('tasks.progress', { done: stats.completed, total: stats.total }))}</span>
    </div>
    ${visible.length > 0
      ? `<div class="task-list" role="list">${visible.map((task) => renderTask(task, dateKey)).join('')}</div>`
      : `<div class="empty-state">${icon('spark', 26)}<h3>${esc(t(emptyHeading))}</h3><p>${esc(t(emptyBody))}</p></div>`}
    ${asNeeded}
    ${confirmation}`;
}

// ---------------------------------------------------------------------------
// Next up, donut, week
// ---------------------------------------------------------------------------

function nextUpWhen(task, upcoming) {
  if (!upcoming) return t('nextUp.timePassed');
  if (task.type === 'exercise' && !(task.times && task.times.length > 0)) return t('nextUp.window');
  return t('nextUp.at', { time: task.timeLabel });
}

function renderNextUp(day, dateKey, nowMinutes) {
  const next = pickNextUp(day, state.entries, nowMinutes);
  if (!next) {
    const hasTasks = day.tasks.length > 0;
    const emptyStats = hasTasks ? getDayStats(day, state.entries) : null;
    const allCompleted = hasTasks && emptyStats.pending === 0 && emptyStats.completed === emptyStats.total;
    const title = hasTasks
      ? t(allCompleted ? 'nextUp.emptyTitle' : 'nextUp.nothingPendingTitle')
      : t('nextUp.nothingTitle');
    const body = hasTasks ? t('nextUp.emptyBody') : t('nextUp.nothingBody');
    return `<aside class="nextup-card card" id="today" aria-labelledby="nextup-title">
      <div class="nextup-orb nextup-orb--one" aria-hidden="true"></div>
      <div class="nextup-orb nextup-orb--two" aria-hidden="true"></div>
      <div class="nextup-head"><span class="nextup-kicker" id="nextup-title">${icon('spark', 16)}<span>${esc(t('nextUp.title'))}</span></span></div>
      <div class="nextup-empty">
        <div class="nextup-empty-icon">${icon(hasTasks ? 'check' : 'calendar', 26)}</div>
        <h3>${esc(title)}</h3>
        <p>${esc(body)}</p>
      </div>
    </aside>`;
  }

  const task = next.task;
  let names;
  if (task.type === 'exercise' && !task.isSpecific) names = { primary: t('exercise.dailyName'), secondary: '' };
  else names = displayNames(task);

  const metaBits = [];
  if (task.type === 'medication') {
    const d = doseLabel(task.dose, task.doseUnit);
    if (d) metaBits.push(d);
    const p = purposeLabel(task.purposeRaw);
    if (p) metaBits.push(p);
  } else if (Number.isFinite(task.minutes)) {
    metaBits.push(t('task.minutes', { n: task.minutes }));
  }

  const bigTime = task.type === 'exercise' && !(task.times && task.times.length > 0)
    ? (task.window && task.window.start ? `${task.window.start}–${task.window.end}` : '')
    : task.timeLabel;

  return `<aside class="nextup-card card" id="today" aria-labelledby="nextup-title">
    <div class="nextup-orb nextup-orb--one" aria-hidden="true"></div>
    <div class="nextup-orb nextup-orb--two" aria-hidden="true"></div>
    <div class="nextup-head">
      <span class="nextup-kicker" id="nextup-title">${icon('clock', 16)}<span>${esc(t('nextUp.title'))}</span></span>
      <span class="nextup-type">${esc(t(`type.${task.type}`))}</span>
    </div>
    <div class="nextup-time" dir="ltr">${esc(bigTime)}</div>
    <h3 class="nextup-name">${nameHtml(names.primary, names.secondary)}</h3>
    ${metaBits.length ? `<p class="nextup-meta">${esc(metaBits.join(' · '))}</p>` : ''}
    <p class="nextup-when">${esc(nextUpWhen(task, next.upcoming))}</p>
    <div class="nextup-actions">
      <button type="button" class="btn btn-white" data-action="set-status" data-date="${esc(dateKey)}" data-item="${esc(task.id)}" data-status="completed">${icon('check', 16)}<span>${esc(t('nextUp.doneBtn'))}</span></button>
      <button type="button" class="btn btn-ghost-light" data-action="nav" data-nav="tasks"><span>${esc(t('nextUp.viewTasks'))}</span>${icon('arrow', 15, 'icon-arrow')}</button>
    </div>
  </aside>`;
}

function renderDonut(stats) {
  const total = stats.total;
  const pct = stats.pct;
  const remaining = total - stats.completed;
  const dash = total > 0 ? `${pct} ${100 - pct}` : '0 100';
  return `<aside class="donut-card card" aria-labelledby="donut-title">
    <div class="card-head">
      <div><p class="card-eyebrow">${esc(t('common.today'))}</p><h2 id="donut-title">${esc(t('donut.title'))}</h2></div>
      <span class="soft-pill soft-pill--purple">${pct}%</span>
    </div>
    <div class="donut-wrap" role="img" aria-label="${esc(t('donut.aria', { pct, done: stats.completed, total }))}">
      <svg class="donut-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="donutGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#5b3fd6"/>
            <stop offset="0.55" stop-color="#8a56ee"/>
            <stop offset="1" stop-color="#ff7a59"/>
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r="46" fill="none" stroke="#efecf8" stroke-width="12"/>
        ${total > 0 && pct > 0 ? `<circle cx="60" cy="60" r="46" fill="none" stroke="url(#donutGrad)" stroke-width="12" stroke-linecap="round" pathLength="100" stroke-dasharray="${dash}" transform="rotate(-90 60 60)"/>` : ''}
      </svg>
      <div class="donut-center"><strong>${pct}%</strong><span>${esc(t('donut.of', { done: stats.completed, total }))}</span></div>
    </div>
    <div class="donut-legend">
      <div class="legend-row"><span class="legend-dot legend-dot--purple"></span><span class="legend-label">${esc(t('donut.completed'))}</span><strong>${stats.completed}</strong></div>
      <div class="legend-row"><span class="legend-dot legend-dot--orange"></span><span class="legend-label">${esc(t('donut.notCompleted'))}</span><strong>${remaining}</strong></div>
    </div>
    ${total === 0 ? `<p class="mini-note">${esc(t('donut.noTasks'))}</p>` : ''}
  </aside>`;
}

function renderWeek(day1, dateKey) {
  const recent = buildRecentDays(plan, dateKey, 7, day1, state.settings, state.entries);
  const totalDone = recent.reduce((sum, d) => sum + d.stats.completed, 0);
  const totalAll = recent.reduce((sum, d) => sum + d.stats.total, 0);
  return `<aside class="week-card card" aria-labelledby="week-title">
    <div class="card-head">
      <div><h2 id="week-title">${esc(t('week.title'))}</h2><p class="card-sub">${esc(t('week.subtitle'))}</p></div>
    </div>
    <div class="week-chart" role="group" aria-label="${esc(t('aria.week'))}">
      ${recent.map((d) => {
        const dateLabel = formatDateKey(d.dateKey, lang, { weekday: 'long', day: 'numeric', month: 'long' });
        const aria = t('week.dayAria', { date: dateLabel, done: d.stats.completed, total: d.stats.total });
        const pct = d.stats.pct;
        const fill = d.stats.total > 0 && pct > 0 ? Math.max(pct, 4) : 0;
        return `<div class="week-col ${d.isToday ? 'is-today' : ''}" role="img" tabindex="0" aria-label="${esc(aria)}" title="${esc(aria)}">
          <span class="week-pct">${d.stats.total > 0 ? `${pct}%` : '—'}</span>
          <div class="week-track"><span class="week-fill" style="height:${fill}%"></span></div>
          <span class="week-day">${esc(formatWeekdayShort(d.dateKey, lang))}</span>
          <span class="week-date">${esc(formatDayNumber(d.dateKey, lang))}</span>
        </div>`;
      }).join('')}
    </div>
    <p class="week-summary">${esc(t('week.summary', { done: totalDone, total: totalAll }))}</p>
  </aside>`;
}

// ---------------------------------------------------------------------------
// Guidance
// ---------------------------------------------------------------------------

function sourceText(sourceId) {
  const sources = (plan && plan.sources) || [];
  const src = sources.find((s) => s && s.id === sourceId);
  const desc = src && src.description ? src.description : '';
  return `${sourceId}${desc ? ` · ${desc}` : ''}`;
}

function safeWebsiteUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(value)) return `https://${value}`;
  return '';
}

function renderGuidance() {
  const instructions = Array.isArray(plan.instructions) ? plan.instructions : [];
  const reviewItems = Array.isArray(plan.review_items) ? plan.review_items : [];
  const checks = state.reviewChecks || {};
  const doneReviews = reviewItems.filter((it, i) => checks[(it && it.id) || `review-${i}`] && checks[(it && it.id) || `review-${i}`].checked).length;

  const instructionList = instructions.length > 0
    ? `<ol class="instruction-list">${instructions.map((instr, i) => `<li class="instruction-item">
        <span class="instruction-num" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
        <div class="instruction-body">
          <p>${esc(instr.text || '')}</p>
          <footer class="instruction-source">${icon('book', 13)}<span>${esc(t('guidance.source', { source: sourceText(instr.source_id || '') }))}</span></footer>
        </div>
      </li>`).join('')}</ol>`
    : '';

  const reviewList = reviewItems.length > 0
    ? `<ul class="review-list">${reviewItems.map((item, i) => {
        const id = (item && item.id) || `review-${i}`;
        const check = checks[id];
        const checked = Boolean(check && check.checked);
        const inputId = `review-check-${i}`;
        const when = checked && check.checkedAt ? t('guidance.checked', { when: formatWhen(check.checkedAt) }) : '';
        return `<li class="review-item ${checked ? 'is-checked' : ''}">
          <label class="review-label" for="${inputId}">
            <input id="${inputId}" type="checkbox" data-action="toggle-review" data-id="${esc(id)}" ${checked ? 'checked' : ''} aria-label="${esc(t('guidance.toggleAria', { text: item.text || '' }))}">
            <span class="review-box" aria-hidden="true">${icon('check', 14)}</span>
            <span class="review-text">
              <span class="review-question">${esc(item.text || '')}</span>
              <span class="review-meta">${checked ? esc(when || t('guidance.checkedNoTime')) : esc(t('guidance.unchecked'))}</span>
            </span>
          </label>
        </li>`;
      }).join('')}</ul>`
    : '';

  const clinic = (plan && plan.clinic) || {};
  const phoneHref = String(clinic.phone || '').replace(/[^\d+]/g, '');
  const email = String(clinic.email || '').trim();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const websiteHref = safeWebsiteUrl(clinic.website);

  const clinicLinks = [
    clinic.phone && phoneHref
      ? `<a class="clinic-link" href="tel:${esc(phoneHref)}">${icon('phone', 18)}<span><small>${esc(t('guidance.phone'))}</small><strong dir="ltr">${esc(clinic.phone)}</strong></span></a>`
      : '',
    email && emailOk
      ? `<a class="clinic-link" href="mailto:${esc(email)}">${icon('mail', 18)}<span><small>${esc(t('guidance.email'))}</small><strong dir="ltr">${esc(email)}</strong></span></a>`
      : '',
    clinic.website && websiteHref
      ? `<a class="clinic-link" href="${esc(websiteHref)}" target="_blank" rel="noopener noreferrer">${icon('globe', 18)}<span><small>${esc(t('guidance.website'))}</small><strong dir="ltr">${esc(clinic.website)}</strong></span></a>`
      : '',
  ].filter(Boolean).join('');

  return `<div class="card-head">
      <div>
        <p class="card-eyebrow">${icon('heart', 14)}<span>${esc(t('guidance.subtitle'))}</span></p>
        <h2 id="guidance-title">${esc(t('guidance.title'))}</h2>
      </div>
    </div>
    <div class="guidance-grid">
      <div class="guidance-col">
        <section class="guide-block" aria-labelledby="instructions-title">
          <div class="guide-head"><h3 id="instructions-title">${esc(t('guidance.instructionsTitle'))}</h3><p>${esc(t('guidance.instructionsNote'))}</p></div>
          ${instructionList}
        </section>
        <section class="guide-block" aria-labelledby="review-title">
          <div class="guide-head guide-head--row">
            <div><h3 id="review-title">${esc(t('guidance.reviewTitle'))}</h3><p>${esc(t('guidance.reviewNote'))}</p></div>
            <span class="soft-pill soft-pill--amber">${esc(t('guidance.reviewProgress', { done: doneReviews, total: reviewItems.length }))}</span>
          </div>
          ${reviewList}
        </section>
      </div>
      <div class="guidance-col">
        <section class="guide-block" aria-labelledby="clinic-title">
          <div class="guide-head"><h3 id="clinic-title">${esc(t('guidance.clinicTitle'))}</h3><p>${esc(t('guidance.clinicNote'))}</p></div>
          <div class="clinic-card">
            <div class="clinic-top">
              <div class="clinic-avatar">${icon('heart', 22)}</div>
              <div><strong class="clinic-name">${esc(clinic.name_as_written || '')}</strong></div>
            </div>
            <div class="clinic-links">${clinicLinks}</div>
          </div>
        </section>
        <div class="reminder-note">
          <div class="reminder-icon">${icon('bellOff', 19)}</div>
          <div><strong>${esc(t('guidance.remindersTitle'))}</strong><p>${esc(t('guidance.remindersBody'))}</p></div>
        </div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function renderDashboard() {
  const now = nowParts();
  const day1 = effectiveDay1();
  const day = buildDay(plan, now.dateKey, day1, state.settings);
  const stats = getDayStats(day, state.entries);
  lastRenderedDateKey = now.dateKey;

  return `<section class="dashboard" aria-label="${esc(t('sidebar.overview'))}">
    ${renderHero(day.dayNumber, now)}
    <div id="install-card-slot">${installBannerHtml()}</div>
    <div class="dash-layout">
      <div class="main-col">
        <section class="card tasks-card" id="tasks" aria-labelledby="tasks-title">${renderTasksCard(day, stats, now.dateKey)}</section>
      </div>
      <aside class="side-col">
        ${renderNextUp(day, now.dateKey, now.minutes)}
        ${renderDonut(stats)}
        ${renderWeek(day1, now.dateKey)}
      </aside>
      ${renderStats(stats)}
      <section class="card guidance-card" id="guidance" aria-labelledby="guidance-title">${renderGuidance()}</section>
    </div>
    <footer class="dashboard-foot">${icon('lock', 14)}<span>${esc(t('sidebar.private'))}</span></footer>
  </section>`;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function renderSettings() {
  const now = nowParts();
  const effective = effectiveDay1();
  const draft = ui.settingsDraft;
  const day1Val = draft ? draft.day1Date : (effective || '');
  const windowInfo = getExerciseWindow(plan, state.settings);
  const editable = ruleEditableWindow();
  const planWin = planWindowValues();
  const exStartVal = draft ? draft.exStart : (windowInfo.start || '');
  const exEndVal = draft ? draft.exEnd : (windowInfo.end || '');
  const previewDay = isValidDateKey(day1Val) ? computeDayNumber(day1Val, now.dateKey) : null;
  const custom = Boolean(state.settings.exerciseWindow);
  const savedNotice = ui.notice ? `<div class="form-notice" role="status">${icon('check', 16)}<span>${esc(ui.notice)}</span></div>` : '';
  const dayError = ui.formError && ui.formError.day ? `<p class="form-error" role="alert">${icon('alert', 16)}<span>${esc(t('settings.dayError'))}</span></p>` : '';
  const windowError = ui.formError && ui.formError.window ? `<p class="form-error" role="alert">${icon('alert', 16)}<span>${esc(t('settings.windowError'))}</span></p>` : '';
  const backupError = ui.formError && ui.formError.backup ? `<p class="form-error" role="alert">${icon('alert', 16)}<span>${esc(ui.formError.backup)}</span></p>` : '';

  const windowHelp = editable
    ? (planWin.start && planWin.end ? t('settings.windowHelpAssumption', { start: planWin.start, end: planWin.end }) : '')
    : (planWin.start && planWin.end ? t('settings.windowHelpFixed', { start: planWin.start, end: planWin.end }) : '');

  return `<section class="dashboard settings-view" aria-labelledby="settings-title">
    <header class="hero card settings-hero">
      <div class="hero-copy">
        <p class="eyebrow">${icon('sliders', 15)}<span>${esc(now.dateLabel)}</span></p>
        <h1 class="hero-title" id="settings-title">${esc(t('settings.title'))}</h1>
        <p class="hero-sub">${esc(t('settings.subtitle'))}</p>
      </div>
    </header>

    <div class="settings-grid">
      <section class="card settings-card">
        <div class="settings-card-head">
          <div class="settings-icon settings-icon--purple">${icon('calendar', 20)}</div>
          <div><h2>${esc(t('settings.dayCard'))}</h2></div>
        </div>
        ${savedNotice}
        <form id="settings-form" novalidate>
          <div class="field-group">
            <label for="day1-input">${esc(t('settings.dayLabel'))}</label>
            <div class="field-row">
              <input id="day1-input" name="day1" type="date" value="${esc(day1Val)}" required>
              <button type="button" class="btn btn-ghost" data-action="set-today-settings">${esc(t('settings.todayBtn'))}</button>
            </div>
            <p class="help">${esc(t('settings.dayHelp'))}</p>
            <p class="preview-line" id="day1-preview" aria-live="polite">${esc(previewDay !== null ? t('settings.dayPreview', { n: previewDay }) : t('settings.dayPreviewInvalid'))}</p>
            ${dayError}
          </div>

          <hr class="soft-rule">

          <div class="settings-card-head settings-card-head--sub">
            <div class="settings-icon settings-icon--orange">${icon('activity', 20)}</div>
            <div><h2>${esc(t('settings.windowCard'))}</h2></div>
          </div>
          <div class="field-group">
            <p class="help">${esc(windowHelp)}</p>
            <div class="time-fields">
              <div class="time-field">
                <label for="ex-start">${esc(t('settings.start'))}</label>
                <input id="ex-start" name="ex-start" type="time" value="${esc(exStartVal)}" step="60" ${editable ? '' : 'disabled'}>
              </div>
              <span class="time-dash" aria-hidden="true">–</span>
              <div class="time-field">
                <label for="ex-end">${esc(t('settings.end'))}</label>
                <input id="ex-end" name="ex-end" type="time" value="${esc(exEndVal)}" step="60" ${editable ? '' : 'disabled'}>
              </div>
            </div>
            <div class="window-meta">
              ${planWin.start && planWin.end ? `<span class="soft-pill">${esc(t('settings.windowPlanDefault', { start: planWin.start, end: planWin.end }))}</span>` : ''}
              ${custom ? `<span class="soft-pill soft-pill--purple">${esc(t('settings.windowCustom'))}</span>` : ''}
              ${editable && custom ? `<button type="button" class="btn btn-link" data-action="use-plan-window">${esc(t('settings.usePlanWindow'))}</button>` : ''}
            </div>
            ${windowError}
          </div>
          <div class="settings-actions">
            <button type="submit" class="btn btn-primary btn-lg">${icon('check', 18)}<span>${esc(t('settings.save'))}</span></button>
          </div>
        </form>
      </section>

      <div class="settings-side">
        <section class="card settings-card">
          <div class="settings-card-head">
            <div class="settings-icon settings-icon--orange">${icon('download', 20)}</div>
            <div><h2>${esc(t('settings.backupCard'))}</h2></div>
          </div>
          <p class="help">${esc(t('settings.backupHelp'))}</p>
          <div class="backup-actions">
            <button type="button" class="btn btn-primary" data-action="export">${icon('download', 17)}<span>${esc(t('settings.export'))}</span></button>
            <label class="btn btn-ghost file-btn" for="import-file">${icon('upload', 17)}<span>${esc(t('settings.import'))}</span></label>
            <input id="import-file" class="sr-only-input" type="file" accept="application/json,.json" aria-label="${esc(t('settings.import'))}">
          </div>
          <p class="help help--small">${esc(t('settings.importHint'))}</p>
          ${backupError}
        </section>

        <section class="card settings-card install-settings-card">
          <div class="settings-card-head">
            <div class="settings-icon settings-icon--purple">${icon('download', 20)}</div>
            <div><h2>${esc(t('install.settingsTitle'))}</h2></div>
          </div>
          <p class="help">${esc(t('install.settingsHelp'))}</p>
          <div id="install-settings-slot" class="install-settings-slot">${installSettingsHtml()}</div>
        </section>

        <section class="card settings-card">
          <div class="settings-card-head">
            <div class="settings-icon settings-icon--slate">${icon('lock', 20)}</div>
            <div><h2>${esc(t('settings.infoCard'))}</h2></div>
          </div>
          <ul class="info-points">
            <li>${icon('bellOff', 16)}<span>${esc(t('settings.infoReminders'))}</span></li>
            <li>${icon('lock', 16)}<span>${esc(t('settings.infoLocal'))}</span></li>
            <li>${icon('book', 16)}<span>${esc(t('settings.infoPlan', { file: PLAN_FILE_NAME }))}</span></li>
            <li>${icon('info', 16)}<span>${esc(t('settings.infoRules'))}</span></li>
          </ul>
        </section>
      </div>
    </div>

    <section class="card settings-card danger-card">
      <div>
        <div class="settings-card-head">
          <div class="settings-icon settings-icon--rose">${icon('reset', 20)}</div>
          <div><h2>${esc(t('settings.dangerTitle'))}</h2></div>
        </div>
        <p class="help">${esc(t('settings.dangerBody'))}</p>
      </div>
      <button type="button" class="btn btn-danger-ghost" data-action="reset-request">${icon('reset', 17)}<span>${esc(t('settings.reset'))}</span></button>
    </section>
  </section>`;
}

// ---------------------------------------------------------------------------
// Install ("Add to Home Screen") prompt
// ---------------------------------------------------------------------------

function isStandaloneDisplay() {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  } catch (_) {
    return false;
  }
}

function isInstallDismissed() {
  try {
    return localStorage.getItem(INSTALL_DISMISS_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function rememberInstallDismissed() {
  try {
    localStorage.setItem(INSTALL_DISMISS_KEY, '1');
  } catch (_) {
    /* private mode / storage disabled: dismissal simply lasts for this page view */
  }
}

function installInnerHtml(variant) {
  if (deferredInstallPrompt) {
    return `<div class="install-inner">
      <div class="install-icon">${icon('download', 24)}</div>
      <div class="install-copy">
        <p class="card-eyebrow">${esc(t('install.eyebrow'))}</p>
        <h3>${esc(t('install.title'))}</h3>
        <p>${esc(t('install.promptBody'))}</p>
        <div class="install-actions">
          <button type="button" class="btn btn-primary" data-action="install-app">${icon('download', 17)}<span>${esc(t('install.installBtn'))}</span></button>
          ${variant === 'banner' ? `<button type="button" class="btn btn-ghost" data-action="dismiss-install"><span>${esc(t('install.notNow'))}</span></button>` : ''}
        </div>
      </div>
    </div>`;
  }

  // Fallback when beforeinstallprompt never fires (for example iOS Safari, or
  // browsers that only offer installing from their own menu).
  return `<div class="install-inner install-inner--manual">
    <div class="install-icon install-icon--manual">${icon('home', 24)}</div>
    <div class="install-copy">
      <p class="card-eyebrow">${esc(t('install.eyebrow'))}</p>
      <h3>${esc(t('install.manualTitle'))}</h3>
      <p>${esc(t('install.manualBody'))}</p>
      <ol class="install-steps">
        <li>${esc(t('install.manualStep1'))}</li>
        <li>${esc(t('install.manualStep2'))}</li>
      </ol>
      ${variant === 'banner' ? `<div class="install-actions"><button type="button" class="btn btn-ghost" data-action="dismiss-install"><span>${esc(t('install.notNow'))}</span></button></div>` : ''}
    </div>
  </div>`;
}

function installBannerHtml() {
  if (isStandaloneDisplay() || installOutcome === 'installed' || installOutcome === 'accepted' || isInstallDismissed()) return '';
  return `<section class="install-banner card" aria-label="${esc(t('install.ariaBanner'))}">
    ${installInnerHtml('banner')}
    <button type="button" class="icon-btn install-close" data-action="dismiss-install" aria-label="${esc(t('install.dismissAria'))}">${icon('x', 18)}</button>
  </section>`;
}

function installSettingsHtml() {
  if (isStandaloneDisplay() || installOutcome === 'installed') {
    return `<div class="install-state" role="status">${icon('check', 22)}<div><strong>${esc(t('install.installedTitle'))}</strong><p>${esc(t('install.installedBody'))}</p></div></div>`;
  }
  if (installOutcome === 'accepted') {
    return `<div class="install-state install-state--ok" role="status">${icon('check', 22)}<div><strong>${esc(t('install.acceptedTitle'))}</strong><p>${esc(t('install.acceptedBody'))}</p></div></div>`;
  }
  return installInnerHtml('settings');
}

/** Update only the install slots so a late beforeinstallprompt never disrupts typing. */
function refreshInstallUI() {
  const bannerSlot = document.getElementById('install-card-slot');
  if (bannerSlot) bannerSlot.innerHTML = installBannerHtml();
  const settingsSlot = document.getElementById('install-settings-slot');
  if (settingsSlot) settingsSlot.innerHTML = installSettingsHtml();
}

async function handleInstallClick() {
  if (!deferredInstallPrompt) return;
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null; // a captured prompt event can only be used once
  let outcome = 'dismissed';
  try {
    const promptResult = promptEvent.prompt();
    if (promptResult && typeof promptResult.catch === 'function') promptResult.catch(() => {});
    const choice = await promptEvent.userChoice;
    outcome = choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch (_) {
    installOutcome = 'dismissed';
    rememberInstallDismissed();
    setToast('toast.installUnavailable');
    render({ scroll: 'preserve' });
    return;
  }
  installOutcome = outcome;
  rememberInstallDismissed();
  setToast(outcome === 'accepted' ? 'toast.installAccepted' : 'toast.installDismissed');
  render({ scroll: 'preserve' });
}

function dismissInstallBanner() {
  rememberInstallDismissed();
  setToast('toast.installDismissed');
  render({ scroll: 'preserve' });
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  if (installOutcome === 'accepted' || installOutcome === 'dismissed') installOutcome = 'idle';
  refreshInstallUI();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  installOutcome = 'installed';
  rememberInstallDismissed();
  setToast('toast.installDone');
  render({ scroll: 'preserve' });
});

// ---------------------------------------------------------------------------
// Onboarding, error, dialog, toast
// ---------------------------------------------------------------------------

function startupNoticeHtml() {
  if (!loadNotice || loadNotice === 'migrated') return '';
  const key = loadNotice === 'recovered' ? 'toast.stateRecovered' : 'toast.storageUnavailable';
  return `<div class="form-notice form-notice--warn" role="status">${icon('alert', 16)}<span>${esc(t(key))}</span></div>`;
}

function renderOnboarding() {
  const dateVal = ui.onboardingDraft || '';
  return `<div class="onboarding-wrap">
    <div class="onboarding-top">
      <div class="brand brand--dark">${brandMark('purple', 42)}<div class="brand-text"><div class="brand-name">${esc(t('app.name'))}</div><div class="brand-sub">${esc(t('brand.tagline'))}</div></div></div>
    </div>
    <main class="onboarding-card card" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" aria-describedby="onboarding-body">
      <div class="onboarding-art" aria-hidden="true">
        <div class="art-ring art-ring--one"></div>
        <div class="art-ring art-ring--two"></div>
        <div class="art-orb">${icon('hexagram', 34)}</div>
        <span class="art-spark art-spark--one">${icon('spark', 18)}</span>
        <span class="art-spark art-spark--two">${icon('spark', 13)}</span>
      </div>
      <p class="eyebrow">${esc(t('onboarding.eyebrow'))}</p>
      <h1 id="onboarding-title">${esc(t('onboarding.title'))}</h1>
      <p class="onboarding-lead" id="onboarding-body">${esc(t('onboarding.body'))}</p>
      ${startupNoticeHtml()}
      <form id="onboarding-form" novalidate>
        <label for="onboarding-date">${esc(t('onboarding.dateLabel'))}</label>
        <div class="date-row">
          <input id="onboarding-date" name="day1" type="date" value="${esc(dateVal)}" required aria-describedby="onboarding-date-help">
          <button type="button" class="btn btn-ghost" data-action="set-today-onboarding">${esc(t('onboarding.useToday'))}</button>
        </div>
        <p class="help" id="onboarding-date-help">${esc(t('onboarding.dateHelp'))}</p>
        ${ui.onboardingError ? `<p class="form-error" role="alert">${icon('alert', 16)}<span>${esc(t('onboarding.required'))}</span></p>` : ''}
        <button type="submit" class="btn btn-primary btn-lg btn-block"><span>${esc(t('onboarding.start'))}</span>${icon('arrow', 18, 'icon-arrow')}</button>
      </form>
      <ul class="onboarding-points">
        <li>${icon('check', 15)}<span>${esc(t('onboarding.point1'))}</span></li>
        <li>${icon('check', 15)}<span>${esc(t('onboarding.point2'))}</span></li>
        <li>${icon('bellOff', 15)}<span>${esc(t('onboarding.point3'))}</span></li>
      </ul>
    </main>
    <p class="onboarding-foot">${icon('lock', 14)}<span>${esc(t('sidebar.private'))}</span></p>
  </div>`;
}

function renderErrorScreen() {
  return `<div class="error-screen">
    <div class="error-card card">
      ${brandMark('purple', 52)}
      <h1>${esc(t('errors.planTitle'))}</h1>
      <p>${esc(t('errors.planBody'))}</p>
      <button type="button" class="btn btn-primary btn-lg" data-action="retry-load">${icon('reset', 18)}<span>${esc(t('errors.retry'))}</span></button>
    </div>
  </div>`;
}

function renderDialog() {
  if (!ui.dialog) return '';
  let title = '';
  let body = '';
  let confirmAction = '';
  let confirmLabel = '';
  let confirmClass = 'btn-danger';
  if (ui.dialog.type === 'reset') {
    title = t('dialog.resetTitle');
    body = t('dialog.resetBody');
    confirmAction = 'reset-confirm';
    confirmLabel = t('dialog.resetConfirm');
    confirmClass = 'btn-danger';
  } else if (ui.dialog.type === 'restore') {
    const summary = ui.importSummary || { entryCount: 0, day1Date: null };
    const day1Text = summary.day1Date ? formatNumericDateKey(summary.day1Date) : t('settings.dayUnset');
    const summaryText = t('settings.importSummary', { n: summary.entryCount, day1: day1Text });
    title = t('dialog.restoreTitle');
    body = t('dialog.restoreBody', { summary: summaryText });
    confirmAction = 'restore-confirm';
    confirmLabel = t('dialog.restoreConfirm');
    confirmClass = 'btn-primary';
  }
  return `<div class="dialog-layer" data-action="dialog-backdrop">
    <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-body">
      <div class="dialog-icon ${confirmClass === 'btn-danger' ? 'dialog-icon--danger' : 'dialog-icon--purple'}">${icon(confirmClass === 'btn-danger' ? 'alert' : 'upload', 22)}</div>
      <h2 id="dialog-title">${esc(title)}</h2>
      <p id="dialog-body">${esc(body)}</p>
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-action="dialog-cancel" data-autofocus>${esc(t('dialog.cancel'))}</button>
        <button type="button" class="btn ${confirmClass}" data-action="${confirmAction}">${esc(confirmLabel)}</button>
      </div>
    </div>
  </div>`;
}

function renderToast(toast) {
  if (!toast) return '';
  return `<div class="toast" role="status" aria-live="polite">${icon('check', 16)}<span>${esc(translate(lang, toast.key, toast.vars))}</span></div>`;
}

// ---------------------------------------------------------------------------
// Render pipeline
// ---------------------------------------------------------------------------

function applyLanguage() {
  // The interface is English-only and always left-to-right. Dates and marking
  // times are still evaluated in the plan timezone (Asia/Jerusalem).
  tz = plan ? getPlanTimezone(plan) : DEFAULT_TIMEZONE;
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
  document.title = plan
    ? (view === 'settings' && effectiveDay1() ? `${t('settings.title')} · ${t('app.name')}` : `${t('app.name')} — ${t('brand.tagline')}`)
    : t('app.name');
}

function afterRender({ scrollY, scroll, toast }) {
  if (scroll === 'top') window.scrollTo(0, 0);
  else if (scroll === 'preserve' && scrollY > 0) requestAnimationFrame(() => window.scrollTo(0, scrollY));

  if (ui.dialog) {
    requestAnimationFrame(() => {
      const target = document.querySelector('.dialog [data-autofocus]');
      if (target) target.focus({ preventScroll: true });
    });
  }

  if (ui.focusItem) {
    const wanted = ui.focusItem;
    ui.focusItem = null;
    requestAnimationFrame(() => {
      const buttons = document.querySelectorAll('.status-btn.is-active');
      for (const btn of buttons) {
        if (btn.dataset.date === wanted.date && btn.dataset.item === wanted.item && btn.dataset.status === wanted.status) {
          btn.focus({ preventScroll: true });
          break;
        }
      }
    });
  }

  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (toast) {
    toastTimer = setTimeout(() => {
      const el = document.querySelector('.toast');
      if (el) {
        el.classList.add('is-leaving');
        setTimeout(() => el.remove(), 260);
      }
    }, 3400);
  }
}

function render({ scroll = 'preserve' } = {}) {
  if (!appEl) return;
  const scrollY = window.scrollY;
  applyLanguage();

  const toast = ui.toast;
  ui.toast = null;

  let html;
  const day1 = plan ? effectiveDay1() : null;
  if (!plan) {
    html = renderErrorScreen();
  } else if (!day1) {
    html = renderOnboarding();
  } else {
    html = `<div class="app-shell" data-view="${view}">
      ${renderSidebar()}
      ${renderMobileTopbar()}
      <main class="main" id="main-content">${view === 'settings' ? renderSettings() : renderDashboard()}</main>
      ${renderBottomNav()}
    </div>`;
  }
  appEl.innerHTML = html + (plan && day1 ? renderDialog() : '') + renderToast(toast);
  afterRender({ scrollY, scroll, toast });
}

function renderAfterAction(options = {}) {
  render(options);
}

// ---------------------------------------------------------------------------
// Event handling
// ---------------------------------------------------------------------------

function captureOnboardingDraft() {
  const input = document.getElementById('onboarding-date');
  if (input) ui.onboardingDraft = input.value || '';
}

function captureSettingsDraft() {
  const dayInput = document.getElementById('day1-input');
  if (!dayInput) return;
  const startInput = document.getElementById('ex-start');
  const endInput = document.getElementById('ex-end');
  ui.settingsDraft = {
    day1Date: dayInput.value || '',
    exStart: startInput ? startInput.value : '',
    exEnd: endInput ? endInput.value : '',
  };
}

function closeDialog() {
  ui.dialog = null;
  ui.pendingImport = null;
  ui.importSummary = null;
  render({ scroll: 'preserve' });
}

function handleStatusClick(el) {
  const dateKey = el.dataset.date;
  const itemId = el.dataset.item;
  const status = el.dataset.status;
  if (!dateKey || !itemId || !STATUSES.includes(status)) return;
  const entry = setEntryStatus(state, dateKey, itemId, status);
  const ok = persist();
  if (!ok) {
    setToast('toast.storageFailed');
  } else if (status === 'pending') {
    setToast('toast.statusUpdated', { status: t('status.pending'), when: t('status.unmarked') });
  } else {
    setToast('toast.statusUpdated', { status: t(`status.${status}`), when: formatWhen(entry && entry.markedAt) });
  }
  ui.focusItem = { date: dateKey, item: itemId, status };
  render({ scroll: 'preserve' });
}

function handleNav(target) {
  ui.settingsDraft = null;
  ui.formError = null;
  ui.notice = null;
  if (target === 'settings') {
    view = 'settings';
    activeNav = 'settings';
    render({ scroll: 'top' });
    return;
  }
  // "Today" / "My tasks" lands on the Next-up card, which is the first block of
  // the Today flow on phones and sits beside the task list on desktop.
  const anchor = target === 'overview' ? 'overview' : target === 'tasks' ? 'today' : 'guidance';
  const wasSettings = view === 'settings';
  view = 'dashboard';
  activeNav = target;
  render({ scroll: wasSettings ? 'top' : 'preserve' });
  requestAnimationFrame(() => {
    const section = document.getElementById(anchor) || document.getElementById('tasks');
    if (section) section.scrollIntoView({ block: 'start' });
  });
}

function handleFilter(filter) {
  if (!FILTERS.includes(filter)) return;
  state.settings.filter = filter;
  const ok = persist();
  if (!ok) setToast('toast.storageFailed');
  activeNav = 'tasks';
  render({ scroll: 'preserve' });
}

function handleExport() {
  const payload = makeExport(state);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `healingpwa-backup-${getDateKey(new Date(), tz)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  ui.notice = t('settings.exported');
  ui.formError = null;
  render({ scroll: 'preserve' });
}

function handleImportFile(file) {
  if (!file) return;
  file.text().then((text) => {
    try {
      const parsed = parseImport(text);
      ui.pendingImport = parsed.state;
      ui.importSummary = { entryCount: parsed.entryCount, day1Date: parsed.day1Date };
      ui.dialog = { type: 'restore' };
      ui.formError = null;
      ui.notice = null;
      render({ scroll: 'preserve' });
    } catch (err) {
      ui.pendingImport = null;
      ui.importSummary = null;
      ui.notice = null;
      ui.formError = { backup: t(err && err.code === 'empty' ? 'settings.importEmpty' : 'settings.importInvalid') };
      render({ scroll: 'preserve' });
    }
  }).catch(() => {
    ui.formError = { backup: t('settings.importEmpty') };
    render({ scroll: 'preserve' });
  });
}

function runOnboardingSubmit() {
  captureOnboardingDraft();
  const dateVal = ui.onboardingDraft;
  if (!isValidDateKey(dateVal)) {
    ui.onboardingError = true;
    render({ scroll: 'preserve' });
    return;
  }
  state.settings.day1Date = dateVal;
  ui.onboardingError = false;
  ui.onboardingDraft = '';
  const ok = persist();
  view = 'dashboard';
  activeNav = 'overview';
  if (!ok) setToast('toast.storageFailed');
  else if (loadNotice === 'migrated') setToast('toast.stateMigrated');
  else if (loadNotice === 'recovered') setToast('toast.stateRecovered');
  else if (loadNotice === 'unavailable') setToast('toast.storageUnavailable');
  loadNotice = null;
  render({ scroll: 'top' });
}

function runSettingsSubmit() {
  captureSettingsDraft();
  const draft = ui.settingsDraft || { day1Date: '', exStart: '', exEnd: '' };
  const errors = { day: false, window: false };
  if (!isValidDateKey(draft.day1Date)) errors.day = true;

  const editable = ruleEditableWindow();
  const start = sanitizeTime(draft.exStart);
  const end = sanitizeTime(draft.exEnd);
  if (editable) {
    if (!start || !end || timeToMinutes(start) >= timeToMinutes(end)) errors.window = true;
  }
  if (errors.day || errors.window) {
    ui.formError = errors;
    ui.notice = null;
    render({ scroll: 'preserve' });
    return;
  }

  state.settings.day1Date = draft.day1Date;
  if (editable) {
    const planWin = planWindowValues();
    state.settings.exerciseWindow = (start === planWin.start && end === planWin.end) ? null : { start, end };
  }
  const ok = persist();
  ui.settingsDraft = null;
  ui.formError = null;
  ui.notice = ok ? t('settings.saved') : t('toast.storageFailed');
  render({ scroll: 'preserve' });
}

appEl.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el || !appEl.contains(el)) return;
  const action = el.dataset.action;

  // Only a click on the backdrop itself closes a dialog; clicks inside its
  // panel (on headings, text, etc.) must do nothing.
  if (action === 'dialog-backdrop' && event.target !== el) return;

  switch (action) {
    case 'nav':
      handleNav(el.dataset.nav);
      break;
    case 'filter':
      handleFilter(el.dataset.filter);
      break;
    case 'set-status':
      handleStatusClick(el);
      break;
    case 'retry-load':
      loadPlanAndStart();
      break;
    case 'set-today-onboarding': {
      const input = document.getElementById('onboarding-date');
      const todayKey = getDateKey(new Date(), tz);
      ui.onboardingDraft = todayKey;
      ui.onboardingError = false;
      if (input) {
        input.value = todayKey;
        input.focus();
      } else {
        render({ scroll: 'preserve' });
      }
      break;
    }
    case 'set-today-settings': {
      const input = document.getElementById('day1-input');
      if (!input) break;
      const todayKey = getDateKey(new Date(), tz);
      input.value = todayKey;
      captureSettingsDraft();
      const preview = document.getElementById('day1-preview');
      if (preview) preview.textContent = t('settings.dayPreview', { n: 1 });
      break;
    }
    case 'use-plan-window': {
      state.settings.exerciseWindow = null;
      const ok = persist();
      const planWin = planWindowValues();
      ui.settingsDraft = {
        day1Date: (document.getElementById('day1-input') || {}).value || effectiveDay1() || '',
        exStart: planWin.start,
        exEnd: planWin.end,
      };
      ui.formError = null;
      ui.notice = ok ? t('settings.saved') : t('toast.storageFailed');
      render({ scroll: 'preserve' });
      break;
    }
    case 'export':
      handleExport();
      break;
    case 'install-app':
      handleInstallClick();
      break;
    case 'dismiss-install':
      dismissInstallBanner();
      break;
    case 'reset-request':
      ui.settingsDraft = null;
      ui.formError = null;
      ui.notice = null;
      ui.dialog = { type: 'reset' };
      render({ scroll: 'preserve' });
      break;
    case 'reset-confirm': {
      state = resetAllState();
      ui.dialog = null;
      ui.pendingImport = null;
      ui.importSummary = null;
      ui.settingsDraft = null;
      ui.formError = null;
      ui.notice = null;
      loadNotice = null;
      view = 'dashboard';
      activeNav = 'overview';
      render({ scroll: 'top' });
      break;
    }
    case 'restore-confirm': {
      if (!ui.pendingImport) {
        closeDialog();
        break;
      }
      state = ui.pendingImport;
      const ok = persist();
      ui.dialog = null;
      ui.pendingImport = null;
      ui.importSummary = null;
      ui.settingsDraft = null;
      ui.formError = null;
      ui.notice = null;
      loadNotice = null;
      view = 'dashboard';
      activeNav = 'overview';
      if (!ok) setToast('toast.storageFailed');
      else setToast('toast.restored');
      render({ scroll: 'top' });
      break;
    }
    case 'dialog-cancel':
    case 'dialog-backdrop':
      closeDialog();
      break;
    case 'toggle-review':
      // Checkbox state is handled on the change event to avoid double toggles.
      break;
    default:
      break;
  }
});

appEl.addEventListener('change', (event) => {
  const target = event.target;
  if (!target) return;

  if (target.matches('input[type="checkbox"][data-action="toggle-review"]')) {
    const id = target.dataset.id;
    if (!id) return;
    setReviewChecked(state, id, target.checked);
    const ok = persist();
    if (!ok) setToast('toast.storageFailed');
    else setToast('toast.reviewUpdated');
    render({ scroll: 'preserve' });
    return;
  }

  if (target.id === 'import-file') {
    const file = target.files && target.files[0];
    if (file) handleImportFile(file);
  }
});

appEl.addEventListener('input', (event) => {
  const target = event.target;
  if (!target) return;
  if (target.id === 'onboarding-date') {
    ui.onboardingDraft = target.value || '';
    if (ui.onboardingError) {
      ui.onboardingError = false;
      const err = appEl.querySelector('.onboarding-card .form-error');
      if (err) err.remove();
    }
  } else if (target.id === 'day1-input') {
    captureSettingsDraft();
    const preview = document.getElementById('day1-preview');
    if (preview) {
      preview.textContent = isValidDateKey(target.value)
        ? t('settings.dayPreview', { n: computeDayNumber(target.value, getDateKey(new Date(), tz)) })
        : t('settings.dayPreviewInvalid');
    }
  } else if (target.id === 'ex-start' || target.id === 'ex-end') {
    captureSettingsDraft();
  }
});

appEl.addEventListener('submit', (event) => {
  if (event.target.id === 'onboarding-form') {
    event.preventDefault();
    runOnboardingSubmit();
  } else if (event.target.id === 'settings-form') {
    event.preventDefault();
    runSettingsSubmit();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && ui.dialog) {
    event.preventDefault();
    closeDialog();
  }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function loadPlanAndStart() {
  try {
    const response = await fetch(PLAN_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Plan request failed: ${response.status}`);
    const data = await response.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Plan is not an object');
    plan = data;
    tz = getPlanTimezone(plan);
  } catch (_) {
    plan = null;
    render({ scroll: 'top' });
    return;
  }

  // Surface migration/recovery notices immediately when the dashboard opens
  // directly (for example, a migrated state that already has a Day 1 date).
  if (effectiveDay1()) {
    if (loadNotice === 'migrated') setToast('toast.stateMigrated');
    else if (loadNotice === 'recovered') setToast('toast.stateRecovered');
    else if (loadNotice === 'unavailable') setToast('toast.storageUnavailable');
    loadNotice = null;
  }

  render({ scroll: 'top' });
}

function boot() {
  const loaded = loadState();
  state = loaded.state;
  loadNotice = loaded.notice;
  tz = DEFAULT_TIMEZONE;
  loadPlanAndStart();
}

// A quiet check for the calendar day rolling over while the app stays open.
setInterval(() => {
  if (!plan || ui.dialog) return;
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
  const key = getDateKey(new Date(), tz);
  if (key !== lastRenderedDateKey && effectiveDay1()) render({ scroll: 'preserve' });
}, 30000);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

boot();
