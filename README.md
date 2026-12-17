# HealingIM

A private, offline-capable recovery companion for one person. Every time it is opened it answers two questions:

> The app is displayed as **HealingIM**, with a white **Star of David (hexagram)** on the violet tile. The repository/project folder is still named `HealingPWA`; internal identifiers (`healingPWA.state.v2`, `healingPWA.installDismissed`, `healing-shell-*` caches and the backup `app` marker) keep their original names so existing state and backups remain valid.

- **Where am I in my recovery?** — the current day number, today's date, and progress at a glance.
- **What is next?** — the next pending item by clock time, followed by today's medication doses and exercise.

It is a static site with **no npm packages, no bundler, no CDN and no external fonts**; a small standard-library Python script (`tools/prepare_site.py`) assembles the deployable `_site/` folder. It is designed **mobile-first** for an Android phone in one hand (single column, thumb-reachable primary actions, ≥44 px tap targets, no hover-only behaviour) and usable on desktop. The interface is **English-only and left-to-right**; where the plan JSON carries a Hebrew medication name (for example `רוקסט פלוס`), it is shown as a small secondary hint next to the English primary label. The app reads its clinical plan at runtime from the file named in [`plan.filename`](./plan.filename) (currently [`patient_recovery_core_v1_1.json`](./patient_recovery_core_v1_1.json)) and never writes to that file.

> HealingIM is a personal tracking aid, not a medical device and not a substitute for instructions from the treating team. It never invents a dose, a time, a stop date or a substitution.

---

## Run locally

Requirements: Python 3 (standard library only) and a modern browser. The app itself has no npm/bundler build; one small stdlib script assembles the site the same way the deploy workflow does:

```powershell
cd C:\Users\B. Marcus\source\repos\HealingPWA
C:\Users\B. Marcus\AppData\Local\Programs\Python\Python312\python.exe tools\prepare_site.py
C:\Users\B. Marcus\AppData\Local\Programs\Python\Python312\python.exe -m http.server 8765 --directory _site
```

Open <http://localhost:8765/>. `tools/prepare_site.py` assembles `_site/` (copies the shell, copies **every** `*.json` from the repo root, applies `plan.filename`, and stamps the content-derived service-worker cache version). Local development therefore serves the exact same generated site — and resolves the same plan file — as GitHub Pages. Serving the repository root directly still works with the checked-in development defaults (`healing-shell-dev`, the default plan references), but a `plan.filename` switch only takes effect in the prepared `_site/`.

Do not open `index.html` with `file://`, because ES modules and the service worker need HTTP. A service worker only registers on `localhost` or HTTPS, so offline behaviour is testable locally and on GitHub Pages.

---

## Deploy to GitHub Pages

The workflow in [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) deploys automatically:

1. Push the repository to GitHub with the default branch named `main` (or run the workflow manually from the Actions tab).
2. In **Settings → Pages → Build and deployment**, choose **Source: GitHub Actions** if it is not already selected.
3. The workflow checks out the repo, configures Pages, runs `python3 tools/prepare_site.py` to assemble `_site/` (app shell + every root `*.json` + derived cache version + applied `plan.filename`), uploads it with `upload-pages-artifact`, and publishes it with `deploy-pages`.
4. The site appears at `https://<user>.github.io/<repo>/`.

What `tools/prepare_site.py` does (stdlib only; the repo sources are never modified — all rewriting happens in `_site/`):

- Copies `index.html`, `styles.css`, `manifest.webmanifest`, `sw.js`, `.nojekyll`, `js/` and `icons/` into `_site/`.
- Copies **every** `*.json` from the repository root into `_site/`, so the active plan and any other/future JSON are never missing from the deployed site.
- Reads `plan.filename` (repo root) and rewrites the `PLAN_FILENAME` constant in the built `_site/sw.js` and `_site/js/app.js`.
- Derives the service-worker shell cache version from the shell files’ contents plus the plan filename and rewrites `CACHE_VERSION` in the built `_site/sw.js` to `healing-shell-<12 hex chars>`.

The command can also target another folder for a local check: `python tools/prepare_site.py --out build/check`. It exits non-zero with a clear message if `plan.filename` is missing, is not a plain `*.json` filename, or names a file that is not at the repository root.

