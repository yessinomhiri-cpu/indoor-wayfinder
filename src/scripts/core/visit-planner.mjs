/**
 * ==========================================================================
 * Module       : core/visit-planner.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Visit of several places (2 to 6) in the shortest order:
 *                - visitStops(): the places chosen, checked (known, not the
 *                  start, each once, VISIT_LIMITS.min to max);
 *                - costMatrix(): the walking costs between the start and
 *                  the stops, one Dijkstra per point stopped at the last
 *                  place it reaches (Router.distancesTo). The costs are
 *                  directed: A → B is not B → A (the rooms walked out of are
 *                  not the same). One row at a time, with a pause between
 *                  two searches so the page keeps drawing;
 *                - bestOrder(): every order tried (6! = 720 at most), the
 *                  cheapest kept, the way back to the start counted or not;
 *                - planVisit() / reorderVisit(): the plan, and the same plan
 *                  with or without the way back, without searching again;
 *                - VisitTour: the stops one after the other while the user
 *                  walks the visit (the destination is always the current
 *                  stop).
 * ==========================================================================
 */

/** How many places a visit takes. */
export const VISIT_LIMITS = Object.freeze({ min: 2, max: 6 });

/** Passages, not places to visit. */
const PASSAGE_KINDS = new Set(['stairs', 'lift']);

/** @returns {boolean} True for a place that can be a stop of a visit. */
export function isVisitable(place) {
  return Boolean(place) && !PASSAGE_KINDS.has(place.kind) && place.kind !== 'exit';
}

/**
 * visitStops
 * ----------
 * @param {import('./building.mjs').BuildingMap} buildingMap
 * @param {string[]} ids – Place ids, in the order chosen.
 * @param {Object} [options]
 * @param {string|null} [options.startId] – The start place: never a stop.
 * @returns {{stops:Object[], reason:string|null}} The places kept (unknown,
 *          repeated, passages and the start left out) and why they cannot
 *          make a visit, or null.
 */
export function visitStops(buildingMap, ids, { startId = null } = {}) {
  const stops = [];
  for (const id of ids || []) {
    const place = buildingMap.getPlace(id);
    if (!isVisitable(place) || place.id === startId || stops.includes(place)) continue;
    stops.push(place);
  }
  let reason = null;
  if (stops.length < VISIT_LIMITS.min) reason = `Choisissez au moins ${VISIT_LIMITS.min} lieux à visiter (autres que le départ)`;
  else if (stops.length > VISIT_LIMITS.max) reason = `Une visite compte ${VISIT_LIMITS.max} lieux au plus`;
  return { stops, reason };
}

/**
 * costMatrix
 * ----------
 * Point 0 is the start, points 1…k the stops: cost[i][j] is the walking
 * cost from point i to point j (NaN: no way). The way back to the start
 * (cost[i][0]) is measured only when the start is a place.
 *
 * @param {import('./router.mjs').Router} router
 * @param {string|Object} start – Start place id, or {level, x, y}.
 * @param {string[]} stopIds
 * @param {Object} [options]
 * @param {Function|null} [options.pause] – Awaited before each search (the
 *        page draws the progress).
 * @param {Function|null} [options.onProgress] – (searchesDone, searches).
 * @returns {Promise<number[][]>}
 */
export async function costMatrix(router, start, stopIds, { pause = null, onProgress = null } = {}) {
  const ids = [typeof start === 'string' ? start : null, ...stopIds];
  const size = ids.length;
  const cost = Array.from({ length: size }, () => new Array(size).fill(NaN));
  for (let i = 0; i < size; i++) {
    if (pause) await pause();
    const row = router.distancesTo(i === 0 ? start : ids[i], ids.filter((id, j) => id && j !== i));
    for (let j = 0; j < size; j++) {
      if (j === i) cost[i][j] = 0;
      else if (ids[j] && row.has(ids[j])) cost[i][j] = row.get(ids[j]);
    }
    if (onProgress) onProgress(i + 1, size);
  }
  return cost;
}

