/**
 * ==========================================================================
 * Module       : core/stairwells.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-03
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (a staircase is entered by the end the walls leave open)
 * Description  : Stairwells and lift shafts from the plan data (any
 *                building): the tread lines of the plan around each stairs
 *                connector give the stairwell's footprint (an oriented box:
 *                the long side is the flight); a wide footprint is a U-shaped
 *                staircase (two flights side by side and a landing), a narrow
 *                one a straight flight. Used to
 *                  - keep stair halls and lift shafts out of the room regions
 *                    (no furniture there, no "room" around the stairs);
 *                  - build the 3D flights (render/building/stairs.mjs);
 *                  - walk up and down them in the 3D visit (climbPath).
 *                No DOM, no Three.js: tested in Node.
 * ==========================================================================
 */

const CLUSTER = 6;          // tread lines within 6 m of the connector
const U_WIDTH = 2.4;        // a U needs room for two flights side by side
const LANDING = 1.3;        // depth of the half-landing of a U-shaped staircase
const STEP_OFF = 0.35;      // the walker steps off the last tread this far
const CLOSED = 0.5;         // an end is closed when walls cross more than half of it

/** Tread segments of a floor within CLUSTER metres of (x, y). */
function treadsNear(floor, x, y) {
  const segments = [];
  for (const part of (floor && floor.stairs) || []) {
    for (let i = 0; i + 3 < part.length; i += 2) {
      const s = [part[i], part[i + 1], part[i + 2], part[i + 3]];
      if (Math.hypot((s[0] + s[2]) / 2 - x, (s[1] + s[3]) / 2 - y) < CLUSTER && Math.hypot(s[2] - s[0], s[3] - s[1]) > 0.05) segments.push(s);
    }
  }
  return segments;
}

/**
 * Oriented box of a set of segments: main direction from the doubled-angle
 * mean of the segments (weighted by length); the long side of the box is the
 * flight. @returns {{centre, axis, across, length, width}|null}
 */
function boxOf(segments) {
  if (segments.length < 3) return null;
  let sx = 0;
  let sy = 0;
  for (const [x0, y0, x1, y1] of segments) {
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const length = Math.hypot(x1 - x0, y1 - y0);
    sx += Math.cos(2 * angle) * length;
    sy += Math.sin(2 * angle) * length;
  }
  const theta = Math.atan2(sy, sx) / 2;
  const t = [Math.cos(theta), Math.sin(theta)];
  const f = [-t[1], t[0]];
  let tMin = Infinity; let tMax = -Infinity; let fMin = Infinity; let fMax = -Infinity;
  for (const [x0, y0, x1, y1] of segments) {
    for (const [x, y] of [[x0, y0], [x1, y1]]) {
      const pt = x * t[0] + y * t[1];
      const pf = x * f[0] + y * f[1];
      tMin = Math.min(tMin, pt); tMax = Math.max(tMax, pt);
      fMin = Math.min(fMin, pf); fMax = Math.max(fMax, pf);
    }
  }
  const tc = (tMin + tMax) / 2;
  const fc = (fMin + fMax) / 2;
  const centre = [t[0] * tc + f[0] * fc, t[1] * tc + f[1] * fc];
  const alongT = tMax - tMin >= fMax - fMin;
  const axis = alongT ? t : f;
  const across = alongT ? f : t;
  return {
    centre,
    axis,
    across: [-axis[1], axis[0]],
    length: Math.max(tMax - tMin, fMax - fMin),
    width: Math.min(tMax - tMin, fMax - fMin)
  };
}

/** Distance from (x, y) to the segment [x0, y0, x1, y1]. */
function distanceToSegment(x, y, [x0, y0, x1, y1]) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const span = dx * dx + dy * dy;
  const t = span ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / span)) : 0;
  return Math.hypot(x0 + dx * t - x, y0 + dy * t - y);
}

/**
 * True when a wall of the plan runs down the middle of the footprint (the
 * wall between the two flights of a U-shaped staircase).
 */
function hasMiddleWall(floor, box) {
  const segments = [];
  for (const part of (floor && floor.walls) || []) {
    for (let i = 0; i + 3 < part.length; i += 2) {
      const s = [part[i], part[i + 1], part[i + 2], part[i + 3]];
      if (distanceToSegment(box.centre[0], box.centre[1], s) < box.length) segments.push(s);
    }
  }
  let hits = 0;
  const samples = 16;
  for (let k = 0; k < samples; k++) {
    const a = (k / (samples - 1) - 0.5) * box.length * 0.7;
    const x = box.centre[0] + box.axis[0] * a;
    const y = box.centre[1] + box.axis[1] * a;
    if (segments.some((s) => distanceToSegment(x, y, s) < 0.25)) hits++;
  }
  return hits >= samples * 0.4;
}

