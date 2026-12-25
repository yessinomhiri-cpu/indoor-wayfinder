/**
 * ==========================================================================
 * Module       : guidance/figure-view.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : The figure that walks on the PC with the linked phone, seen
 *                from outside:
 *                - standOnStairs(): where it stands on a staircase. The
 *                  phone's height says which step (a phone measures it well,
 *                  and the real steps are never quite where the plan draws
 *                  them); on the landing, its place says how far across;
 *                - FigureCamera: the camera that shows it, always at the
 *                  same distance behind, eased. Whatever comes between them
 *                  (a wall, a door just gone through, the slab of a floor, a
 *                  flight of stairs) is cut away by the near plane: the
 *                  figure never leaves the screen. The camera looks level,
 *                  so that this cut stands upright like the walls; the
 *                  picture is shifted down instead, as architects do.
 *                Plan coordinates (x east, y north), heights in metres. No
 *                DOM, no Three.js: tested in Node; used by
 *                render/immersive/immersive-view.mjs.
 * ==========================================================================
 */

import { insideStairwell, flightsOf } from '../core/stairwells.mjs';
import { WALK_SURFACE } from './route-path.mjs';

const CLIMB_FROM = 0.25;        // on the steps once this far (m) from both floors…
const CLIMB_TO = 0.1;           // …and until this near one of them
const REACH = 0.3;              // within this of the staircase to step on it
const CLEARLY = 0.6;            // this far from both floors one is on a staircase for sure:…
const REACH_FAR = 4;            // …the nearest, whatever the drift or the plan's accuracy
const ON_LANDING = 0.1;         // the landing: its height ± this
const OFF_WALL = 0.35;          // the figure's distance to the staircase's walls
const HALF_RISER = 0.085;       // the feet: half-way between two treads

const NEAR = 0.08;              // near plane when nothing hides the figure
const BACK = 3.4;               // the camera: behind the figure…
const EYE = 2.3;                // …above its feet…
const SHOULDER = 0.7;           // …and over its right shoulder: the floor in front stays in sight
const SHIFT = 0.12;             // the picture shifted down (tangent of the angle)
const CLEAR = 0.25;             // the figure's own body, a leg behind it included, is never cut
const SAMPLE = 0.1;
const KNEES = 0.4;              // seen from here…
const HEAD = 1.7;               // …to here
const CEILING = 3;              // above a floor
const YAW_RATE = 3.2;           // easing (1/s)…
const YAW_MOST = 2.4;           // …turning at most this fast (rad/s)
const BASE_RATE = 6;
const BACK_RATE = 2.5;
const SIDE_RATE = 4;
const NEAR_RATE = 6;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const ease = (delta, rate) => Math.min(1, delta * rate);
const turnBetween = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Along the first flight: 0 at its foot, `length` at the wall behind the landing. */
const alongOf = (well, x, y) => (x - well.bottom[0]) * well.axis[0] + (y - well.bottom[1]) * well.axis[1];
/** Across the staircase, from its middle (the first flight on the negative side). */
const acrossOf = (well, x, y) => (x - well.centre[0]) * well.across[0] + (y - well.centre[1]) * well.across[1];

/** Where the landing begins along the first flight (its end without a landing). */
function landingStart(well) {
  const { landing } = flightsOf(well);
  return landing ? alongOf(well, landing.from[0], landing.from[1]) : well.length;
}

/** The point of the steps at height `above` the lower floor; on the landing, the nearest to (x, y). */
function stepPoint(well, x, y, above) {
  const { flights, landing } = flightsOf(well);
  if (landing && Math.abs(above - landing.h) < ON_LANDING) {
    const along = clamp(alongOf(well, x, y), landingStart(well), well.length - OFF_WALL);
    const across = clamp(acrossOf(well, x, y), OFF_WALL - well.width / 2, well.width / 2 - OFF_WALL);
    return {
      x: well.bottom[0] + well.axis[0] * along + well.across[0] * across,
      y: well.bottom[1] + well.axis[1] * along + well.across[1] * across,
      above: landing.h
    };
  }
  const { from, to, h0, h1 } = flights.find((flight) => above <= flight.h1) || flights[flights.length - 1];
  const k = clamp((above - h0) / (h1 - h0), 0, 1);
  return { x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k, above: Math.min(h1, above + HALF_RISER) };
}

