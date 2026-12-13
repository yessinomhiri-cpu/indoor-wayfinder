/**
 * ==========================================================================
 * Module       : ui/focus-trap.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs)
 * Description  : Keeps the keyboard focus inside an open dialog (scan
 *                screen, destination sheet): Tab on the last element goes
 *                back to the first one, Maj+Tab on the first one to the
 *                last; hidden or inert elements are skipped.
 * ==========================================================================
 */

/** Selector for elements that can receive keyboard focus. */
export const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * focusableItems
 * --------------
 * @param {HTMLElement} container
 * @returns {HTMLElement[]} Visible, non-inert elements that take the focus, in order.
 */
export function focusableItems(container) {
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)]
    .filter((element) => !element.closest('[inert]') && element.getClientRects().length > 0);
}

/**
 * trapFocus
 * ---------
 * Call from a keydown listener while the dialog is open.
 *
 * @param {KeyboardEvent} event
 * @param {HTMLElement} container – The open dialog.
 * @param {Document} [doc=document]
 */
export function trapFocus(event, container, doc = globalThis.document) {
  if (event.key !== 'Tab') return;
  const items = focusableItems(container);
  if (!items.length) { event.preventDefault(); return; }
  const first = items[0];
  const last = items[items.length - 1];
  const active = doc.activeElement;
  if (!container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
