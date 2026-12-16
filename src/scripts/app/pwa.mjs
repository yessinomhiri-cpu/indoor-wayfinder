/**
 * ==========================================================================
 * Module       : app/pwa.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (install entry of the menu; « prête hors ligne » once the first worker takes over; the « Hors ligne » tag and the return of the network; launch parameters applied once)
 * Description  : Progressive Web App side of the main page:
 *                - AppUpdates registers the module Service Worker (sw.mjs)
 *                  and reloads the page once when a new deployment takes
 *                  over, so the HTML and the cached modules always come
 *                  from the same version. Never on a first visit, never in
 *                  the middle of a guidance: then the reload waits for the
 *                  end of the guidance. On a first visit, the worker taking
 *                  over means the app is kept on the device: said once.
 *                - InstallPrompt (Observer): the browser's install offer
 *                  (beforeinstallprompt) kept for the menu entry
 *                  « Installer l’application »; on an iPhone, the way to
 *                  add it by hand; hidden once installed.
 *                - watchNetworkStatus keeps the online / offline dot and the
 *                  « Hors ligne » tag of the top of the page up to date,
 *                  and says when the network is lost and back.
 *                - withoutLaunchParams: the address once the launch
 *                  parameters (?depart, ?destination, ?urgence, ?scan) are
 *                  applied, so a reload never applies them again.
 *                Browser objects are injected: tested in Node with fakes.
 * ==========================================================================
 */

import { Observable } from '../core/observable.mjs';

/** Path of the Service Worker, next to index.html. */
export const SERVICE_WORKER_URL = './sw.mjs';

/** What the page says about the network and the offline app. */
export const NETWORK_TEXT = Object.freeze({
  offline: '📴 Hors ligne : le plan, les itinéraires, les cartes QR et la sortie de secours marchent toujours ; la liaison avec le téléphone attend le réseau',
  online: '📶 De nouveau en ligne',
  ready: '✓ Application gardée sur l’appareil : elle marche maintenant sans réseau',
  phoneLink: '📴 Hors ligne : la liaison avec le téléphone passe par Internet (relais MQTT). Reconnectez-vous d’abord.'
});

export class AppUpdates {
  /**
   * @param {Object} options
   * @param {Function} options.isGuiding – () → true while AR or camera guidance runs.
   * @param {Function} [options.onDeferred] – A new version waits for the end of the guidance.
   * @param {Function} [options.onOfflineReady] – First visit: the app is now kept on the device.
   * @param {Function} [options.reload] – Reloads the page.
   * @param {Navigator} [options.navigator]
   * @param {Window} [options.window]
   */
  constructor({
    isGuiding,
    onDeferred = () => {},
    onOfflineReady = () => {},
    reload = () => globalThis.location.reload(),
    navigator: nav = globalThis.navigator,
    window: win = globalThis.window
  }) {
    this.isGuiding = isGuiding;
    this.onDeferred = onDeferred;
    this.onOfflineReady = onOfflineReady;
    this.reload = reload;
    this.navigator = nav;
    this.window = win;
    this.pending = false;
    this.#refreshing = false;
    this.#offlineReady = false;
  }

  #refreshing;
  #offlineReady;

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
    if (!hadController) {
      // First visit: the worker activates once every file of the app shell
      // is cached (install), then claims the page: the app works offline
      if (!this.#offlineReady) {
        this.#offlineReady = true;
        this.onOfflineReady();
      }
      return;
    }
    if (this.#refreshing) return;
    this.#refreshing = true;
    if (this.isGuiding()) {
      this.pending = true;
      this.onDeferred();
      return;
    }
    this.reload();
  }
}

// ===========================================================================
// Install
// ===========================================================================

/** States of InstallPrompt. */
export const INSTALL_STATE = Object.freeze({
  /** The browser offers nothing (yet), or the offer was declined. */
  UNAVAILABLE: 'unavailable',
  /** The browser's offer is kept: the menu entry opens its dialog. */
  AVAILABLE: 'available',
  /** iPhone / iPad Safari: added by hand (Partager → Sur l’écran d’accueil). */
  MANUAL: 'manual',
  /** Opened from the home screen, or just installed. */
  INSTALLED: 'installed'
});

/**
 * installText
 * -----------
 * @param {string} outcome – InstallPrompt.install() result.
 * @returns {string} What the page says after the menu entry.
 */
export function installText(outcome) {
  switch (outcome) {
    case 'accepted': return '📲 Installation en cours : l’application s’ouvrira depuis l’écran d’accueil, même sans réseau';
    case 'dismissed': return 'Installation annulée : le menu du navigateur la propose aussi';
    case 'manual': return '📲 Dans Safari : touchez Partager, puis « Sur l’écran d’accueil »';
    default: return 'Installation indisponible ici : passez par le menu du navigateur (« Installer l’application »)';
  }
}

export class InstallPrompt extends Observable {
  /** @type {Event|null} the browser's offer (beforeinstallprompt), used once */
  #offer = null;
  #state = INSTALL_STATE.UNAVAILABLE;
  #started = false;

  /**
   * @param {Object} [options]
   * @param {Window} [options.window]
   * @param {Navigator} [options.navigator]
   */
  constructor({ window: win = globalThis.window, navigator: nav = globalThis.navigator } = {}) {
    super('install-prompt');
    this.window = win;
    this.navigator = nav;
  }