/** True when the segments p–q and s = [x0, y0, x1, y1] cross or touch. */
function crosses(p, q, [x0, y0, x1, y1]) {
  const side = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return side(...p, ...q, x0, y0) * side(...p, ...q, x1, y1) <= 0
    && side(x0, y0, x1, y1, ...p) * side(x0, y0, x1, y1, ...q) <= 0;
}

/**
 * True when the floor's walls close an end of the footprint: nobody comes to
 * the stairs, or leaves them, on that side.
 *
 * @param {Object} floor
 * @param {Object} box – Footprint (boxOf).
 * @param {number} sign – −1: the end the axis starts from; 1: the other one.
 */
function endClosed(floor, box, sign) {
  const walls = [];
  for (const part of (floor && floor.walls) || []) {
    for (let i = 0; i + 3 < part.length; i += 2) {
      const s = [part[i], part[i + 1], part[i + 2], part[i + 3]];
      if (distanceToSegment(box.centre[0], box.centre[1], s) < box.length + box.width) walls.push(s);
    }
  }
  const samples = 16;
  let hits = 0;
  for (let k = 0; k < samples; k++) {
    // From one pace in front of the end to its first treads, all along it
    const c = ((k + 0.5) / samples - 0.5) * box.width * 0.9;
    const at = (a) => [box.centre[0] + box.axis[0] * a + box.across[0] * c, box.centre[1] + box.axis[1] * a + box.across[1] * c];
    const from = at(sign * (box.length / 2 + 0.6));
    const to = at(sign * (box.length / 2 - 0.5));
    if (walls.some((s) => crosses(from, to, s))) hits++;
  }
  return hits > samples * CLOSED;
}

/**
 * findStairwells
 * --------------
 * One stairwell per stairs connector and pair of consecutive floors it links.
 * The flights start and end where the walls of both floors leave the
 * staircase open; when that does not tell the two ends apart, they rise from
 * the end nearer the connector point (where the plans put the stairs' label).
 *
 * @param {import('./building.mjs').BuildingMap} buildingMap
 * @returns {Object[]} { id, connector, level (lower floor), centre, axis (up the
 *   first flight), across, length, width, u (two flights), bottom, top, rise }
 */
export function findStairwells(buildingMap) {
  const stairwells = [];
  for (const connector of buildingMap.connectors || []) {
    if (connector.kind !== 'stairs') continue;
    const levels = [...connector.levels].sort((a, b) => a - b);
    for (let i = 0; i + 1 < levels.length; i++) {
      const lower = levels[i];
      const upper = levels[i + 1];
      if (upper - lower !== 1) continue;
      let floor = buildingMap.getFloor(lower);
      let box = boxOf(treadsNear(floor, connector.x, connector.y));
      if (!box) {
        floor = buildingMap.getFloor(upper);
        box = boxOf(treadsNear(floor, connector.x, connector.y));
      }
      if (!box || box.length < 2) continue;
      const half = box.length / 2;
      // U-shaped (two flights and a landing) when a wall runs down its middle
      const u = box.width >= U_WIDTH && hasMiddleWall(floor, box);
      // The foot of the first flight must open onto walkable floor of the
      // lower floor, and neither it nor the last step may face a wall: try
      // both ends (and, for a U, both halves), preferring the end nearer the
      // connector point
      const walkable = (x, y) => {
        const cell = buildingMap.cellIndex(x, y);
        return cell >= 0 && buildingMap.walkClass(lower, cell) > 0;
      };
      const closed = [lower, upper].map((level) => [-1, 1].map((end) => endClosed(buildingMap.getFloor(level), box, end)));
      const options = [];
      for (const sign of [1, -1]) {
        const foot = sign > 0 ? 0 : 1;         // the end of the box the first flight starts from
        const exit = u ? foot : 1 - foot;      // a U comes back to the same end
        const walled = (closed[0][foot] ? 100 : 0) + (closed[1][exit] ? 100 : 0);
        const axis = [box.axis[0] * sign, box.axis[1] * sign];
        const bottom = [box.centre[0] - axis[0] * half, box.centre[1] - axis[1] * half];
        for (const side of u ? [1, -1] : [1]) {
          // first flight on the −across half
          const across = [-axis[1] * side, axis[0] * side];
          const c = u ? -box.width / 4 : 0;
          const approach = [bottom[0] - axis[0] * 0.6 + across[0] * c, bottom[1] - axis[1] * 0.6 + across[1] * c];
          const score = (walkable(approach[0], approach[1]) ? 0 : 100) + walled + Math.hypot(bottom[0] - connector.x, bottom[1] - connector.y);
          options.push({ axis, across, bottom, score });
        }
      }
      options.sort((a, b) => a.score - b.score);
      const { axis, across, bottom } = options[0];
      stairwells.push({
        id: `${connector.id}:${lower}`,
        connector,
        level: lower,
        centre: box.centre,
        axis,
        across,
        length: box.length,
        width: box.width,
        u,
        bottom,
        top: [box.centre[0] + axis[0] * half, box.centre[1] + axis[1] * half],
        rise: buildingMap.floorHeight
      });
    }
  }
  return stairwells;
}

