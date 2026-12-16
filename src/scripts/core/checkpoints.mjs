/**
 * ==========================================================================
 * Module       : core/checkpoints.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-15
 * Version      : 5.0.0 (the cards along a route in order, the route told by its landmarks)
 * Description  : QR checkpoints. Indoors the QR codes stay the reference for
 *                the position (design notebook §8): a QR card scanned on the
 *                way sets the position exactly, whatever the drift of the
 *                AR tracking or of the step counter.
 *                - checkpointPlaces: the places where a QR card is posted,
 *                  the `qrCodes` list of building.json when there is one,
 *                  else the official places (the 15 cards of the design
 *                  notebook's test plan);
 *                - checkpointsAlong: the cards on a route, in the order
 *                  they are passed;
 *                - nextCheckpoint: the first card along the route ahead,
 *                  shown on the route card, in the camera mode and on the
 *                  phone (« Prochain QR : Escalier B, 25 m »);
 *                - CheckpointTrack: the cards of one route found once, then
 *                  the next one for every position of the guidance (the
 *                  camera mode asks ≈ 5 times per second);
 *                - nextQrText: that line;
 *                - routeOutline / outlineText: the route told by its
 *                  landmarks, « Accueil → Escalier A → Local A2-05 »
 *                  (week 3 of the project).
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
 *          ahead: its place, walking metres to it (stairs not counted, as
 *          in the route's distance), metres off the route.
 */
export function nextCheckpoint(path, s, places, options = {}) {
  if (!path || !path.valid || !Number.isFinite(s)) return null;
  return new CheckpointTrack(path, places, options).next(s);
}

/**
 * CheckpointTrack
 * ---------------
 * The QR cards of one route, found once (15 projections on the route);
 * then, for every position of the guidance, the next one — a lookup.
 */
export class CheckpointTrack {
  /**
   * @param {import('../guidance/route-path.mjs').RoutePath} path – The route.
   * @param {Object[]} places – checkpointPlaces().
   * @param {Object} [options] – radius, minAhead and exclude, as nextCheckpoint().
   */
  constructor(path, places, { radius = CHECKPOINT_RADIUS, minAhead = CHECKPOINT_MIN_AHEAD, exclude = [] } = {}) {
    this.path = path && path.valid ? path : null;
    this.minAhead = minAhead;
    /** @type {{place:Object, s:number, off:number}[]} checkpointsAlong() */
    this.cards = this.path ? checkpointsAlong(this.path, places, { radius, exclude }) : [];
    /** Where the user was last located (m along the route). */
    this.s = 0;
  }

  /**
   * locate
   * ------
   * @param {{level:number, x:number, y:number}|null} point – Where the user
   *        is, on the route or near it (step counter, AR tracking).
   * @returns {number} Metres along the route. The last one guides the next
   *          search: no jump between the two arms of a hairpin.
   */
  locate(point) {
    if (!this.path || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return this.s;
    this.s = this.path.project(point.level, point.x, point.y, this.s);
    return this.s;
  }

  /**
   * next
   * ----
   * @param {number} [s=this.s] – Metres along the route.
   * @returns {{place:Object, ahead:number, off:number}|null} The first card
   *          at least minAhead metres on; ahead in walking metres (stairs
   *          not counted, as in the route's distance).
   */
  next(s = this.s) {
    if (!this.path || !Number.isFinite(s)) return null;
    const card = this.cards.find((candidate) => candidate.s - s >= this.minAhead);
    if (!card) return null;
    return { place: card.place, ahead: Math.max(0, this.path.walked(card.s) - this.path.walked(s)), off: card.off };
  }
}

/**
 * checkpointsAlong
 * ----------------
 * @param {import('../guidance/route-path.mjs').RoutePath} path – The route.
 * @param {Object[]} places – checkpointPlaces().
 * @param {Object} [options]
 * @param {number} [options.radius=CHECKPOINT_RADIUS] – Metres off the route at most.
 * @param {string[]} [options.exclude] – Place ids left out.
 * @returns {{place:Object, s:number, off:number}[]} The cards on the route
 *          (on a floor it goes to, near enough), in the order they are
 *          passed: s metres along it, off metres beside it.
 */
export function checkpointsAlong(path, places, { radius = CHECKPOINT_RADIUS, exclude = [] } = {}) {
  if (!path || !path.valid) return [];
  const skipped = new Set(exclude);
  const cards = [];
  for (const place of places || []) {
    if (skipped.has(place.id)) continue;
    const s = path.project(place.level, place.x, place.y);
    const point = path.at(s);
    if (!point || point.level !== place.level) continue; // the route never goes to that floor
    const off = Math.hypot(point.x - place.x, point.y - place.y);
    if (off <= radius) cards.push({ place, s, off });
  }
  return cards.sort((a, b) => a.s - b.s);
}

/**
 * routeOutline
 * ------------
 * The route told by its landmarks: the start, the QR cards passed in
 * order, the destination — what a visitor checks on the way (« Accueil →
 * Escalier A → Local A2-05 »). A name is never repeated twice in a row.
 *
 * @param {import('../guidance/route-path.mjs').RoutePath} path – The route.
 * @param {Object[]} places – checkpointPlaces().
 * @param {Object} ends
 * @param {string} ends.start – Name of the start.
 * @param {string} ends.destination – Name of the destination.
 * @param {string[]} [ends.exclude] – Ids of the start and destination
 *        places (their own cards are the ends already).
 * @param {number} [ends.from=0] – Metres along the route: cards before are
 *        behind the user (a route from a tracked point leaves out the card
 *        just passed).
 * @returns {string[]} The names, start first and destination last.
 */
export function routeOutline(path, places, { start, destination, exclude = [], from = 0 }) {
  const names = [];
  const add = (name) => {
    if (name && names[names.length - 1] !== name) names.push(name);
  };
  add(start);
  for (const card of checkpointsAlong(path, places, { exclude })) {
    if (card.s >= from) add(card.place.name);
  }
  add(destination);
  return names;
}

/**
 * outlineText
 * -----------
 * @param {string[]} names – routeOutline().
 * @returns {string} « Accueil → Escalier A → Local A2-05 » ('' under two names).
 */
export function outlineText(names) {
  return Array.isArray(names) && names.length >= 2 ? names.join(' → ') : '';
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

/** What to do with the next card, said on the phone. */
export const QR_HINT = 'scannez-le pour vous recaler';

/**
 * nextQrText
 * ----------
 * @param {{name:string, ahead:number}|null} facts – checkpointFacts().
 * @param {Object} [options]
 * @param {boolean|string} [options.hint=true] – What to do with the card:
 *        true « scannez-le pour vous recaler » (the phone), a text of its
 *        own (the camera mode reads it by itself), false none (the route
 *        card keeps the short line).
 * @returns {string} « Prochain QR : Escalier B, dans 25 m » ('' when none).
 */
export function nextQrText(facts, { hint = true } = {}) {
  if (!facts || !facts.name || !Number.isFinite(facts.ahead)) return '';
  const line = `Prochain QR : ${facts.name}, dans ${Math.max(0, Math.round(facts.ahead))} m`;
  const advice = hint === true ? QR_HINT : hint;
  return advice ? `${line} — ${advice}` : line;
}
