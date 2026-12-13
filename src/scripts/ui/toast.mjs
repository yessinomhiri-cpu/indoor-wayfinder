/**
 * ==========================================================================
 * Module       : ui/toast.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs)
 * Description  : The two messages of the main page:
 *                - StatusToast: the discreet toast (role="status", read by
 *                  screen readers) that hides itself after a few seconds;
 *                - showRenderFallback: the « Application interrompue »
 *                  banner shown when the start-up fails.
 *                The elements and the timer are injected, so the toast is
 *                tested in Node.
 * ==========================================================================
 */

/** Time a toast stays on screen by default (ms). */
export const TOAST_DEFAULT_MS = 4200;

/** Class that hides the toast (styles/shell.css). */
const HIDDEN_CLASS = 'toast-hidden';

export class StatusToast {
  /**
   * @param {Object} elements
   * @param {HTMLElement|null} elements.root – #status-toast.
   * @param {HTMLElement|null} elements.message – #status-message.
   * @param {Object} [timers] – setTimeout / clearTimeout (fakes in the tests).
   *        Wrapped in arrows: the browser's timer functions throw « Illegal
   *        invocation » when called as a method of another object.
   */
  constructor({ root, message }, {
    setTimer = (callback, ms) => setTimeout(callback, ms),
    clearTimer = (id) => clearTimeout(id)
  } = {}) {
    this.root = root || null;
    this.messageElement = message || null;
    this.#setTimer = setTimer;
    this.#clearTimer = clearTimer;
  }

  #setTimer;
  #clearTimer;
  #timer = null;

  /** @returns {string} Text shown now ('' when hidden). */
  get text() {
    return this.isVisible && this.messageElement ? this.messageElement.textContent : '';
  }

  /** @returns {boolean} True while the toast is on screen. */
  get isVisible() {
    return Boolean(this.root) && !this.root.classList.contains(HIDDEN_CLASS);
  }

  /**
   * show
   * ----
   * Replaces the message and restarts the timer.
   *
   * @param {string} message
   * @param {number} [durationMs=TOAST_DEFAULT_MS]
   */
  show(message, durationMs = TOAST_DEFAULT_MS) {
    if (!this.root || !this.messageElement) return;
    this.messageElement.textContent = message;
    this.root.classList.remove(HIDDEN_CLASS);
    // Called as plain functions (no `this`): see the constructor
    const clearTimer = this.#clearTimer;
    const setTimer = this.#setTimer;
    clearTimer(this.#timer);
    this.#timer = setTimer(() => this.hide(), durationMs);
  }

  /** Hides the toast at once. */
  hide() {
    const clearTimer = this.#clearTimer;
    clearTimer(this.#timer);
    this.#timer = null;
    if (this.root) this.root.classList.add(HIDDEN_CLASS);
  }
}

/**
 * showRenderFallback
 * ------------------
 * Shows the « Application interrompue » banner with its reset button.
 *
 * @param {{root:HTMLElement|null, message:HTMLElement|null}} elements
 * @param {string} [message] – Replaces the default explanation.
 */
export function showRenderFallback({ root, message: messageElement }, message) {
  if (messageElement && message) messageElement.textContent = message;
  if (root) root.hidden = false;
}