/** Bounding boxes of the lift shafts of a floor ({minX, minY, maxX, maxY}). */
export function liftShafts(floor) {
  return ((floor && floor.lifts) || []).map((part) => {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (let i = 0; i + 1 < part.length; i += 2) {
      minX = Math.min(minX, part[i]); maxX = Math.max(maxX, part[i]);
      minY = Math.min(minY, part[i + 1]); maxY = Math.max(maxY, part[i + 1]);
    }
    return { minX, minY, maxX, maxY };
  });
}

/** True when (x, y) is inside the stairwell's footprint grown by `margin`. */
export function insideStairwell(stairwell, x, y, margin = 0) {
  const dx = x - stairwell.centre[0];
  const dy = y - stairwell.centre[1];
  const along = dx * stairwell.axis[0] + dy * stairwell.axis[1];
  const across = dx * stairwell.across[0] + dy * stairwell.across[1];
  return Math.abs(along) <= stairwell.length / 2 + margin && Math.abs(across) <= stairwell.width / 2 + margin;
}

/**
 * Flights of a stairwell, for the 3D model: each flight is a strip from
 * `from` to `to` (plan points on its centre line), `width` wide, rising from
 * `h0` to `h1` above the lower floor; plus the landing of a U.
 */
export function flightsOf(stairwell) {
  const { axis, across, bottom, top, width, length, rise } = stairwell;
  const at = (base, a, c) => [base[0] + axis[0] * a + across[0] * c, base[1] + axis[1] * a + across[1] * c];
  if (!stairwell.u) {
    return { flights: [{ from: bottom, to: top, width: Math.min(width, 2.4), h0: 0, h1: rise }], landing: null };
  }
  const run = length - LANDING;
  const half = width / 2;
  return {
    flights: [
      { from: at(bottom, 0, -half / 2), to: at(bottom, run, -half / 2), width: half - 0.1, h0: 0, h1: rise / 2 },
      { from: at(bottom, run, half / 2), to: at(bottom, 0, half / 2), width: half - 0.1, h0: rise / 2, h1: rise }
    ],
    landing: { from: at(bottom, run, 0), to: at(top, 0, 0), width, h: rise / 2 }
  };
}

/**
 * climbPath
 * ---------
 * The walker's way up (or down) a stairwell between its two floors: plan
 * points with the height above the lower floor, ending one step off the
 * last tread on the other floor.
 *
 * @param {Object} stairwell
 * @param {boolean} up – true: lower → upper floor.
 * @returns {{x:number, y:number, h:number}[]}
 */
export function climbPath(stairwell, up) {
  const { axis, flights } = { axis: stairwell.axis, flights: flightsOf(stairwell).flights };
  const points = [];
  const push = ([x, y], h) => points.push({ x, y, h });
  const before = (point, d) => [point[0] - axis[0] * d, point[1] - axis[1] * d];
  if (flights.length === 1) {
    const [f] = flights;
    push(f.from, 0);
    push(f.to, f.h1);
    push(before(f.to, -STEP_OFF), f.h1);
  } else {
    const [a, b] = flights;
    push(a.from, 0);
    push(a.to, a.h1);
    push(before(a.to, -LANDING / 2), a.h1);   // across the landing
    push(before(b.from, -LANDING / 2), a.h1);
    push(b.from, b.h0);
    push(b.to, b.h1);
    push(before(b.to, STEP_OFF), b.h1);
  }
  return up ? points : points.reverse();
}