/**
 * standOnStairs
 * -------------
 * @param {Object[]} stairwells – BuildingMap.stairwells.
 * @param {Object} pose – The phone on the plan.
 * @param {number} pose.x
 * @param {number} pose.y
 * @param {number} pose.level – The floor the figure is on.
 * @param {number} pose.height – `level × floorHeight` on a floor.
 * @param {boolean} [pose.climbing] – It was on the stairs just before.
 * @param {number} floorHeight
 * @returns {{x:number, y:number, rise:number, well:Object}|null} Where the
 *          figure stands, `rise` above the floor `level` (negative: below
 *          it), and the staircase; null when it is not on one.
 */
export function standOnStairs(stairwells, { x, y, level, height, climbing = false }, floorHeight) {
  if (!Number.isFinite(height)) return null;
  const edge = climbing ? CLIMB_TO : CLIMB_FROM;
  let nearest = null;
  for (const well of stairwells) {
    if (well.level !== level && well.level !== level - 1) continue;
    const above = height - well.level * floorHeight;
    const between = Math.min(above, well.rise - above); // to the nearer of its two floors
    if (between < edge) continue;
    const reach = climbing || between > CLEARLY ? REACH_FAR : REACH;
    const away = Math.hypot(
      Math.max(0, Math.abs(alongOf(well, x, y) - well.length / 2) - well.length / 2),
      Math.max(0, Math.abs(acrossOf(well, x, y)) - well.width / 2)
    );
    if (away <= reach && (!nearest || away < nearest.away)) nearest = { well, above, away };
  }
  if (!nearest) return null;
  const { well, above } = nearest;
  const step = stepPoint(well, x, y, above);
  return { x: step.x, y: step.y, rise: step.above + (well.level - level) * floorHeight, well };
}

/** Heights of the steps and of the landing at a point, above the staircase's lower floor (none beside them). */
export function stepsAt(well, x, y) {
  const { flights, landing } = flightsOf(well);
  const part = ({ from, to, width }) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    const k = ((x - from[0]) * dx + (y - from[1]) * dy) / (length * length);
    const off = Math.abs((x - from[0]) * dy - (y - from[1]) * dx) / length;
    return k >= 0 && k <= 1 && off <= width / 2 + 0.1 ? k : null;
  };
  const heights = [];
  for (const flight of flights) {
    const k = part(flight);
    if (k !== null) heights.push(flight.h0 + (flight.h1 - flight.h0) * k + HALF_RISER);
  }
  if (landing && part(landing) !== null) heights.push(landing.h);
  return heights;
}

export class FigureCamera {
  /**
   * @param {Object} options
   * @param {number} options.floorHeight
   * @param {Object[]} [options.stairwells] – BuildingMap.stairwells.
   */
  constructor({ floorHeight, stairwells = [] }) {
    this.floorHeight = floorHeight;
    this.stairwells = stairwells;
    this.reset();
  }

  /**
   * reset
   * -----
   * The next view is taken at once instead of gliding from the last one.
   * @param {Object} [options]
   * @param {number|null} [options.back] – Starts this near the figure and
   *        draws back (leaving its eyes).
   */
  reset({ back = null } = {}) {
    this.view = null;
    this.startBack = back;
  }

