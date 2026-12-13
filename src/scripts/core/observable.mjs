/**
 * ==========================================================================
 * Module       : core/observable.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Observer pattern of the specification, written once.
 *                Each subject used to carry its own copy of a listener set
 *                (compass, GPS, survey, building state, phone link, QR
 *                scanner, screen wake lock); now they all extend this
 *                class, with one behaviour:
 *                - subscribe(listener) returns the unsubscribe function, as
 *                  before, so no call site changes;
 *                - a listener that throws (or whose promise rejects) is
 *                  reported and the others still run: one broken panel can
 *                  no longer stop the compass or the phone link for the rest
 *                  of the page;
 *                - a listener removed during a notification is not called
 *                  any more; one added during it waits for the next one.
 *                No DOM: tested in Node.
 * ==========================================================================
 */

/**
 * Default report of a failing listener: a console warning naming the subject.
 * @param {string} name
 * @param {*} error
 */
function warnListenerFailed(name, error) {
  console.warn(`[${name}] listener failed:`, error);
}

/**
 * Observable
 * ----------
 * Subject of the Observer pattern. Subclasses call `this.notify(...)` when
 * their state changes; observers call `subscribe(listener)`.
 *
 * @example
 *   class Thermometer extends Observable {
 *     constructor() { super('thermometer'); this.value = 0; }
 *     set(value) { this.value = value; this.notify(value); }
 *   }
 *   const stop = new Thermometer().subscribe((value) => console.log(value));
 *   stop(); // unsubscribe
 */
export class Observable {
  /** @type {Set<Function>} listeners, in subscription order */
  #listeners = new Set();
  /** @type {string} name used in error reports */
  #observableName;
  /** @type {Function} (error, listener) for a failing listener */
  #onError;

  /**
   * @param {string} [name='observable'] – Name of the subject in error reports.
   * @param {Object} [options]
   * @param {Function} [options.onError] – (error, listener) called when a
   *        listener throws; default: a console warning.
   */
  constructor(name = 'observable', { onError } = {}) {
    this.#observableName = String(name);
    this.#onError = typeof onError === 'function'
      ? onError
      : (error) => warnListenerFailed(this.#observableName, error);
  }

  /**
   * subscribe
   * ---------
   * Adds a listener. Subscribing the same function twice keeps one entry.
   *
   * @param {Function} listener – Called with the arguments of notify().
   * @returns {Function} unsubscribe – Removes this listener.
   * @throws {TypeError} When the listener is not a function.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError(`${this.#observableName}: a listener must be a function`);
    }
    this.#listeners.add(listener);
    return () => this.unsubscribe(listener);
  }

  /**
   * unsubscribe
   * -----------
   * @param {Function} listener
   * @returns {boolean} True when the listener was subscribed.
   */
  unsubscribe(listener) {
    return this.#listeners.delete(listener);
  }

  /**
   * once
   * ----
   * Listener called on the next notification only.
   *
   * @param {Function} listener
   * @returns {Function} unsubscribe (before it ran).
   */
  once(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError(`${this.#observableName}: a listener must be a function`);
    }
    const wrapper = (...args) => {
      this.unsubscribe(wrapper);
      return listener(...args);
    };
    return this.subscribe(wrapper);
  }

  /** @returns {number} Number of listeners subscribed now. */
  get listenerCount() {
    return this.#listeners.size;
  }

  /** @returns {boolean} True when someone listens (lets a subject skip work). */
  get hasListeners() {
    return this.#listeners.size > 0;
  }

  /** Removes every listener (used when a subject is disposed). */
  clearListeners() {
    this.#listeners.clear();
  }

  /**
   * notify
   * ------
   * Calls the listeners subscribed when the call starts, in order, with the
   * given arguments. A listener that throws, or returns a promise that
   * rejects, is reported through onError and the next listeners still run.
   *
   * @param {...*} args – Passed to every listener.
   * @returns {number} Number of listeners that returned without throwing.
   */
  notify(...args) {
    let completed = 0;
    // Copy: a listener may subscribe or unsubscribe while we iterate
    for (const listener of [...this.#listeners]) {
      if (!this.#listeners.has(listener)) continue; // removed by an earlier listener
      try {
        const result = listener(...args);
        if (result && typeof result.then === 'function') {
          result.then(undefined, (error) => this.#report(error, listener));
        }
        completed++;
      } catch (error) {
        this.#report(error, listener);
      }
    }
    return completed;
  }

  /** Reports a failing listener; a failing reporter is ignored. */
  #report(error, listener) {
    try {
      this.#onError(error, listener);
    } catch {
      // The report must never break the notification of the other listeners
    }
  }
}
