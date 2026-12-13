/**
 * ==========================================================================
 * Module       : sensors/wake-lock.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Screen Wake Lock (Device API of the specification): keeps
 *                the screen on while the user is being guided — AR session,
 *                camera mode, phone page, PC linked to a phone.
 *                The browser drops the lock by itself whenever the page is
 *                hidden (tab switch, screen turned off, another app): the
 *                sentinel's `release` event clears it here, and the lock is
 *                taken again as soon as the page is visible, for as long as
 *                one of the reasons still holds. (v4.7.1 kept the released
 *                sentinel and never took the lock again.)
 *                Reasons are named ('ar', 'camera', 'phone', 'link'), so two
 *                modes may overlap without one releasing the other's lock.
 *                No direct DOM access: `navigator` and `document` are
 *                injected, so the module is tested in Node with fakes.
 * ==========================================================================
 */

/** Reasons used by the app (any string works; these keep the call sites consistent). */
export const WAKE_REASON = Object.freeze({
  AR: 'ar',
  CAMERA: 'camera',
  PHONE: 'phone',
  LINK: 'link'
});

export class ScreenWakeLock {
  /**
   * @param {Object} [environment]
   * @param {Navigator} [environment.navigator] – Gives `navigator.wakeLock`.
   * @param {Document} [environment.document] – Gives `visibilityState` and
   *        the `visibilitychange` event.
   */
  constructor({ navigator: nav = globalThis.navigator, document: doc = globalThis.document } = {}) {
    this.#navigator = nav;
    this.#document = doc;
    this.#onVisibility = () => this.#visibilityChanged();
    if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', this.#onVisibility);
  }

  #navigator;
  #document;
  #onVisibility;
  /** @type {WakeLockSentinel|null} the lock held now */
  #sentinel = null;
  /** @type {Promise<boolean>|null} request in flight (one at a time) */
  #pending = null;
  /** @type {Set<string>} why the screen must stay on */
  #reasons = new Set();
  /** @type {Set<Function>} */
  #listeners = new Set();

  /** Number of times the lock was obtained (diagnostic page). */
  acquisitions = 0;
  /** Name of the last refusal (NotAllowedError on a hidden page or low battery), or null. */
  lastError = null;

  /** @returns {boolean} True when the browser offers the Screen Wake Lock API. */
  get isSupported() {
    const api = this.#navigator && this.#navigator.wakeLock;
    return Boolean(api && typeof api.request === 'function');
  }

  /** @returns {boolean} True while the screen is kept on. */
  get isHeld() {
    return this.#sentinel !== null && !this.#sentinel.released;
  }

  /** @returns {boolean} True while at least one reason asks for the lock. */
  get isWanted() {
    return this.#reasons.size > 0;
  }

  /** @returns {string[]} The reasons that hold the lock now. */
  get reasons() {
    return [...this.#reasons];
  }

  /** @returns {{supported:boolean, held:boolean, reasons:string[], acquisitions:number, lastError:string|null}} */
  get state() {
    return {
      supported: this.isSupported,
      held: this.isHeld,
      reasons: this.reasons,
      acquisitions: this.acquisitions,
      lastError: this.lastError
    };
  }

  /**
   * acquire
   * -------
   * Keeps the screen on for a reason. Safe to call again for the same reason.
   * A hidden page cannot take the lock: it is taken when the page shows again.
   *
   * @param {string} [reason] – Why (see WAKE_REASON).
   * @returns {Promise<boolean>} True when the lock is held after the call.
   */
  async acquire(reason = WAKE_REASON.AR) {
    this.#reasons.add(reason);
    return this.#ensure();
  }

  /**
   * release
   * -------
   * Drops one reason; the lock goes when no reason is left.
   *
   * @param {string} [reason]
   * @returns {Promise<boolean>} True when the lock is still held (other reasons).
   */
  async release(reason = WAKE_REASON.AR) {
    this.#reasons.delete(reason);
    if (!this.isWanted) await this.#drop();
    return this.isHeld;
  }

  /** Drops every reason and the lock. */
  async releaseAll() {
    this.#reasons.clear();
    await this.#drop();
  }

  /** Stops watching the page visibility and drops the lock. */
  async dispose() {
    if (this.#document && typeof this.#document.removeEventListener === 'function') {
      this.#document.removeEventListener('visibilitychange', this.#onVisibility);
    }
    await this.releaseAll();
  }

  /**
   * Observer: listener(state) whenever the lock is taken, lost or refused.
   * @param {Function} listener
   * @returns {Function} unsubscribe
   */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // ---------------------------------------------------------------- private

  /** @returns {boolean} True when the page is visible (or visibility is unknown). */
  #isVisible() {
    const state = this.#document && this.#document.visibilityState;
    return !state || state === 'visible';
  }

  async #ensure() {
    if (!this.isSupported || !this.isWanted) return false;
    if (this.isHeld) return true;
    // The browser refuses a hidden page: retried on 'visibilitychange'
    if (!this.#isVisible()) return false;
    if (!this.#pending) {
      this.#pending = this.#request().finally(() => { this.#pending = null; });
    }
    return this.#pending;
  }

  async #request() {
    let sentinel;
    try {
      sentinel = await this.#navigator.wakeLock.request('screen');
    } catch (error) {
      this.lastError = (error && error.name) || 'Error';
      this.#notify();
      return false;
    }
    // Every reason may have gone while the request was pending
    if (!this.isWanted) {
      await releaseQuietly(sentinel);
      return false;
    }
    this.#sentinel = sentinel;
    this.acquisitions++;
    this.lastError = null;
    const onRelease = () => {
      // Released by the browser (page hidden) or by us: forget this sentinel
      if (this.#sentinel !== sentinel) return;
      this.#sentinel = null;
      this.#notify();
    };
    if (typeof sentinel.addEventListener === 'function') sentinel.addEventListener('release', onRelease, { once: true });
    else sentinel.onrelease = onRelease;
    this.#notify();
    return true;
  }

  async #drop() {
    const sentinel = this.#sentinel;
    this.#sentinel = null;
    if (sentinel) {
      await releaseQuietly(sentinel);
      this.#notify();
    }
  }

  #visibilityChanged() {
    if (this.#isVisible() && this.isWanted && !this.isHeld) this.#ensure();
  }

  #notify() {
    const state = this.state;
    for (const listener of this.#listeners) {
      try {
        listener(state);
      } catch (error) {
        console.warn('[wake-lock] listener failed:', error);
      }
    }
  }
}

/** Releases a sentinel, ignoring "already released" errors. */
async function releaseQuietly(sentinel) {
  if (!sentinel || sentinel.released) return;
  try {
    await sentinel.release();
  } catch {
    // Already released by the browser
  }
}