  /**
   * update
   * ------
   * @param {Object} figure
   * @param {number} figure.x
   * @param {number} figure.y
   * @param {number} figure.yaw – The walk camera's yaw (0 north, left positive).
   * @param {number} figure.base – Height of its feet.
   * @param {number} figure.level – Its floor.
   * @param {Object|null} [figure.stairs] – standOnStairs().
   * @param {number} figure.delta – Seconds since the last call.
   * @param {boolean} [figure.snap] – It stands still: no easing.
   * @param {Function} [figure.blocked] – (x, y, level, onStairs) → something
   *        solid there on that floor: a wall, a door, furniture; on the
   *        stairs, the walls only.
   * @returns {{eye:{x:number, y:number, h:number}, yaw:number, near:number, shift:number}}
   *          A level camera; `shift` moves its picture down (tangent).
   */
  update({ x, y, yaw, base, level, stairs = null, delta, snap = false, blocked = () => false }) {
    const aim = this.#aim(stairs, x, y, yaw);
    const view = (this.view ||= { yaw: aim, base, back: this.startBack ?? BACK, side: null, near: NEAR });
    const glide = (from, to, rate) => (snap || from === null ? to : from + (to - from) * ease(delta, rate));
    view.yaw = snap ? aim : view.yaw + clamp(turnBetween(view.yaw, aim) * ease(delta, YAW_RATE), -YAW_MOST * delta, YAW_MOST * delta);
    view.base = glide(view.base, base, BASE_RATE);
    view.back = glide(view.back, BACK, BACK_RATE);
    const fx = -Math.sin(view.yaw);
    const fy = Math.cos(view.yaw);
    const at = (back, side) => [x - fx * back + fy * side, y - fy * back - fx * side];
    // Over the shoulder when there is room beside the figure and just ahead
    const room = !stairs && [0, -1].every((back) => !blocked(...at(back, SHOULDER + 0.25), level, false));
    view.side = glide(view.side, room ? SHOULDER : 0, SIDE_RATE);

    // What hides the figure is cut at once; what no longer does comes back smoothly
    const floors = stairs ? [stairs.well.level, stairs.well.level + 1] : [level];
    let clear = CLEAR;
    while (clear < view.back) {
      const k = clear / view.back;
      const [px, py] = at(clear, view.side * k);
      if (this.#hides(px, py, base + KNEES + (EYE - KNEES) * k, base + HEAD + (EYE - HEAD) * k, floors, blocked)) break;
      clear += SAMPLE;
    }
    const near = Math.max(NEAR, view.back - clear);
    view.near = near > view.near ? near : glide(view.near, near, NEAR_RATE);
    const [ex, ey] = at(view.back, view.side);
    return { eye: { x: ex, y: ey, h: view.base + EYE }, yaw: view.yaw, near: view.near, shift: SHIFT };
  }

  /** Which way to look: with the figure; along a flight of stairs wherever the user looks. */
  #aim(stairs, x, y, yaw) {
    if (!stairs) return yaw;
    const { well } = stairs;
    if (well.u && alongOf(well, x, y) > landingStart(well)) return yaw;
    const sign = -Math.sin(yaw) * well.axis[0] + Math.cos(yaw) * well.axis[1] < 0 ? -1 : 1;
    return -Math.atan2(well.axis[0] * sign, well.axis[1] * sign);
  }

  /**
   * True when something at (x, y) comes between the camera and the figure,
   * seen there between two heights. `floors`: the one the figure is on, or
   * the two its staircase joins.
   */
  #hides(x, y, low, high, floors, blocked) {
    const heightOf = (level) => level * this.floorHeight + WALK_SURFACE;
    let inside = false;
    for (const well of this.stairwells) {
      if (!floors.includes(well.level) && !floors.includes(well.level + 1)) continue;
      if (!insideStairwell(well, x, y, -0.1)) continue;
      inside = true;
      const lower = heightOf(well.level);
      if (stepsAt(well, x, y).some((step) => lower + step > low)) return true;
      // The wall between the two flights
      if (well.u && Math.abs(acrossOf(well, x, y)) < 0.12 && alongOf(well, x, y) < landingStart(well) && lower + well.rise + 1 > low) return true;
    }
    // A staircase is open from floor to floor, between its walls
    if (inside) return floors.some((level) => high > heightOf(level) && low < heightOf(level) + CEILING && blocked(x, y, level, true));
    // Elsewhere the view must stay in the room of one floor
    return !floors.some((level) => low > heightOf(level) && high < heightOf(level) + CEILING && !blocked(x, y, level, false));
  }
}