Everything is referenced relatively (`./styles.css`, `./js/app.js`, `./icons/...`, `start_url: "./index.html"`, `scope: "./"`), so the app works from a repository sub-path. The empty `.nojekyll` file is included in the deployed folder so GitHub Pages does not run Jekyll over the site.

The workflow deploys the runtime files only; `README.md`, `artifacts/`, `docs/`, `tools/` and `plan.filename` are not part of `_site/` (the plan filename is baked into the built `sw.js` and `js/app.js`). `_site/` is generated output and does not need to be committed.

---

## First run: setting Day 1

`activation.discharge_date` in the current plan is `null`, so on first use the app shows an onboarding prompt instead of an empty dashboard.

- Choose the date of **Day 1** (usually the discharge date) and select **Save and start**.
- **Today is Day 1** fills in the current calendar date in `Asia/Jerusalem`.
- Day numbers are always `calendar-day difference from Day 1 + 1`, computed from calendar dates in **Asia/Jerusalem**, independent of the device timezone. Day 1 itself is Day 1; the following calendar day is Day 2.
- Change Day 1 at any time in **Settings → Your Day 1**. If `activation.discharge_date` is later filled in the JSON and no local date has been saved yet, that date is used automatically; once a local date exists, it takes precedence.

Changing Day 1 changes day numbers from then on. It **does not rewrite history**: every saved status stays attached to its calendar date.

---

## Install on your phone (Add to Home Screen)

HealingIM is an installable PWA. When the app is served over HTTPS (GitHub Pages) or `localhost` and the browser offers an install prompt:

- The app captures and defers the browser’s `beforeinstallprompt` event and shows a dismissible **Install HealingIM** card on the Today screen with an **Install app** button and **Not now**.
- Tapping **Install app** calls the browser’s `prompt()` and handles the answer: **accepted** replaces the card with “Installation started” guidance (and in Settings), **dismissed** shows “No problem. You can install HealingIM later from Settings.” and hides the Today card.
- When the browser never fires the event (for example Safari, or a browser that only installs from its own menu), the card and Settings show manual **Add to Home Screen** steps instead of an install button.

Settings always keeps an **Install app** entry, so installing is reachable even after dismissing the Today card. Dismissal is remembered in `localStorage` under `healingPWA.installDismissed` (separate from your recovery state, so backup/restore/reset never touch it). When the app is already running installed (`display-mode: standalone`) or after the browser fires `appinstalled`, Settings shows “HealingIM is installed” and the Today card stays hidden.

The manifest (`manifest.webmanifest`) declares `id`, `name` and `short_name` (both **HealingIM**), a relative `start_url`/`scope`, `display: standalone`, theme/background colours, 192 px and 512 px icons, a 512 px maskable icon and a 180 px apple-touch icon. Every icon is the same violet gradient rounded tile with a white **Star of David (hexagram)** with a soft shadow; the maskable version keeps the mark inside the safe zone (36% width) so Android’s mask never clips it. The inline logo (boot screen, sidebar, phone top bar, onboarding, header chip and error screen) uses the same geometry. `index.html` uses `viewport-fit=cover`, and the phone layout pads for `env(safe-area-inset-*)`.

---

## Updating the plan JSON without losing state

The owner can keep editing `patient_recovery_core_v1_1.json` over time — add medications, add detailed exercises, refine wording or add stop dates. Commit and push the updated file; no app code changes are needed.

### Switching the plan file (`plan.filename`)

The active plan filename lives in **one place**: [`plan.filename`](./plan.filename) at the repository root, containing just the filename, for example:

```text
patient_recovery_core_v1_1.json
```

To move to a future plan (for example `patient_recovery_core_v1_2.json`):

1. Put the new JSON file at the repository root (leave the old one in place or remove it — every root `*.json` is copied into `_site/`, but the app only fetches the one named in `plan.filename`).
2. Change the single line in `plan.filename` to `patient_recovery_core_v1_2.json`.
3. Commit and push. The deploy build reads `plan.filename` and rewrites the `PLAN_FILENAME` constant in the built `_site/sw.js` and `_site/js/app.js`; for local development run `python tools/prepare_site.py` again and serve `_site/`.

No source file needs editing: the repository’s own `sw.js` and `js/app.js` keep their development default (`patient_recovery_core_v1_1.json`) and are never rewritten by the build. Because the derived cache version also includes the plan filename, switching plans also produces a fresh shell cache. The service worker keeps treating the active plan as **network-first with a cached fallback**.

