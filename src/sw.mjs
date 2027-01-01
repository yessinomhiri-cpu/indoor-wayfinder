/**
 * ==========================================================================
 * Module       : sw.mjs (module Service Worker)
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Author       : Oussema Harrabi
 * Created      : 2026-11-05
 * Modified     : 2027-01-02
 * Version      : 5.1.1 (the modules of the trip chosen on the phone and of the figure; offline.html for a page not kept on the device, by a redirect, with the page asked for, never a loop; the printable QR cards page and the visit of several places kept offline; the glTF loader of the guide arrow model kept offline; cache named after a hash of the files, fresh files on install; place QR modules; each page cached under its own path; stairs modules; module worker, generated APP_SHELL; routes through doors; cut-away interior modules; SUP'COM exterior modules; Campus exterior view; no forced reload; guidance UI; camera mode; guide arrow HUD; diagnostic AR WebGPU; offline shell, SUP'COM campus, Three.js r187 WebGPU)
 * Description  : Service Worker for the Indoor Wayfinder PWA. Precaches the
 *                app shell, the SUP'COM campus data and the pinned Three.js
 *                WebGPU build, serves navigations
 *                network-first (offline: the page kept, else offline.html),
 *                and serves static assets cache-first.
 * ==========================================================================
 */

const APP_VERSION = '5.1.1';
/** Hash of the app-shell files, written by `npm run precache`: any changed
 *  file names a new cache, so an update never mixes two deployments. */
const SHELL_VERSION = '5c2c6598df';
const CACHE_NAME = `indoor-wayfinder-v${APP_VERSION}-${SHELL_VERSION}`;
const SCOPE_URL = self.registration.scope;
/** Shown without network for a page that is not kept on the device. */
const OFFLINE_URL = new URL('offline.html', SCOPE_URL).href;

