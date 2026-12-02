/**
 * ==========================================================================
 * Module       : core/geometry.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-11-28
 * Version      : 4.0.0 (split from navigation.js)
 * Description  : Plan geometry helpers shared by the router, the guidance and the
 *                views: bearings (0° = north, clockwise; local frame x = east,
 *                y = north), cardinal names, angles and polyline lengths.
 * ==========================================================================
 */

/** Cardinal names for bearings (0° = north, clockwise). */
const CARDINALS = ['Nord', 'Nord-Est', 'Est', 'Sud-Est', 'Sud', 'Sud-Ouest', 'Ouest', 'Nord-Ouest'];

/**
 * bearingToCardinal
 * -----------------
 * @param {number} bearing – Degrees, 0 = north, clockwise.
 * @returns {string} French cardinal / intercardinal name.
 */
export function bearingToCardinal(bearing) {
  const normalised = ((bearing % 360) + 360) % 360;
  return CARDINALS[Math.round(normalised / 45) % 8];
}

/**
 * bearingOf
 * ---------
 * @returns {number} Bearing in degrees from (x0, y0) to (x1, y1); local
 *                   frame: x = east, y = north.
 */
export function bearingOf(x0, y0, x1, y1) {
  return ((Math.atan2(x1 - x0, y1 - y0) * 180) / Math.PI + 360) % 360;
}


/** @returns {number} Absolute angle between two bearings, 0–180°. */
export function angleBetween(a, b) {
  const d = Math.abs(((b - a) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

/** @returns {number} Length of a [[x, y], …] polyline in metres. */
export function polylineLength(points) {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return length;
}
