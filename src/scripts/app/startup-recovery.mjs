/**
 * ==========================================================================
 * Module       : app/startup-recovery.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-31
 * Modified     : 2027-01-02
 * Version      : 5.1.1
 * Description  : Going back to an earlier version of the app: the first
 *                visit gets the earlier page from the network with the
 *                modules of the later version still in the offline copy, and
 *                cannot start. The Service Worker of the version deployed
 *                installs meanwhile: when it takes over a page that has not
 *                started, the page is loaded again and gets matching files.
 *                Used by app/boot-guard.mjs and xr/phone-companion.mjs.
 * ==========================================================================
 */

/**
 * reloadUnstartedPage
 * -------------------
 * @param {Object} options
 * @param {Function} options.isStarted – () → true once the page works.
 * @param {ServiceWorkerContainer|undefined} [options.container]
 * @param {Function} [options.reload]
 * @returns {boolean} True when the page is watched (a worker already serves
 *          it; on a first visit nothing old can be mixed in).
 */
export function reloadUnstartedPage({
  isStarted,
  container = globalThis.navigator && globalThis.navigator.serviceWorker,
  reload = () => globalThis.location.reload()
}) {
  if (!container || !container.controller) return false;
  container.addEventListener('controllerchange', () => {
    if (!isStarted()) reload();
  }, { once: true });
  return true;
}