/** Application files required to boot the shell offline. */
const APP_SHELL = [
  SCOPE_URL,
  new URL('assets/buildings/index.json', SCOPE_URL).href,
  new URL('assets/buildings/supcom/building.json', SCOPE_URL).href,
  new URL('assets/buildings/supcom/map.json', SCOPE_URL).href,
  new URL('assets/icons/icon-180.png', SCOPE_URL).href,
  new URL('assets/icons/icon-192.png', SCOPE_URL).href,
  new URL('assets/icons/icon-512.png', SCOPE_URL).href,
  new URL('assets/icons/maskable-192.png', SCOPE_URL).href,
  new URL('assets/icons/maskable-512.png', SCOPE_URL).href,
  new URL('assets/models/arrow.gltf', SCOPE_URL).href,
  new URL('diagnostic.html', SCOPE_URL).href,
  new URL('index.html', SCOPE_URL).href,
  new URL('manifest.webmanifest', SCOPE_URL).href,
  new URL('offline.html', SCOPE_URL).href,
  new URL('phone.html', SCOPE_URL).href,
  new URL('qr-cards.html', SCOPE_URL).href,
  new URL('scripts/app/app.mjs', SCOPE_URL).href,
  new URL('scripts/app/boot-guard.mjs', SCOPE_URL).href,
  new URL('scripts/app/fresh-page.mjs', SCOPE_URL).href,
  new URL('scripts/app/navigation-service.mjs', SCOPE_URL).href,
  new URL('scripts/app/offline-page.mjs', SCOPE_URL).href,
  new URL('scripts/app/pwa.mjs', SCOPE_URL).href,
  new URL('scripts/app/startup-recovery.mjs', SCOPE_URL).href,
  new URL('scripts/core/access.mjs', SCOPE_URL).href,
  new URL('scripts/core/auto-locate.mjs', SCOPE_URL).href,
  new URL('scripts/core/building-loader.mjs', SCOPE_URL).href,
  new URL('scripts/core/building.mjs', SCOPE_URL).href,
  new URL('scripts/core/checkpoints.mjs', SCOPE_URL).href,
  new URL('scripts/core/commands.mjs', SCOPE_URL).href,
  new URL('scripts/core/evacuation.mjs', SCOPE_URL).href,
  new URL('scripts/core/geometry.mjs', SCOPE_URL).href,
  new URL('scripts/core/observable.mjs', SCOPE_URL).href,
  new URL('scripts/core/place-link.mjs', SCOPE_URL).href,
  new URL('scripts/core/qr-cards.mjs', SCOPE_URL).href,
  new URL('scripts/core/room-types.mjs', SCOPE_URL).href,
  new URL('scripts/core/route-steps.mjs', SCOPE_URL).href,
  new URL('scripts/core/router.mjs', SCOPE_URL).href,
  new URL('scripts/core/search-rank.mjs', SCOPE_URL).href,
  new URL('scripts/core/session-store.mjs', SCOPE_URL).href,
  new URL('scripts/core/stairwells.mjs', SCOPE_URL).href,
  new URL('scripts/core/strategies.mjs', SCOPE_URL).href,
  new URL('scripts/core/survey-store.mjs', SCOPE_URL).href,
  new URL('scripts/core/visit-planner.mjs', SCOPE_URL).href,
  new URL('scripts/diagnostic/diagnostic.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/ar-guidance.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/ar-guide.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/figure-view.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/nav-format.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/phone-pose.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/route-follower.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/route-path.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/stair-route.mjs', SCOPE_URL).href,
  new URL('scripts/guidance/voice.mjs', SCOPE_URL).href,
  new URL('scripts/link/link-quality.mjs', SCOPE_URL).href,
  new URL('scripts/link/message-filter.mjs', SCOPE_URL).href,
  new URL('scripts/link/mqtt-socket.mjs', SCOPE_URL).href,
  new URL('scripts/link/phone-link.mjs', SCOPE_URL).href,
  new URL('scripts/link/phone-requests.mjs', SCOPE_URL).href,
  new URL('scripts/link/phone-trip.mjs', SCOPE_URL).href,
  new URL('scripts/main.mjs', SCOPE_URL).href,
  new URL('scripts/render/animation-loop.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/doors.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/doorways.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/exterior.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/furniture.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/interior-textures.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/interior.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/mesh-soup.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/stairs.mjs', SCOPE_URL).href,
  new URL('scripts/render/building/textures.mjs', SCOPE_URL).href,
  new URL('scripts/render/immersive/guide-arrow.mjs', SCOPE_URL).href,
  new URL('scripts/render/immersive/immersive-view.mjs', SCOPE_URL).href,
  new URL('scripts/render/immersive/player-controls.mjs', SCOPE_URL).href,
  new URL('scripts/render/immersive/route-ribbon.mjs', SCOPE_URL).href,
  new URL('scripts/render/immersive/start-avatar.mjs', SCOPE_URL).href,
  new URL('scripts/render/labels.mjs', SCOPE_URL).href,
  new URL('scripts/render/map-view.mjs', SCOPE_URL).href,
  new URL('scripts/render/webgpu.mjs', SCOPE_URL).href,
  new URL('scripts/sensors/geo.mjs', SCOPE_URL).href,
  new URL('scripts/sensors/haptics.mjs', SCOPE_URL).href,
  new URL('scripts/sensors/plaque-reader.mjs', SCOPE_URL).href,
  new URL('scripts/sensors/qr-scanner.mjs', SCOPE_URL).href,
  new URL('scripts/sensors/wake-lock.mjs', SCOPE_URL).href,
  new URL('scripts/ui/access-panel.mjs', SCOPE_URL).href,
  new URL('scripts/ui/ar-hud.mjs', SCOPE_URL).href,
  new URL('scripts/ui/camera-hud.mjs', SCOPE_URL).href,
  new URL('scripts/ui/destination-sheet.mjs', SCOPE_URL).href,
  new URL('scripts/ui/focus-trap.mjs', SCOPE_URL).href,
  new URL('scripts/ui/history-controls.mjs', SCOPE_URL).href,
  new URL('scripts/ui/immersive-hud.mjs', SCOPE_URL).href,
  new URL('scripts/ui/menu.mjs', SCOPE_URL).href,
  new URL('scripts/ui/minimap.mjs', SCOPE_URL).href,
  new URL('scripts/ui/nav-card.mjs', SCOPE_URL).href,
  new URL('scripts/ui/phone-pairing.mjs', SCOPE_URL).href,
  new URL('scripts/ui/phone-trip-panel.mjs', SCOPE_URL).href,
  new URL('scripts/ui/place-picker.mjs', SCOPE_URL).href,
  new URL('scripts/ui/place-qr.mjs', SCOPE_URL).href,
  new URL('scripts/ui/qr-cards-page.mjs', SCOPE_URL).href,
  new URL('scripts/ui/resume-banner.mjs', SCOPE_URL).href,
  new URL('scripts/ui/route-panel.mjs', SCOPE_URL).href,
  new URL('scripts/ui/scan-overlay.mjs', SCOPE_URL).href,
  new URL('scripts/ui/search-results.mjs', SCOPE_URL).href,
  new URL('scripts/ui/survey-panel.mjs', SCOPE_URL).href,
  new URL('scripts/ui/toast.mjs', SCOPE_URL).href,
  new URL('scripts/ui/visit-sheet.mjs', SCOPE_URL).href,
  new URL('scripts/xr/ar-session.mjs', SCOPE_URL).href,
  new URL('scripts/xr/arrow-model.mjs', SCOPE_URL).href,
  new URL('scripts/xr/camera-guide.mjs', SCOPE_URL).href,
  new URL('scripts/xr/feature-lab.mjs', SCOPE_URL).href,
  new URL('scripts/xr/guide-renderer.mjs', SCOPE_URL).href,
  new URL('scripts/xr/image-target.mjs', SCOPE_URL).href,
  new URL('scripts/xr/phone-companion.mjs', SCOPE_URL).href,
  new URL('scripts/xr/xr-features.mjs', SCOPE_URL).href,
  new URL('styles/access.css', SCOPE_URL).href,
  new URL('styles/accessibility.css', SCOPE_URL).href,
  new URL('styles/base.css', SCOPE_URL).href,
  new URL('styles/camera.css', SCOPE_URL).href,
  new URL('styles/controls.css', SCOPE_URL).href,
  new URL('styles/diagnostic.css', SCOPE_URL).href,
  new URL('styles/fallback.css', SCOPE_URL).href,
  new URL('styles/guidance.css', SCOPE_URL).href,
  new URL('styles/offline.css', SCOPE_URL).href,
  new URL('styles/pair.css', SCOPE_URL).href,
  new URL('styles/phone.css', SCOPE_URL).href,
  new URL('styles/qr-cards.css', SCOPE_URL).href,
  new URL('styles/route-card.css', SCOPE_URL).href,
  new URL('styles/scan.css', SCOPE_URL).href,
  new URL('styles/search.css', SCOPE_URL).href,
  new URL('styles/shell.css', SCOPE_URL).href,
  new URL('styles/tokens.css', SCOPE_URL).href,
  new URL('styles/visit.css', SCOPE_URL).href,
  new URL('styles/walk.css', SCOPE_URL).href,
  new URL('styles/xr-lab.css', SCOPE_URL).href,
  new URL('xr-lab.html', SCOPE_URL).href
];