/**
 * bestOrder
 * ---------
 * Every order of the stops, depth first, a branch dropped as soon as it
 * costs as much as the best order found. The order chosen by the user is
 * tried first, so it stays when no other is shorter.
 *
 * @param {number[][]} cost – costMatrix().
 * @param {Object} [options]
 * @param {boolean} [options.returnToStart=false] – The way back counts.
 * @returns {{order:number[], legs:number[], total:number}|null} The stops
 *          (1…k) in visiting order, the cost of each leg (then the way
 *          back), the sum; null when no order joins them all.
 */
export function bestOrder(cost, { returnToStart = false } = {}) {
  const k = cost.length - 1;
  if (k < 1) return null;
  const used = new Array(k + 1).fill(false);
  const order = [];
  let best = null;
  const extend = (from, total) => {
    if (best && total >= best.total) return;
    if (order.length === k) {
      const sum = total + (returnToStart ? cost[from][0] : 0);
      if (Number.isFinite(sum) && (!best || sum < best.total)) best = { order: [...order], total: sum };
      return;
    }
    for (let next = 1; next <= k; next++) {
      const leg = cost[from][next];
      if (used[next] || !Number.isFinite(leg)) continue;
      used[next] = true;
      order.push(next);
      extend(next, total + leg);
      order.pop();
      used[next] = false;
    }
  };
  extend(0, 0);
  if (!best) return null;
  const legs = best.order.map((stop, i) => cost[i ? best.order[i - 1] : 0][stop]);
  if (returnToStart) legs.push(cost[best.order[k - 1]][0]);
  return { order: best.order, legs, total: best.total };
}

