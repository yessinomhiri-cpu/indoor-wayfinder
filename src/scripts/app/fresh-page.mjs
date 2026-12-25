/**
 * ==========================================================================
 * Module       : app/fresh-page.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : On a device that keeps the app offline, the Service Worker
 *                gives a page fresh from the network but its modules from
 *                the cache: right after a deployment, phone.html is the new
 *                one with the modules of the version before, which do not
 *                know its new parts. The app's own page reloads itself once
 *                updated (app/pwa.mjs); phone.html, opened by the QR code,
 *                cannot wait: when the version written in the page is not
 *                the version of the modules that run, the old offline
 *                copies are removed and the page is loaded again, once.
 *                No other data of the app is touched.
 * ==========================================================================
 */

const TRIED_KEY = 'iw.freshPage';
const CACHE_PREFIX = 'indoor-wayfinder-v';

/**
 * replaceOldFiles
 * ---------------
 * @param {Object} options
 * @param {string|undefined} options.page – Version of the page (`data-version` of <html>).
 * @param {string|undefined} options.running – Version of the modules (`data-running`,
 *        set by them; modules from before v5.1.0 set nothing).
 * @param {CacheStorage|undefined} options.caches
 * @param {Storage} options.storage – Remembers the try: never a reload loop.
 * @param {Function} options.reload
 * @returns {Promise<boolean>} True when the page is being loaded again.
 */
export async function replaceOldFiles({ page, running, caches, storage, reload }) {
  if (!page || page === running || !caches) return false;
  try {
    if (storage.getItem(TRIED_KEY) === page) return false;
    storage.setItem(TRIED_KEY, page);
  } catch {
    return false; // no memory of the try: better the old modules than a loop
  }
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith(CACHE_PREFIX) && !name.startsWith(`${CACHE_PREFIX}${page}-`));
  if (!old.length) return false;
  await Promise.all(old.map((name) => caches.delete(name)));
  reload();
  return true;
}

// Loaded by phone.html after its own modules (never in the Node tests)
if (globalThis.document && globalThis.document.documentElement && globalThis.location) {
  const { version, running } = document.documentElement.dataset;
  replaceOldFiles({
    page: version,
    running,
    caches: globalThis.caches,
    storage: globalThis.sessionStorage,
    reload: () => globalThis.location.reload()
  }).catch((error) => console.warn('[fresh-page]', error));
}
