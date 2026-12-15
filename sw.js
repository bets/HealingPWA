/* HealingIM (HealingPWA repo) service worker.
 *
 * - App shell (HTML, CSS, JS, icons, manifest): cache-first, so the app opens
 *   instantly and works offline after the first successful visit.
 * - Clinical plan JSON: network-first with a cached fallback. When online, the
 *   owner's latest JSON always wins; when offline, the last good copy is used.
 * - No push notifications, no background sync, no analytics.
 *
 * Release values are not edited by hand:
 * `tools/prepare_site.py` builds `_site/` and rewrites CACHE_VERSION to
 * `healing-shell-<hash>` (derived from the shell files + plan filename) and
 * PLAN_FILENAME from the repo-root `plan.filename`. The values below are the
 * development defaults used only when the repository root is served directly.
 */

const CACHE_VERSION = 'healing-shell-dev';
const SHELL_CACHE = CACHE_VERSION;
const PLAN_FILENAME = 'patient_recovery_core_v1_1.json';
const PLAN_URL = new URL('./' + PLAN_FILENAME, self.location.href).href;

const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './' + PLAN_FILENAME,
  './js/app.js',
  './js/i18n.js',
  './js/plan.js',
  './js/store.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

const SHELL_URLS = SHELL_ASSETS.map((path) => new URL(path, self.location.href).href);
const APP_SHELL_URL = new URL('./index.html', self.location.href).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Bypass stale HTTP cache while installing a new shell version.
    const requests = SHELL_ASSETS.map((path) => new Request(new URL(path, self.location.href).href, { cache: 'reload' }));
    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('healing-shell-') && key !== SHELL_CACHE)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

function isPlanRequest(url) {
  return url.origin === self.location.origin && url.href.split('?')[0] === PLAN_URL;
}

async function networkFirstPlan() {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(new Request(PLAN_URL, { cache: 'no-store' }));
    if (response && response.ok) {
      await cache.put(PLAN_URL, response.clone());
    }
    return response;
  } catch (_) {
    const cached = (await cache.match(PLAN_URL)) || (await caches.match(PLAN_URL));
    if (cached) return cached;
    return new Response(
      JSON.stringify({ error: 'plan_unavailable_offline' }),
      { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok && new URL(request.url).origin === self.location.origin) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (_) {
    // Offline and not cached: fall back to the app shell for navigation requests.
    if (request.mode === 'navigate') {
      const shell = (await cache.match(APP_SHELL_URL)) || (await cache.match(new URL('./', self.location.href).href));
      if (shell) return shell;
    }
    return new Response('Offline and not cached.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (isPlanRequest(url)) {
    event.respondWith(networkFirstPlan());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});