The JSON file itself is only ever read: the app never writes to it, and switching plans never touches `localStorage` state (`healingPWA.state.v2`), so existing marks and timestamps survive the switch. Entries for items that exist in both plans stay attached to their ids; items only in the old plan keep their history without being shown; new items start as pending.

Why progress survives:

- All local state lives in `localStorage` under **`healingPWA.state.v2`**, separate from the plan file and from the service-worker caches.
- Statuses are keyed by **calendar date + stable item id**, for example:
  `entries["2026-12-15"]["med:rokacet:08:00"] = { status: "completed", markedAt: "2026-12-15T09:52:10.123Z" }`
  They are **never keyed by day number** and never tied to the list order in the plan.
- Loading state is **additive**. Unknown extra fields and entries for items that no longer exist are kept untouched. New plan items simply have no entry yet and appear as pending; removed items keep their saved history even though they are no longer displayed. Statuses are never pruned when the JSON changes.
- Changing Day 1 does not move or merge any key.
- The state schema is versioned (`schemaVersion: 2`). A legacy `healingPWA.state.v1` / `healingPWA.state` payload with a flat `statuses` map (`"YYYY-MM-DD|item-id"`) is migrated on load, merged into `entries`, and the legacy key is left in place as a safety copy. Unreadable v2 payloads are copied to `healingPWA.state.corrupt.<timestamp>` before a fresh state is started.

Practical tips for the owner:

- Keep item ids stable. A medication dose id is `med:<medication id>:<HH:MM>`; a detailed exercise id is `exercise:<exercise id>`; the fallback daily movement item is `exercise:daily`. If you change an id or a medication's time, that becomes a new item with no history (the old entry is still retained).
- **How medications are derived** — `times` + `start_day` + `end_day` / `duration_days` (and `phases` when concrete times exist). `pharmacy_reference` is never used to stop a medication automatically. A missing end date is shown as **“Stop date unknown”**, never as “ongoing”.
- **As-needed entries** — `optional_doses` (for example Rokacet Plus at display time `24:00`) and `mode: "as_needed"` medicines (Laxadine) are listed in a separate **As needed** section. They are not tasks, are not counted in progress and are never counted as missed.
- **Needs confirmation** — replacement-only medicines (Percocet with `mode: "replacement_only_after_clinician_consultation"`, showing that it replaces Rokacet only after consulting the clinician), phased medicines whose current phase has no concrete times or has a `status` note, and any medicine with no times are shown in a separate **Needs confirmation** area. They are not scheduled automatically and are not counted in progress.
- **Exercises** — while `exercise.exercise_details` is empty, the daily `frequency_minutes` goal is shown as one checkable **Daily movement** item inside the day window. Once `exercise_details` has entries for the current weekday, each entry (`id`, `name`, `instructions`, `minutes`, `days_of_week`, `times`) becomes its own checkable item. If entries exist but none apply to today, the daily goal is shown instead. The window comes from `exercise.daytime_window` and is editable in Settings when `app_rules.exercise_window_editable` is `true`.
- **No automatic clinical actions** — no automatic extra doses, no catch-up doses, no automatic substitution, no automatic missed marks. An unmarked item simply stays pending until the patient marks it.

### Service-worker caching and updates

`sw.js` uses two strategies:

- **App shell** (`index.html`, CSS, ES modules, icons, manifest): **cache-first**, so the app opens offline. The cache name is **derived automatically** by `tools/prepare_site.py`: `healing-shell-<12 hex chars>` = SHA-256 over the shell files’ paths and bytes (`index.html`, `styles.css`, `manifest.webmanifest`, `.nojekyll`, `js/*`, `icons/*`) plus the `plan.filename` value. Nobody bumps a version by hand. Any change to a shell file or to `plan.filename` changes the hash, so the built `sw.js` bytes change and the next deploy installs a fresh cache; on activation (`skipWaiting()` + `clients.claim()`) old `healing-shell-*` caches are deleted.
- **Plan JSON**: **network-first with cached fallback**. While online, the latest JSON always wins and refreshes the cached copy in the background. Offline, the last successfully cached JSON is used.