/** Pinned CDN modules (Three.js r187 WebGPU build and its glTF loader for
 *  the guide arrow model, jsQR); a failure here must not block the
 *  app-shell install. */
const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.webgpu.js',
  'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.core.js',
  'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.tsl.js',
  'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/loaders/GLTFLoader.js',
  'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/utils/BufferGeometryUtils.js',
  'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/utils/SkeletonUtils.js',
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm',
  'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm'
];

/**
 * install
 * -------
 * Precaches the shell, then best-effort caches the pinned Three.js module.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // 'reload': fresh files, never the HTTP cache (GitHub Pages keeps
      // files 10 min), or the new cache could hold the old modules
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => Promise.all(
        CDN_ASSETS.map((url) => cacheAsset(url))
      ))
      .then(() => self.skipWaiting())
  );
});

/**
 * activate
 * --------
 * Removes caches from older app versions and takes control immediately.
 * Open tabs are NOT force-reloaded here: on a first visit that reloaded the
 * page ~10 s after opening (in the middle of a QR scan), and after a deploy
 * it interrupted AR / camera guidance. The page itself reloads once after an
 * update, when no guidance is running (AppUpdates, scripts/app/pwa.mjs).
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName))
      ))
      .then(() => self.clients.claim())
  );
});

/**
 * fetch
 * -----
 * Navigations: network-first; offline, the page kept, else offline.html.
 * Same-origin and jsDelivr assets: cache-first, then network + cache.
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const requestUrl = new URL(request.url);
  const isSameOrigin = requestUrl.origin === self.location.origin;
  const isPinnedCdn = requestUrl.hostname === 'cdn.jsdelivr.net';

  if (!isSameOrigin && !isPinnedCdn) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(handleAsset(request));
});

/**
 * handleNavigation
 * ----------------
 * @param {Request} request – Navigation request.
 * @returns {Promise<Response>} Fresh page, the page kept, or offlineFallback().
 */
async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      // Each page under its own path (phone.html, xr-lab.html… must not
      // replace the app shell)
      const cache = await caches.open(CACHE_NAME);
      await cache.put(pageKey(request), response.clone());
    }
    return response;
  } catch (error) {
    return (await caches.match(pageKey(request))) || offlineFallback(request);
  }
}

/**
 * offlineFallback
 * ---------------
 * A page that is not kept on the device, without network: offline.html,
 * by a redirect so that its links and styles resolve from the scope
 * whatever the depth of the page asked for, which it gets in ?page= to
 * open it once the network is back. Without offline.html (a cache of an
 * older version): the app shell, as before; never a redirect loop.
 *
 * @param {Request} request – Navigation request.
 * @returns {Promise<Response>}
 */
async function offlineFallback(request) {
  const url = new URL(request.url);
  if (pageKey(request) !== OFFLINE_URL && (await caches.match(OFFLINE_URL))) {
    return Response.redirect(`${OFFLINE_URL}?page=${encodeURIComponent(url.pathname + url.search)}`, 302);
  }
  return (
    (await caches.match(new URL('index.html', SCOPE_URL).href)) ||
    (await caches.match(SCOPE_URL)) ||
    Response.error()
  );
}

/** Cache key of a page: its path without the query (`/` → index.html). */
function pageKey(request) {
  const url = new URL(request.url);
  const path = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname;
  return new URL(path, url.origin).href;
}

/**
 * handleAsset
 * -----------
 * @param {Request} request – Static asset request.
 * @returns {Promise<Response>} Cached asset or network response.
 */
async function handleAsset(request) {
  const cachedResponse = await caches.match(request);
  if (cachedResponse) return cachedResponse;

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    return cachedResponse || Response.error();
  }
}

/**
 * cacheAsset
 * ----------
 * Best-effort cache for cross-origin assets such as the pinned CDN module.
 *
 * @param {string} url – Asset URL.
 * @returns {Promise<void>}
 */
async function cacheAsset(url) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.add(url);
  } catch (error) {
    // The shell still installs if the CDN is unreachable.
  }
}
