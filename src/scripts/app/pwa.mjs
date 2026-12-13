/**
 * ==========================================================================
 * Module       : app/pwa.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs)
 * Description  : Progressive Web App side of the main page:
 *                - AppUpdates registers the module Service Worker (sw.mjs)
 *                  and reloads the page once when a new deployment takes
 *                  over, so the HTML and the cached modules always come
 *                  from the same version. Never on a first visit, never in
 *                  the middle of a guidance: then the reload waits for the
 *                  end of the guidance.
 *                - watchNetworkStatus keeps the online / offline dot of the
 *                  top of the page up to date.
 *                Browser objects are injected: tested in Node with fakes.
 * ==========================================================================
 */

/** Path of the Service Worker, next to index.html. */
export const SERVICE_WORKER_URL = './sw.mjs';

export class AppUpdates {
  /**
   * @param {Object} options
   * @param {Function} options.isGuiding – () → true while AR or camera guidance runs.
   * @param {Function} [options.onDeferred] – A new version waits for the end of the guidance.
   * @param {Function} [options.reload] – Reloads the page.
   * @param {Navigator} [options.navigator]
   * @param {Window} [options.window]
   */
  constructor({
    isGuiding,
    onDeferred = () => {},
    reload = () => globalThis.location.reload(),
    navigator: nav = globalThis.navigator,
    window: win = globalThis.window
  }) {
    this.isGuiding = isGuiding;
    this.onDeferred = onDeferred;
    this.reload = reload;
    this.navigator = nav;
    this.window = win;
    this.pending = false;
    this.#refreshing = false;
  }

  #refreshing;

  /** @returns {boolean} True when the browser offers Service Workers. */
  get isSupported() {
    return Boolean(this.navigator && 'serviceWorker' in this.navigator);
  }

  /**
   * register
   * --------
   * Registers the worker after the page load and asks it to look for an
   * update (the HTTP cache is bypassed for sw.mjs).
   *
   * @param {string} [url=SERVICE_WORKER_URL]
   * @returns {boolean} True when the registration is planned.
   */
  register(url = SERVICE_WORKER_URL) {
    if (!this.isSupported) return false;
    const container = this.navigator.serviceWorker;
    const hadController = Boolean(container.controller);
    // Reload once when a NEW worker takes over an already-controlled page
    container.addEventListener('controllerchange', () => this.#controllerChanged(hadController));
    this.window.addEventListener('load', () => {
      container.register(url, { type: 'module', updateViaCache: 'none' })
        .then((registration) => registration.update().catch(() => {}))
        .catch((error) => console.warn('[Indoor Wayfinder] Service worker registration failed:', error));
    });
    return true;
  }

  /** Guidance over: apply the version that was waiting. */
  reloadIfPending() {
    if (this.pending && !this.isGuiding()) {
      this.pending = false;
      this.reload();
    }
  }

  #controllerChanged(hadController) {
    if (!hadController || this.#refreshing) return;
    this.#refreshing = true;
    if (this.isGuiding()) {
      this.pending = true;
      this.onDeferred();
      return;
    }
    this.reload();
  }
}

/**
 * networkLabel
 * ------------
 * @param {boolean} online
 * @returns {string} Text read by screen readers on the status dot.
 */
export function networkLabel(online) {
  return online ? 'En ligne' : 'Hors ligne';
}

/**
 * watchNetworkStatus
 * ------------------
 * @param {Object} options
 * @param {HTMLElement|null} options.badge – Dot (class is-offline).
 * @param {HTMLElement|null} options.label – Hidden text.
 * @param {Function} [options.onOffline] – Called when the connection is lost (and at start when offline).
 * @param {Window} [options.window]
 * @param {Navigator} [options.navigator]
 * @returns {Function} Stops watching.
 */
export function watchNetworkStatus({ badge, label, onOffline = () => {}, window: win = globalThis.window, navigator: nav = globalThis.navigator }) {
  const update = () => {
    const online = nav.onLine !== false;
    if (badge) badge.classList.toggle('is-offline', !online);
    if (label) label.textContent = networkLabel(online);
    if (!online) onOffline();
  };
  win.addEventListener('online', update);
  win.addEventListener('offline', update);
  update();
  return () => {
    win.removeEventListener('online', update);
    win.removeEventListener('offline', update);
  };
}