The **development placeholder** `healing-shell-dev` in the repository’s `sw.js` (and the default `PLAN_FILENAME` literal in the repo `sw.js` / `js/app.js`) is only used if the repository root is served directly; the deployed site and the documented local run always come from `_site/`, built by `tools/prepare_site.py`.

**How updates reach an installed phone**

1. Edit the plan JSON (same filename) — no shell change is needed: the next time the phone opens the app while online, the service worker’s network-first fetch returns the latest JSON and refreshes the cached copy.
2. Edit a shell file (`index.html`, `styles.css`, `js/*`, `icons/*`, `manifest.webmanifest`) or switch `plan.filename` — this changes `sw.js` bytes and the cache name. Commit and push `main`; the workflow rebuilds `_site/` and redeploys. The next time the installed app is opened online (or reloaded), the browser sees the new `sw.js`, installs it, activates it immediately (`skipWaiting()` + `clients.claim()`), deletes the previous cache, and serves the new shell on the following load.

No reinstall is needed and no localStorage key is touched by the service worker or the build; statuses, timestamps, Day 1, the exercise window and review ticks stay in `healingPWA.state.v2`.

---

## Backup, restore and reset

Open **Settings → Backup & restore**.

- **Export backup** downloads `healingpwa-backup-YYYY-MM-DD.json`, containing app name, export version, export time and the full state (settings, date-keyed entries, review ticks, and any preserved extra fields).
- **Restore from backup** lets you choose such a JSON file. The app validates and migrates it, shows how many status entries it contains and the Day 1 date in it, then asks for confirmation before **replacing** the current state on this device. Invalid files are rejected with an inline message and leave the current state untouched.
- **Reset all data** is in the red **Reset** card. It requires a second explicit confirmation in a dialog, and deletes Day 1, all statuses, review ticks and settings (including legacy state keys) before returning to onboarding. Export a backup first if needed.

---

## What is on each screen

**Phone layout (≤980 px).** The desktop sidebar is hidden. A compact sticky top bar shows the app name and a **Day N** pill. A fixed, thumb-reachable bottom navigation has four items: **Today** (scrolls to the Next up card), **Overview** (scrolls to the Done / Pending / Skipped / Missed stats), **Guidance** (scrolls to Guidance & info) and **Settings**. On phones the reading order is: greeting header → install card (when shown) → **Next up** → **Today’s plan** → stats, donut and last-7-days → Guidance & info. The desktop layout (sidebar + two-column grid) is unchanged.

- **Onboarding** — Day 1 prompt with the plan-loading, privacy and no-reminders notes.
- **Overview / dashboard**
  - Greeting header with the full date and **Day N**.
  - Install card (dismissible) with the native **Install app** button or manual **Add to Home Screen** steps.
  - **Next up** card: the next pending item by time (or the earliest still-pending item with a “time passed” note if everything pending is in the past), with a quick **Mark as done** button.
  - **Today’s plan** with **All / Medication / Exercise** filters. Switching filters never changes state.
  - Every scheduled item is a card with three clear rows. **Row 1** is the title row: icon + English name + Hebrew name hint on the left, and the **current-status pill** (Pending / Done / Skip / Missed, in its status colour) pinned **hard against the card’s right edge** — the single place on the card where the current status is shown. **Row 2** holds only the compact meta chips: time, dose and purpose (for an exercise: time, minutes and window). **Row 3** is a slim line under the meta chips that carries the stop information: the amber **“⚠ Stop date unknown”** badge or the green “Until day N” badge; the exercise card has no row 3. Below that comes the timestamp note — **“Not marked yet”** only while the item has no recorded marking timestamp, or **`Marked: dd/mm/yyyy · HH:mm`** in `Asia/Jerusalem` once marked — and the four status buttons — Pending, Done, Skip, Missed. On phones the four buttons sit on **one row of four equal buttons**, never wrapping to a second line: the icon stacks above its label and the type is slightly tighter so the full, untruncated word fits at 360 px, while every button stays at least 44 px tall and the active one is highlighted. Marking stores the status and the exact UTC instant; choosing another status replaces the first one and refreshes the timestamp. Choosing Pending clears the mark. All four statuses are manual; nothing is marked automatically.
  - Stat cards: **Done**, **Pending**, **Skipped**, **Missed** for today (derived from the plan, not hardcoded).
  - **Today’s completion** donut chart and legend, and **Last 7 days** progress bars ending today.
  - **Guidance & info**: the plan’s `instructions` exactly as written with their source; `review_items` as a tickable “Needs confirmation” checklist (each tick stores a timestamp; this is a personal reminder, not a medical confirmation); the clinic contact card with real `tel:`, `mailto:` and website links; and a no-reminders note.
