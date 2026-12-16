/**
 * ==========================================================================
 * Module       : app/offline-page.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Script of offline.html, the page the Service Worker
 *                (sw.mjs) shows when a page that is not kept on the device
 *                is opened without network. It names the page asked for
 *                (?page=, checked: this app only, never another site) and
 *                opens it by itself as soon as the network is back, or on
 *                « Réessayer »; still offline, it says so instead of
 *                showing the browser's error. Browser objects are
 *                injected: tested in Node with fakes.
 * ==========================================================================
 */

/** What the page says. */
export const OFFLINE_TEXT = Object.freeze({
  lead: 'Cette page n’est pas gardée sur l’appareil : elle s’ouvrira dès le retour du réseau.',
  stillOffline: 'Toujours hors ligne : vérifiez le Wi-Fi ou les données mobiles.',
  opening: 'Réseau revenu : ouverture…'
});

/**
 * offlineTarget
 * -------------
 * The page asked for, from offline.html?page=…: only a page of this app
 * (same origin, in the folder of offline.html, which is the scope), never
 * offline.html itself (no loop) nor another site (no open redirect).
 *
 * @param {string} search – location.search of offline.html.
 * @param {string} pageHref – location.href of offline.html.
 * @returns {string|null} Absolute address, or null.
 */
export function offlineTarget(search, pageHref) {
  const asked = new URLSearchParams(search).get('page');
  if (!asked) return null;
  let target;
  let here;
  try {
    here = new URL(pageHref);
    target = new URL(asked, here);
  } catch {
    return null;
  }
  const scope = new URL('./', here).href;
  if (target.origin !== here.origin || !target.href.startsWith(scope)) return null;
  if (target.pathname === here.pathname) return null;
  return target.href;
}

/**
 * offlineLabel
 * ------------
 * @param {string} target – From offlineTarget().
 * @param {string} pageHref – location.href of offline.html.
 * @returns {string} The page asked for as the user may know it
 *          (« docs/guide.html »), its query left out.
 */
export function offlineLabel(target, pageHref) {
  const url = new URL(target);
  const scope = new URL('./', pageHref);
  const path = decodeURIComponent(url.pathname.slice(scope.pathname.length));
  return path || 'l’accueil';
}

export class OfflinePage {
  /**
   * @param {Object} options
   * @param {Object} options.elements – lead, retry (button), status.
   * @param {Location} [options.location]
   * @param {Window} [options.window]
   * @param {Navigator} [options.navigator]
   */
  constructor({
    elements,
    location: loc = globalThis.location,
    window: win = globalThis.window,
    navigator: nav = globalThis.navigator
  }) {
    this.elements = elements;
    this.location = loc;
    this.window = win;
    this.navigator = nav;
    this.target = offlineTarget(loc.search, loc.href);
    this.opened = false;
  }

  /**
   * start
   * -----
   * Names the page asked for, then waits for the network (or « Réessayer »).
   *
   * @returns {OfflinePage} this
   */
  start() {
    const { lead, retry } = this.elements;
    if (lead && this.target) {
      lead.textContent = `La page « ${offlineLabel(this.target, this.location.href)} » n’est pas gardée sur l’appareil : elle s’ouvrira dès le retour du réseau.`;
    }
    if (retry) retry.addEventListener('click', () => this.retry());
    this.window.addEventListener('online', () => this.retry());
    return this;
  }

  /**
   * retry
   * -----
   * The page asked for (else the app) when the browser says it is online.
   *
   * @returns {boolean} True when the page is being opened.
   */
  retry() {
    const { status } = this.elements;
    if (this.opened) return true;
    if (this.navigator && this.navigator.onLine === false) {
      if (status) status.textContent = OFFLINE_TEXT.stillOffline;
      return false;
    }
    this.opened = true;
    if (status) status.textContent = OFFLINE_TEXT.opening;
    this.location.replace(this.target || new URL('index.html', this.location.href).href);
    return true;
  }
}

/** Starts the page (offline.html only). */
export function startOfflinePage(doc = globalThis.document) {
  const $ = (id) => doc.getElementById(id);
  return new OfflinePage({
    elements: { lead: $('offline-lead'), retry: $('btn-offline-retry'), status: $('offline-status') }
  }).start();
}

if (globalThis.document && globalThis.document.getElementById('offline-card')) startOfflinePage();
