/**
 * ==========================================================================
 * Module       : guidance/stair-route.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : The route as a person really walks it round the stairs. The
 *                router's legs meet at the staircase's point on the plan,
 *                which is beside the steps or behind them (1 to 7 m from the
 *                first one at SUP'COM). Someone walking with a phone needs
 *                the real ones: joinStairs() leads each leg to the first
 *                step of the flights the 3D view draws, starts the next one
 *                off the last step, and adds the floors crossed between two
 *                flights. These ways keep off the steps themselves, and off
 *                the opening they come up through, which the plan counts as
 *                floor. Where the plan leaves the stair hall solid, the
 *                router's leg is kept and joined to the step in a straight
 *                line: the real hall is open there.
 *                Each search of the router is a step of a generator: the
 *                walk runs one per frame while the figure stands still.
 *                No DOM, no Three.js: tested in Node; used by
 *                render/immersive/immersive-view.mjs.
 * ==========================================================================
 */

import { climbPath, insideStairwell } from '../core/stairwells.mjs';

const SNAP = 4;       // the floor nearest to a step is looked for this far (m)…
const BESIDE = 2.5;   // …and used when it is at most this far from it
const SAME = 1.5;     // a way found starts and ends this near to where it was asked
const HALL = 10;      // a stair hall the plan leaves solid is not wider than this
const AROUND = 20;    // going round a staircase is not longer than this
const OFF_STEP = 1.2; // the plan often leaves this much solid round a step
const PACE = 0.6;     // one comes to the first step from in front, and leaves the last one forward
const CORNER = 1;     // a cell this near the end of a way is only a kink of the line…

const apart = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);
const lengthOf = (points) => points.reduce((sum, point, i) => (i ? sum + apart(points[i - 1], point) : 0), 0);
const totalOf = (legs) => legs.reduce((sum, leg) => sum + leg.length, 0);

/** The point one pace beyond b, coming from a. */
function paceBeyond(a, b) {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return [b.x + ((b.x - a.x) / length) * PACE, b.y + ((b.y - a.y) / length) * PACE];
}

/**
 * flightsBetween
 * --------------
 * @param {Object[]} stairwells – BuildingMap.stairwells.
 * @param {string} connectorId – The staircase.
 * @param {number} from – Floor left.
 * @param {number} to – Floor reached.
 * @returns {{level:number, first:number[], last:number[], before:number[], after:number[]}[]|null}
 *          One entry per floor climbed, in the walking order: the floor its
 *          flights start from, their first and last steps [x, y], and the
 *          points one pace before and after them; null when the plan does
 *          not draw them all.
 */
export function flightsBetween(stairwells, connectorId, from, to) {
  const flights = [];
  const dir = Math.sign(to - from);
  for (let level = from; level !== to; level += dir) {
    const lower = Math.min(level, level + dir);
    const well = stairwells.find((one) => one.connector.id === connectorId && one.level === lower);
    if (!well) return null;
    const climb = climbPath(well, dir > 0);
    const [first, second] = climb;
    const last = climb[climb.length - 1];
    flights.push({
      level,
      first: [first.x, first.y],
      last: [last.x, last.y],
      before: paceBeyond(second, first),
      after: paceBeyond(climb[climb.length - 2], last)
    });
  }
  return flights;
}

/** …left out where the straight line stays on the floor (`step`: the end that may stand off it). */
function withoutKink(buildingMap, level, step, points) {
  const [first, second] = points;
  if (points.length < 2 || apart(step, first) > CORNER) return points;
  const steps = Math.ceil(apart(step, second) / 0.15);
  for (let k = 1; k <= steps; k++) {
    const at = [step[0] + ((second[0] - step[0]) * k) / steps, step[1] + ((second[1] - step[1]) * k) / steps];
    if (apart(at, step) > OFF_STEP && !buildingMap.walkClass(level, buildingMap.cellIndex(at[0], at[1]))) return points;
  }
  return points.slice(1);
}

/**
 * stairCells
 * ----------
 * @param {import('../core/building.mjs').BuildingMap} buildingMap
 * @param {string} connectorId – A staircase.
 * @param {number} level
 * @returns {{level:number, cells:Uint8Array}} Its cells on that floor: the
 *          steps going up from it, the opening for those coming up to it.
 */
export function stairCells(buildingMap, connectorId, level) {
  const cells = new Uint8Array(buildingMap.cellsPerFloor);
  for (const well of buildingMap.stairwells) {
    if (well.connector.id !== connectorId || (well.level !== level && well.level !== level - 1)) continue;
    const reach = Math.ceil((well.length + well.width) / 2 / buildingMap.res);
    for (let row = -reach; row <= reach; row++) {
      for (let col = -reach; col <= reach; col++) {
        const cell = buildingMap.cellIndex(well.centre[0] + col * buildingMap.res, well.centre[1] + row * buildingMap.res);
        if (cell >= 0 && insideStairwell(well, ...buildingMap.cellCentre(cell), -0.1)) cells[cell] = 1;
      }
    }
  }
  return { level, cells };
}

/** A way that keeps off the staircase, else (none, or far too long) the way as the plan has it. */
function* roundStairs(search, avoid, longest) {
  const round = search(avoid);
  yield;
  if (round && round.length <= longest) return round;
  const plain = search(null);
  yield;
  return plain || round;
}