- **As needed** and **Needs confirmation** sections sit below today’s scheduled list (Medication and All filters) and are not checkable tasks.
- **Settings** — Day 1 date with live “today is Day N” preview, editable exercise window (validated so start is before end; can be reset to the plan default), backup/restore, the always-available **Install app** entry (native prompt, manual steps, “Installation started” or “HealingIM is installed” state), privacy/reminders summary, and guarded reset.

There are **no notifications or reminders** anywhere: `enable_medication_reminders` and `reminders_enabled` are false in the plan, and the app never uses the Notification API, push, or background sync.

---

## Project layout

```text
HealingPWA/                          # repository folder; the app displays as "HealingIM"
├─ index.html
├─ styles.css
├─ manifest.webmanifest
├─ sw.js
├─ .nojekyll
├─ plan.filename                     # the one active plan filename (applied by the build)
├─ patient_recovery_core_v1_1.json   # clinical plan (read-only for the app)
├─ js/
│  ├─ app.js                         # rendering, events, state wiring
│  ├─ plan.js                        # date/schedule derivation, pure functions
│  ├─ store.js                       # versioned localStorage, migration, backup helpers
│  └─ i18n.js                        # every user-visible interface string (English)
├─ icons/
│  ├─ icon-192.png
│  ├─ icon-512.png
│  ├─ icon-maskable-512.png
│  └─ apple-touch-icon.png
├─ tools/
│  └─ prepare_site.py                # stdlib-only build: assembles _site/, applies plan.filename, derives cache version
├─ _site/                            # generated output of prepare_site.py (not committed, not edited by hand)
├─ .github/workflows/deploy.yml
├─ artifacts/                        # verification screenshots and evidence (not deployed)
├─ docs/source-photos/               # original discharge-sheet photos, untouched (not deployed)
└─ README.md
```

---

## Verification

The verification harness runs `tools/prepare_site.py` first, serves the generated `_site/` with `python -m http.server 8765`, and drives it in a headed Chromium browser with Python Playwright: **230 checks passed**. The run covered zero console/page errors, onboarding and Day 1, marking a medication dose and an exercise item as Done with visible Asia/Jerusalem timestamps, switching All / Medication / Exercise filters, reload persistence, Settings (Day 1 and exercise window) with Day-number check, backup export/restore, guarded reset, PWA manifest/service-worker registration, offline reload from the cached shell and plan JSON, a runtime JSON injection test on the **served `_site/` plan copy only** (temporary medication + detailed exercise appearing without code changes, then the served copy restored byte-for-byte; the repository’s plan JSON is never touched), and the English-only LTR layout.

> Note: the day counts, task counts and Needs-confirmation lists quoted in this Verification section are from the 15 December 2026 run, before the 17 December 2026 plan update that set **Nexium 08:10 daily for days 1–28** and **Eliquis 08:00 & 20:00 for days 5–28** (see [`plan-update-report.json`](./artifacts/plan-update-report.json)). The plan JSON is always the runtime source of truth.

**Name and icon (“HealingIM” + Star of David).** The same run asserts that the manifest `name` and `short_name` are both `HealingIM`, the tab title is `HealingIM — Recovery companion`, the onboarding, sidebar and phone top-bar wordmarks read `HealingIM`, `index.html` has no `HealingPWA` left in title/meta, and the string `HealingPWA` never appears as visible UI text on onboarding, the dashboard, Settings or any install state (it survives only in internal identifiers, the backup `app` marker and the download filename prefix). For the logo it checks that every inline brand mark (boot screen, onboarding, sidebar, phone top bar, plan chip, error screen) is the evenodd hexagram path with no heart curves, that the four PNG icons no longer match the old heart+cross hashes, that each of `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` and `apple-touch-icon.png` has the right dimensions and draws six white star tips around a violet hexagonal centre, that the standard icons keep transparent rounded corners, that the apple-touch icon is a full-bleed 180 px square, that the maskable icon is full-bleed opaque with the star radius (106.4 px) well inside Android’s 80% safe circle (204.8 px), and that the built `_site/sw.js` carries the automatically derived `healing-shell-<12 hex>` cache name (not the `healing-shell-dev` repository placeholder) so installed clients pick up a changed shell or icon automatically.

