/**
 * ==========================================================================
 * Module       : sensors/haptics.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Vibration API (Device API of the specification) shared by
 *                the PC page, the phone page and the diagnostic: one named
 *                pattern per event, so the same event feels the same
 *                everywhere (QR read, step reached, arrival…).
 *                Chrome blocks a vibration before the first tap on the page
 *                and logs an error for it (a deep link ?depart=… sets the
 *                start before any tap): the page's user activation is
 *                checked first. `navigator` is injected for the Node tests.
 * ==========================================================================
 */

/** Vibration patterns (ms on, off, on…), one per event of the app. */
export const HAPTIC = Object.freeze({
  /** A QR code or a door plaque was read: the start is set. */
  SCAN: [100, 50, 100],
  /** A turn or a stair is announced. */
  TURN: 150,
  /** One step of the route reached (phone page). */
  STEP: 90,
  /** A checkpoint QR confirmed the position on the route. */
  CHECKPOINT: [60, 40, 60],
  /** The start place is the destination. */
  HERE: [200, 100, 200],
  /** Arrived at the destination (AR session). */
  ARRIVED: [200, 100, 200, 100, 300],
  /** Arrived at the destination (phone page, walk view). */
  ARRIVED_SHORT: [120, 80, 120, 80, 260],
  /** End of the 3D walk. */
  WALK_END: [120, 60, 120],
  /** Something needs attention (link lost, off route). */
  WARNING: [300, 120, 300],
  /** Short tick (diagnostic test, button feedback). */
  TICK: 80
});

/**
 * canVibrate
 * ----------
 * @param {Navigator} [nav]
 * @returns {boolean} True when the browser offers navigator.vibrate().
 */
export function canVibrate(nav = globalThis.navigator) {
  return Boolean(nav && typeof nav.vibrate === 'function');
}

/**
 * vibrate
 * -------
 * Vibrates when the device can and the page may (after a first tap).
 *
 * @param {number|number[]} pattern – A HAPTIC entry, or any pattern.
 * @param {Object} [options]
 * @param {Navigator} [options.navigator] – Injected in the tests.
 * @returns {boolean} True when the vibration was accepted.
 */
export function vibrate(pattern, { navigator: nav = globalThis.navigator } = {}) {
  if (!canVibrate(nav)) return false;
  // Before any tap Chrome refuses, with an error in the console
  const activation = nav.userActivation;
  if (activation && activation.hasBeenActive === false) return false;
  try {
    return nav.vibrate(pattern) !== false;
  } catch {
    return false;
  }
}

/**
 * stopVibration
 * -------------
 * Cancels a running pattern (e.g. when the guidance is quit).
 * @param {Object} [options]
 * @param {Navigator} [options.navigator]
 */
export function stopVibration({ navigator: nav = globalThis.navigator } = {}) {
  if (!canVibrate(nav)) return;
  const activation = nav.userActivation;
  if (activation && activation.hasBeenActive === false) return;
  try {
    nav.vibrate(0);
  } catch {
    // not supported
  }
}
