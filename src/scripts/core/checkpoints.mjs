/**
 * ==========================================================================
 * Module       : core/checkpoints.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : QR checkpoints. Indoors the QR codes stay the reference for
 *                the position (design notebook §8): a QR card scanned on the
 *                way sets the position exactly, whatever the drift of the
 *                AR tracking or of the step counter.
 *                - checkpointPlaces: the places where a QR card is posted,
 *                  the `qrCodes` list of building.json when there is one,
 *                  else the official places (the 15 cards of the design
 *                  notebook's test plan);
 *                - nextCheckpoint: the first card along the route ahead,
 *                  shown on the phone (« Prochain QR : Escalier B, 25 m »);
 *                - nextQrText: that line.
 *                Pure functions: tested in Node on the real building.
 * ==========================================================================
 */

/** A card this close to the route (m) is on the way. */
export const CHECKPOINT_RADIUS = 5;
/** A card closer than this along the route (m) is under the feet: not « next ». */
export const CHECKPOINT_MIN_AHEAD = 2;

/**
 * checkpointPlaces
 * ----------------
 * @param {import('./building.mjs').BuildingMap} buildingMap
 * @returns {Object[]} Places with a QR card (known places only, once each).
 */
export function checkpointPlaces(buildingMap) {
  if (!buildingMap) return [];
  const profile = buildingMap.profile || {};
  const candidates = Array.isArray(profile.qrCodes)
    ? profile.qrCodes.map((id) => buildingMap.getPlace(id))
    : buildingMap.getPlaces().filter((place) => place.official);
  const places = [];
  for (const place of candidates) if (place && !places.includes(place)) places.push(place);
  return places;
}

/**
 * nextCheckpoint
 * --------------
 * @param {import('../guidance/route-path.mjs').RoutePath} path – The route.
 * @param {number} s – Where the user is along it (m).
 * @param {Object[]} places – checkpointPlaces().
 * @param {Object} [options]
 * @param {number} [options.radius=CHECKPOINT_RADIUS]
 * @param {number} [options.minAhead=CHECKPOINT_MIN_AHEAD]
 * @param {string[]} [options.exclude] – Cards never offered: the one the
 *        user stands at (the route from it may pass it again 2 m on).
 * @returns {{place:Object, ahead:number, off:number}|null} The first card
 *          ahead: its place, metres along the route, metres off the route.
 */
export function nextCheckpoint(path, s, places, { radius = CHECKPOINT_RADIUS, minAhead = CHECKPOINT_MIN_AHEAD, exclude = [] } = {}) {
  if (!path || !path.valid || !Number.isFinite(s)) return null;
  const skipped = new Set(exclude);
  let best = null;
  for (const place of places || []) {
    if (skipped.has(place.id)) continue;
    const along = path.project(place.level, place.x, place.y);
    const point = path.at(along);
    if (!point || point.level !== place.level) continue; // the route never goes to that floor
    const off = Math.hypot(point.x - place.x, point.y - place.y);
    if (off > radius) continue;
    const ahead = along - s;
    if (ahead < minAhead) continue;
    if (!best || ahead < best.ahead) best = { place, ahead, off };
  }
  return best;
}

/**
 * checkpointFacts
 * ---------------
 * What travels to the phone in the guidance status.
 *
 * @param {{place:Object, ahead:number}|null} next – nextCheckpoint().
 * @returns {{name:string, ahead:number}|null}
 */
export function checkpointFacts(next) {
  return next ? { name: next.place.name, ahead: Math.round(next.ahead) } : null;
}

/**
 * nextQrText
 * ----------
 * @param {{name:string, ahead:number}|null} facts – checkpointFacts().
 * @returns {string} « Prochain QR : Escalier B, dans 25 m » ('' when none).
 */
export function nextQrText(facts) {
  if (!facts || !facts.name || !Number.isFinite(facts.ahead)) return '';
  return `Prochain QR : ${facts.name}, dans ${Math.max(0, Math.round(facts.ahead))} m — scannez-le pour vous recaler`;
}