**Build step and plan switching.** The same run also checks `tools/prepare_site.py`: it builds `_site/` deterministically (a rebuild into a separate folder gives identical `sw.js` bytes), copies every repository-root `*.json` into `_site/`, and leaves repository sources untouched (`sw.js`, `js/app.js`, `js/plan.js`, `index.html`, `styles.css`, `manifest.webmanifest`, `plan.filename` hashes unchanged before/after the build). On a scratch copy of the repository it switches `plan.filename` to another plan name and confirms the built `sw.js` and `js/app.js` get the new `PLAN_FILENAME`, both JSON files are copied, and the derived cache version changes; appending to `styles.css` changes the derived cache version; and a `plan.filename` naming a missing file makes the build exit non-zero. It also verifies the served `_site/sw.js`, `_site/js/app.js` and plan JSON match `plan.filename`, and that the deploy workflow runs `tools/prepare_site.py` and uploads `_site`.

The same run also drove the app in a **true phone context** (412×915, mobile emulation, touch enabled), confirming the single-column layout: the desktop sidebar is hidden, the sticky top bar and fixed bottom navigation are shown, all four bottom-nav items are at least 44 px tall, **Today / Overview / Guidance / Settings** scroll or switch to the right section, every visible control is at least 44 px, medications and exercises are marked by **tap** with timestamps shown, filters and Settings work by tap, reload keeps marks and the custom window, and there is **no horizontal overflow at 360, 390 or 412 px**. At **412 px, 390 px and 360 px** it also measures every `.status-actions` group and asserts the four status buttons (Pending / Done / Skip / Missed) sit on **one single row** — identical top offset (spread ≤ 1 px), a four-column grid, left-to-right with no overlap, equal widths, each at least 44 px tall, the icon stacked above a single-line label that is not clipped or truncated, and all four buttons inside the card and the viewport. For the install flow, a separate fresh context with service workers blocked verified the manual **Add to Home Screen** fallback, dismissal (hidden card, remembered in `healingPWA.installDismissed` after reload, Settings still offering manual steps), a synthetic `beforeinstallprompt` (deferred with `preventDefault`, card switching to the **Install app** button, `prompt()` called once), the **accepted** and **dismissed** outcomes with their toasts and Settings states, and `appinstalled` showing the installed state.

**Card layout (status pill top-right, compact meta, warning line).** At desktop width and at 390 px and 360 px the same run measures every task card and asserts: exactly one status pill per card, sitting in the first row (same top as the title and icon, above the meta row), with its right edge on the card’s inner right border edge (measured gap 0 px; the 1 px border to the outer edge), the status colour class matching the state (amber Pending, green Done), the title and pill untruncated, and zero horizontal overflow in the card, page and viewport. The meta row contains only the time chip, dose pill and purpose text (for exercises: time, minutes and window) — never a stop badge or the status pill. On all 7 medication cards on Day 1 the “Stop date unknown” warning badge is visible on its own line directly under the meta chips; the exercise card has no such line. “Not marked yet” appears only where local state has no `markedAt` for that item, and marked cards show only “Marked: …”. Because no scheduled Day 1 medication in the read-only plan has a known stop day, the run temporarily gives the **served `_site/` plan copy only** a concrete time for Clexane (days 1–4), reloads, and asserts the derived card shows an “Until day 4” badge in row 3 with no warning badge, the meta still only time/dose/purpose, the pill still top-right flush, and no overflow at 390 px and 360 px — then restores the served copy byte-for-byte (repository plan hash unchanged).

Screenshots (`01`–`16` desktop, `17`–`20c` phone — including the one-row status buttons at 412 px (`19-mobile-tasks-marked.png`), 390 px (`20c-mobile-390.png`) and 360 px (`20b-mobile-360.png`) — `21`–`25` install flow, and `26`–`28` card shots at 360 px and 390 px: medication with the warning badge, medication with an “Until day 4” badge and no warning, and the exercise card) and the JSON hash proof (`6873ce39…cf60` before, injected, after and final) are kept in [`artifacts/`](./artifacts/), together with `verification-report.json`.