/**
 * The way on one floor from a point to the first step of a flight, both
 * included (the router's points are the centres of cells); null when there
 * is none. Searched from the step: the router then starts at the nearest
 * floor linked to the rest, instead of looking everywhere for a step the
 * plan leaves apart.
 */
function wayToStep({ router, buildingMap }, level, from, { first: step, before }, avoid) {
  const route = router.findRoute({ level, x: before[0], y: before[1], maxSnap: SNAP }, { level, x: from[0], y: from[1], maxSnap: SNAP }, { avoid });
  if (!route.found) return null;
  if (!route.legs.length) return { points: [from, step], length: apart(from, step) }; // the same place
  if (route.legs.length > 1) return null; // by another floor
  const back = route.legs[0].points;
  if (apart(back[back.length - 1], from) > SAME || apart(back[0], step) > BESIDE) return null;
  const way = withoutKink(buildingMap, level, step, back).slice().reverse();
  const points = [from, ...withoutKink(buildingMap, level, from, way), step];
  return { points, length: lengthOf(points) };
}

/** The legs from the last step of a flight to the destination, starting on it; null when they are not the way on. */
function legsFromStep({ router, buildingMap, destinationId }, level, { last: step, after }, planned, avoid) {
  const route = router.findRoute({ level, x: after[0], y: after[1], maxSnap: SNAP }, destinationId, { avoid });
  if (!route.found || !route.legs.length || route.legs.length > planned.length) return null;
  const [leg, ...others] = route.legs;
  const end = (legs) => legs[legs.length - 1].points.at(-1);
  if (leg.level !== level || apart(leg.points[0], step) > BESIDE || apart(end(route.legs), end(planned)) > SAME) return null;
  const points = [step, ...withoutKink(buildingMap, level, step, leg.points)];
  const legs = [{ ...leg, points, length: lengthOf(points) }, ...others];
  return { legs, length: totalOf(legs) };
}

/** A leg joined to a step in a straight line, through a hall the plan leaves solid. */
function throughHall(leg, points) {
  const length = lengthOf(points);
  return length - leg.length <= HALL ? { ...leg, points, length } : null;
}

/**
 * joinStairs
 * ----------
 * @generator Yields after each search of the router; returns the route.
 * @param {Object} route – Router result.
 * @param {Object} options
 * @param {import('../core/building.mjs').BuildingMap} options.buildingMap
 * @param {import('../core/router.mjs').Router} options.router
 * @param {string} options.destinationId
 * @param {Function} [options.from] – () → {level, x, y}: where the user
 *        stands, asked at the first step; the first leg then starts there.
 * @returns {Object} The same route when it takes no stairs (or none the plan
 *          draws), else a copy whose legs meet at the real steps. A leg with
 *          `landing` only crosses a floor between two flights.
 */
export function* joinStairs(route, { buildingMap, router, destinationId, from = () => null }) {
  if (!route || !route.found || !route.legs) return route;
  const plan = { buildingMap, router, destinationId };
  const legs = route.legs.map((leg) => ({ ...leg }));
  const here = from();
  let joined = false;
  for (let i = 0; i + 1 < legs.length; i++) {
    const leg = legs[i];
    const next = legs[i + 1];
    const flights = leg.exit && leg.exit.kind === 'stairs'
      ? flightsBetween(buildingMap.stairwells, leg.exit.id, leg.level, next.level)
      : null;
    if (!flights) continue;

    const cellsOn = (level) => stairCells(buildingMap, leg.exit.id, level);
    const start = i === 0 && here && here.level === leg.level ? [here.x, here.y] : leg.points[0];
    const way = yield* roundStairs((avoid) => wayToStep(plan, leg.level, start, flights[0], avoid), cellsOn(leg.level), leg.length + AROUND);
    const toStairs = way ? { ...leg, ...way } : throughHall(leg, [...leg.points, flights[0].first]);
    if (toStairs) {
      legs[i] = toStairs;
      joined = true;
    }

    const top = flights[flights.length - 1];
    const planned = legs.slice(i + 1);
    const onward = yield* roundStairs((avoid) => legsFromStep(plan, next.level, top, planned, avoid), cellsOn(next.level), totalOf(planned) + AROUND);
    if (onward) legs.splice(i + 1, legs.length, ...onward.legs);
    const offStairs = onward ? null : throughHall(next, [top.last, ...next.points]);
    if (offStairs) legs[i + 1] = offStairs;
    joined ||= Boolean(onward || offStairs);

    // The floors between two flights: from the last step of one to the first of the next
    for (let k = 0; k + 1 < flights.length; k++) {
      const { level, first } = flights[k + 1];
      const { last } = flights[k];
      const across = { points: [last, first], length: apart(last, first) };
      const landing = (yield* roundStairs((avoid) => wayToStep(plan, level, last, flights[k + 1], avoid), cellsOn(level), across.length + AROUND)) || across;
      legs.splice(++i, 0, { level, ...landing, exit: leg.exit, landing: true });
      joined = true;
    }
  }
  return joined ? { ...route, legs, distance: totalOf(legs) } : route;
}