/** « A », « A et B », « A, B et C ». */
function namesText(places) {
  const names = places.map((place) => place.name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}` : names[0] || '';
}

/**
 * planVisit
 * ---------
 * @param {import('./router.mjs').Router} router – Its strategy and access
 *        states are the visit's (stairs avoided, closed doors…).
 * @param {Object} request
 * @param {string|Object} request.start – Start place id, or {level, x, y}.
 * @param {string[]} request.stops – Place ids chosen (2 to 6).
 * @param {boolean} [request.returnToStart=false] – Back to a start place.
 * @param {Object} [options] – pause, onProgress (see costMatrix()).
 * @returns {Promise<Object>} { found: false, reason } or the plan: { found,
 *          start: {id, name, level}|null, stops (places, in visiting order),
 *          legs, total, returnToStart, canReturn, chosen, cost } — chosen and
 *          cost (the stops as chosen and their matrix) let reorderVisit()
 *          change the way back without searching again.
 */
export async function planVisit(router, { start, stops: ids, returnToStart = false }, options = {}) {
  const buildingMap = router.buildingMap;
  const startPlace = typeof start === 'string' ? buildingMap.getPlace(start) : null;
  const point = start && typeof start === 'object' && Number.isFinite(start.x) ? start : null;
  if (!startPlace && !point) return { found: false, reason: 'Départ inconnu : scannez d’abord le QR code le plus proche' };
  const { stops, reason } = visitStops(buildingMap, ids, { startId: startPlace ? startPlace.id : null });
  if (reason) return { found: false, reason };
  const closed = stops.filter((place) => router.access && router.access.isPlaceClosed(place.id));
  if (closed.length) return { found: false, reason: `${namesText(closed)} ${closed.length > 1 ? 'sont fermés' : 'est fermé'} pour le moment` };
  const cost = await costMatrix(router, startPlace ? startPlace.id : point, stops.map((place) => place.id), options);
  const unreachable = stops.filter((place, i) => !Number.isFinite(cost[0][i + 1]));
  if (unreachable.length) {
    return { found: false, reason: `${namesText(unreachable)} : aucun chemin depuis votre départ avec ces réglages` };
  }
  const base = {
    found: true,
    start: startPlace ? { id: startPlace.id, name: startPlace.name, level: startPlace.level } : null,
    canReturn: Boolean(startPlace),
    chosen: Object.freeze([...stops]),
    cost
  };
  return reorderVisit(base, { returnToStart });
}

/**
 * reorderVisit
 * ------------
 * The best order of a plan's stops again, from the costs already measured
 * (« Revenir au départ » switched on or off).
 *
 * @param {Object} plan – planVisit() result (found).
 * @param {Object} [options]
 * @param {boolean} [options.returnToStart=false] – Ignored when the start
 *        is not a place (no way back measured).
 * @returns {Object} A new plan (see planVisit()).
 */
export function reorderVisit(plan, { returnToStart = false } = {}) {
  const back = Boolean(returnToStart && plan.canReturn);
  const best = bestOrder(plan.cost, { returnToStart: back });
  if (!best) return { found: false, reason: 'Aucun ordre ne relie tous ces lieux avec ces réglages' };
  return Object.freeze({
    found: true,
    start: plan.start,
    canReturn: plan.canReturn,
    chosen: plan.chosen,
    cost: plan.cost,
    returnToStart: back,
    stops: Object.freeze(best.order.map((index) => plan.chosen[index - 1])),
    legs: Object.freeze(best.legs),
    total: best.total
  });
}

/**
 * visitMinutes
 * ------------
 * @param {number} cost – Walking cost in metres.
 * @param {number} walkingSpeed – Metres per second.
 * @returns {number} Whole minutes, at least 1.
 */
export function visitMinutes(cost, walkingSpeed) {
  return Math.max(1, Math.round(cost / walkingSpeed / 60));
}

/**
 * VisitTour
 * ---------
 * The stops of a planned visit, one after the other (then the way back to
 * the start when asked): the destination is always the current stop, and
 * reaching it moves on to the next one.
 */
export class VisitTour {
  /** @param {Object} plan – planVisit() / reorderVisit() result (found). */
  constructor(plan) {
    if (!plan || !plan.found || !plan.stops || !plan.stops.length) throw new TypeError('VisitTour: a plan found is needed');
    const stops = plan.stops.map((place) => Object.freeze({ id: place.id, name: place.name, level: place.level, back: false }));
    if (plan.returnToStart && plan.start) stops.push(Object.freeze({ ...plan.start, back: true }));
    /** @type {ReadonlyArray<{id:string, name:string, level:number, back:boolean}>} */
    this.stops = Object.freeze(stops);
    /** Places to visit (the way back not counted). */
    this.placeCount = plan.stops.length;
    this.index = 0;
  }

  /** @returns {Object|null} The stop walked to, null once the visit is over. */
  get current() { return this.stops[this.index] || null; }

  /** @returns {boolean} True once every stop is reached. */
  get done() { return this.index >= this.stops.length; }

  /** @returns {boolean} True when `placeId` is the stop walked to. */
  isCurrent(placeId) {
    const current = this.current;
    return Boolean(current && placeId && current.id === placeId);
  }

  /**
   * advance
   * -------
   * @returns {Object|null} The next stop, null when the visit is over.
   */
  advance() {
    if (this.index < this.stops.length) this.index++;
    return this.current;
  }

  /** @returns {string} « Visite 2/4 », « Visite · retour », « Visite terminée ». */
  get label() {
    const current = this.current;
    if (!current) return 'Visite terminée';
    return current.back ? 'Visite · retour' : `Visite ${this.index + 1}/${this.placeCount}`;
  }

  /** @returns {string} « Ensuite : B → C → retour (Accueil) », or '' at the last stop. */
  get nextText() {
    const after = this.stops.slice(this.index + 1).map((stop) => (stop.back ? `retour (${stop.name})` : stop.name));
    return after.length ? `Ensuite : ${after.join(' → ')}` : '';
  }
}