  /** @returns {string} INSTALL_STATE value. */
  get state() {
    return this.#state;
  }

  /** @returns {boolean} The menu entry is shown (offer kept, or the iPhone way). */
  get canInstall() {
    return this.#state === INSTALL_STATE.AVAILABLE || this.#state === INSTALL_STATE.MANUAL;
  }

  /** @returns {boolean} The page runs as the installed app. */
  get isStandalone() {
    const win = this.window;
    const media = win && typeof win.matchMedia === 'function' ? win.matchMedia('(display-mode: standalone)') : null;
    return Boolean((media && media.matches) || (this.navigator && this.navigator.standalone === true));
  }

  /**
   * start
   * -----
   * Listens to the browser's offer and to the installation. Already the
   * installed app: nothing to offer.
   *
   * @returns {InstallPrompt} this
   */
  start() {
    if (this.#started || !this.window) return this;
    this.#started = true;
    if (this.isStandalone) {
      this.#set(INSTALL_STATE.INSTALLED);
      return this;
    }
    // Safari on iOS has no install offer but says whether the page runs
    // from the home screen (false: in a tab)
    if (this.navigator && this.navigator.standalone === false) this.#set(INSTALL_STATE.MANUAL);
    this.window.addEventListener('beforeinstallprompt', (event) => {
      // The menu entry instead of the browser's own bar
      event.preventDefault();
      this.#offer = event;
      this.#set(INSTALL_STATE.AVAILABLE);
    });
    this.window.addEventListener('appinstalled', () => {
      this.#offer = null;
      this.#set(INSTALL_STATE.INSTALLED);
    });
    return this;
  }

  /**
   * install
   * -------
   * Opens the browser's install dialog. Call it from the tap: the dialog
   * needs the user activation (prompt() runs before any await).
   *
   * @returns {Promise<string>} 'accepted', 'dismissed', 'manual' (iPhone:
   *          by hand), 'failed' or 'unavailable'.
   */
  async install() {
    if (this.#state === INSTALL_STATE.MANUAL) return 'manual';
    const offer = this.#offer;
    if (!offer) return 'unavailable';
    this.#offer = null; // an offer opens its dialog once
    try {
      await offer.prompt();
      const choice = await offer.userChoice;
      const accepted = Boolean(choice && choice.outcome === 'accepted');
      this.#set(accepted ? INSTALL_STATE.INSTALLED : INSTALL_STATE.UNAVAILABLE);
      return accepted ? 'accepted' : 'dismissed';
    } catch (error) {
      console.warn('[Indoor Wayfinder] install dialog failed:', error);
      this.#set(INSTALL_STATE.UNAVAILABLE);
      return 'failed';
    }
  }

  #set(state) {
    if (state === this.#state) return;
    this.#state = state;
    this.notify(state);
  }
}

// ===========================================================================
// Network
// ===========================================================================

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
 * @param {HTMLElement|null} [options.tag] – « Hors ligne » tag, shown offline only.
 * @param {Function} [options.onOffline] – Called when the connection is lost (and at start when offline).
 * @param {Function} [options.onOnline] – Called when it is back (not at start).
 * @param {Window} [options.window]
 * @param {Navigator} [options.navigator]
 * @returns {Function} Stops watching.
 */
export function watchNetworkStatus({
  badge, label, tag = null, onOffline = () => {}, onOnline = () => {},
  window: win = globalThis.window, navigator: nav = globalThis.navigator
}) {
  let offline = false;
  const update = () => {
    const online = nav.onLine !== false;
    if (badge) badge.classList.toggle('is-offline', !online);
    if (label) label.textContent = networkLabel(online);
    if (tag) tag.hidden = online;
    if (!online) {
      offline = true;
      onOffline();
    } else if (offline) {
      offline = false;
      onOnline();
    }
  };
  win.addEventListener('online', update);
  win.addEventListener('offline', update);
  update();
  return () => {
    win.removeEventListener('online', update);
    win.removeEventListener('offline', update);
  };
}

// ===========================================================================
// Launch parameters
// ===========================================================================

/** Parameters of a launch (printed QR card, home-screen shortcut), applied once. */
export const LAUNCH_PARAMS = Object.freeze(['depart', 'destination', 'urgence', 'scan']);

/**
 * withoutLaunchParams
 * -------------------
 * The address to show once the launch parameters are applied: a reload
 * (pull to refresh, the update of AppUpdates) must not place the user back
 * at the printed QR card or start an evacuation again. The other
 * parameters (?debug, ?building, ?astar) stay as written.
 *
 * @param {string} href – Address of the page.
 * @param {string[]} [names=LAUNCH_PARAMS]
 * @returns {string|null} Path, query and hash without them; null when
 *          there is nothing to remove.
 */
export function withoutLaunchParams(href, names = LAUNCH_PARAMS) {
  const url = new URL(href);
  if (url.search.length <= 1) return null;
  const parts = url.search.slice(1).split('&');
  const kept = parts.filter((part) => {
    const key = part.split('=')[0].replace(/\+/g, ' ');
    let name = key;
    try { name = decodeURIComponent(key); } catch { /* kept as written */ }
    return !names.includes(name);
  });
  if (kept.length === parts.length) return null;
  const query = kept.filter(Boolean).join('&');
  return `${url.pathname}${query ? `?${query}` : ''}${url.hash}`;
}
