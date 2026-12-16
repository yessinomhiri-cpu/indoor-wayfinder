/**
 * ==========================================================================
 * Module       : guidance/route-path.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-15
 * Version      : 5.0.0 (walking metres, as the route's distance counts them; projection with a hint: no jump between the arms of a hairpin)
 * Description  : A route as ONE continuous path in 3D: the walking legs of
 *                every floor joined by the stair / lift segments between
 *                floors. A distance s along it gives the plan position,
 *                the height, the floor, the leg and whether one is on stairs
 *                or in a lift. Used by the first-person walk (camera), the
 *                guide runner and the camera / AR guidance. Pure logic (no
 *                Three.js), tested in Node.
 * ==========================================================================
 */

/** Height of the walking surface above a floor's base (interior slab). */
export const WALK_SURFACE = 0.15;

export class RoutePath {
  /**
   * @param {Object} route – Router result (found, legs[]).
   * @param {number} floorHeight – Metres between levels.
   */
  constructor(route, floorHeight) {
    this.floorHeight = floorHeight;
    /** @type {{x:number,y:number,h:number,level:number,leg:number,connector:Object|null}[]} */
    this.points = [];
    this.legs = route && route.found ? route.legs : [];
    this.legs.forEach((leg, legIndex) => {
      const h = leg.level * floorHeight + WALK_SURFACE;
      for (const [x, y] of leg.points) {
        this.points.push({ x, y, h, level: leg.level, leg: legIndex, connector: null });
      }
    });
    // Connector segments: last point of leg i → first point of leg i+1 (stairs / lift)
    for (let i = 0; i + 1 < this.points.length; i++) {
      if (this.points[i].leg !== this.points[i + 1].leg) this.points[i].connector = this.legs[this.points[i].leg].exit || { kind: 'stairs' };
    }
    this.cumulative = [0];
    /** Walking metres on the floors only, as the router's distance counts them. */
    this.walking = [0];
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      // Stairs count as walking distance; a lift ride as a few metres
      const flat = Math.hypot(b.x - a.x, b.y - a.y);
      const rise = Math.abs(b.h - a.h);
      const length = a.connector ? Math.max(flat, a.connector.kind === 'lift' ? 4 : rise * 2) : flat;
      this.cumulative.push(this.cumulative[i - 1] + length);
      this.walking.push(this.walking[i - 1] + (a.connector ? 0 : flat));
    }
  }

  /** @returns {number} Total length (m). */
  get length() {
    return this.cumulative[this.cumulative.length - 1] || 0;
  }

  /**
   * walked
   * ------
   * The distances shown to the user (route card, « m restants ») are the
   * router's: the floor legs only, the stairs and lifts not counted. Along
   * this path they count, so the walk paces its climb.
   *
   * @param {number} s – Distance along the path (m).
   * @returns {number} Walking metres from the start to s, as the route's
   *          distance counts them.
   */
  walked(s) {
    if (this.points.length < 2) return 0;
    const { i, t } = this.#segment(s);
    const next = Math.min(i + 1, this.walking.length - 1);
    return this.walking[i] + (this.walking[next] - this.walking[i]) * t;
  }

  /** @returns {boolean} True when the route has at least two points. */
  get valid() {
    return this.points.length >= 2 && this.length > 0;
  }

  #segment(s) {
    const c = this.cumulative;
    const clamped = Math.max(0, Math.min(this.length, s));
    let lo = 0;
    let hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= clamped) lo = mid; else hi = mid;
    }
    const span = c[hi] - c[lo] || 1;
    return { i: lo, t: (clamped - c[lo]) / span, s: clamped };
  }

  /**
   * at
   * --
   * @param {number} s – Distance along the path (m).
   * @returns {{x, y, h, level, leg, legS, connector, bearing}} Position, height,
   *   floor (the arrival floor once past the middle of stairs), leg index and
   *   distance along that leg, connector (stairs / lift) when on one.
   */
  at(s) {
    if (!this.points.length) return null;
    if (this.points.length === 1) return { ...this.points[0], legS: 0, connector: null, bearing: 0 };
    const { i, t } = this.#segment(s);
    const a = this.points[i];
    const b = this.points[Math.min(i + 1, this.points.length - 1)];
    const onConnector = Boolean(a.connector) && a.leg !== b.leg;
    const level = onConnector && t > 0.5 ? b.level : a.level;
    const leg = onConnector && t > 0.5 ? b.leg : a.leg;
    // Distance along the current leg (for the turn-by-turn follower)
    const legStart = this.points.findIndex((p) => p.leg === leg);
    let legS = 0;
    if (!onConnector) {
      for (let k = legStart; k < i; k++) legS += Math.hypot(this.points[k + 1].x - this.points[k].x, this.points[k + 1].y - this.points[k].y);
      legS += Math.hypot(b.x - a.x, b.y - a.y) * t;
    }
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      h: a.h + (b.h - a.h) * t,
      level,
      leg,
      legS,
      connector: onConnector ? a.connector : null,
      bearing: this.bearingAt(s)
    };
  }

  /**
   * bearingAt
   * ---------
   * @returns {number} Walking direction at s (deg, 0 = north, clockwise),
   *   looking a little ahead; on stairs / in a lift, the last walking one.
   */
  bearingAt(s, ahead = 1.5) {
    const from = this.#flat(s);
    let to = this.#flat(s + ahead);
    if (Math.hypot(to.x - from.x, to.y - from.y) < 0.05) {
      const back = this.#flat(Math.max(0, s - ahead));
      if (Math.hypot(from.x - back.x, from.y - back.y) >= 0.05) return bearing(back, from);
      to = this.#flat(s + ahead * 4);
      if (Math.hypot(to.x - from.x, to.y - from.y) < 0.05) return 0;
    }
    return bearing(from, to);
  }

  #flat(s) {
    const { i, t } = this.#segment(s);
    const a = this.points[i];
    const b = this.points[Math.min(i + 1, this.points.length - 1)];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /** @returns {number} Distance along the path of the point nearest (x, y) on a floor. */
  project(level, x, y, near = null) {
    let best = 0;
    let bestScore = Infinity;
    let found = false;
    for (let i = 0; i + 1 < this.points.length; i++) {
      const a = this.points[i];
      const b = this.points[i + 1];
      if (a.level !== level && b.level !== level) continue;
      // With a hint (the walker's last position on the route): only nearby
      // segments, so a hairpin round a thin wall end never makes it jump arms
      if (near !== null && (this.cumulative[i + 1] < near - 4 || this.cumulative[i] > near + 8)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const span = dx * dx + dy * dy;
      const t = span ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / span)) : 0;
      const distance = Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
      const along = this.cumulative[i] + (this.cumulative[i + 1] - this.cumulative[i]) * t;
      // Small preference for continuity: going back along the route costs a little
      const score = near === null ? distance : distance + Math.max(0, near - along) * 0.1;
      if (score < bestScore) {
        bestScore = score;
        best = along;
        found = true;
      }
    }
    return found || near === null ? best : this.project(level, x, y);
  }
}

function bearing(a, b) {
  return ((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360;
}
