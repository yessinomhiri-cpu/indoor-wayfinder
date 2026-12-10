/**
 * ==========================================================================
 * Module       : guidance/ar-guide.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.6.0
 * Description  : The guidance arrow shared by the phone (drawn in its WebXR
 *                session with WebGPU) and the PC (drawn in the 3D walk):
 *                  - guideSteps / stepProgress: the route's steps (turns,
 *                    stairs or lift, arrival) and how many are reached;
 *                  - routeAhead / lookAhead: the next metres of the route
 *                    and the point the arrow aims at;
 *                  - arrowPose: the arrow 1.4 m in front of the eyes,
 *                    turned toward that point;
 *                  - phoneGuide: what the PC sends to the phone (the route
 *                    ahead in the phone's AR coordinates, the steps);
 *                  - guideInstances: the phone's arrow, floor chevrons and
 *                    destination pin for one frame;
 *                  - ARROW_MESH / CHEVRON_MESH: the shapes, the same on both.
 *                Ground frames: the plan (x east, y north) and the phone's
 *                AR ground (x right, y = −z of the AR space, i.e. ahead at
 *                the start). Bearings in degrees, clockwise from +y.
 *                Pure maths, tested in Node.
 * ==========================================================================
 */

const DEG = Math.PI / 180;

export const GUIDE = Object.freeze({
  AHEAD: 12,          // metres of route sent to the phone
  EVERY: 1,           // one point (and one floor chevron) per metre
  LOOKAHEAD: 2.5,     // the arrow aims this far along the route
  ARROW_AHEAD: 1.4,   // the arrow floats this far in front of the eyes…
  ARROW_DROP: 0.45,   // …and this much below them
  TURN_MIN: 35,       // a bend of the route sharper than this is a step
  REACHED: 0.8,       // a step counts as reached this close before it
  BACK_TURN: 100      // the target behind more than this: « faites demi-tour »
});

export const COLORS = Object.freeze({
  route: [0.0, 0.82, 1.0],
  back: [1.0, 0.62, 0.12],
  goal: [0.22, 0.9, 0.45]
});

function bearingOf(ax, ay, bx, by) {
  return ((Math.atan2(bx - ax, by - ay) / DEG) + 360) % 360;
}

/** Signed difference b − a in (−180, 180] (positive: to the right). */
export function turnBetween(a, b) {
  const d = ((b - a) % 360 + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

/**
 * guideSteps
 * ----------
 * @param {import('./route-path.mjs').RoutePath} path
 * @returns {{s:number, x:number, y:number, level:number, kind:string, angle?:number}[]}
 *   Turns (kind 'left' / 'right'), stairs or lift, then the arrival, by s.
 */
export function guideSteps(path) {
  const steps = [];
  if (!path || !path.valid) return steps;
  const { points, cumulative } = path;
  let skipUntil = -Infinity;
  for (let i = 1; i + 1 < points.length; i++) {
    const p = points[i];
    const s = cumulative[i];
    if (points[i - 1].connector && points[i - 1].leg !== p.leg) { skipUntil = s + 2; continue; } // end of the stairs
    if (p.connector && points[i + 1].leg !== p.leg) {
      steps.push({ s, x: p.x, y: p.y, level: p.level, kind: p.connector.kind === 'lift' ? 'lift' : 'stairs' });
      skipUntil = cumulative[i + 1] + 2;
      continue;
    }
    if (s < skipUntil || s < 1 || path.length - s < 1) continue;
    const a = path.at(s - 2);
    const b = path.at(s + 2);
    if (a.level !== p.level || b.level !== p.level || a.connector || b.connector) continue;
    if (Math.hypot(p.x - a.x, p.y - a.y) < 0.5 || Math.hypot(b.x - p.x, b.y - p.y) < 0.5) continue;
    const angle = turnBetween(bearingOf(a.x, a.y, p.x, p.y), bearingOf(p.x, p.y, b.x, b.y));
    if (Math.abs(angle) < GUIDE.TURN_MIN) continue;
    steps.push({ s, x: p.x, y: p.y, level: p.level, kind: angle > 0 ? 'right' : 'left', angle: Math.round(angle) });
    skipUntil = s + 3;   // one bend drawn over several plan points is one step
  }
  const end = points[points.length - 1];
  steps.push({ s: path.length, x: end.x, y: end.y, level: end.level, kind: 'arrive' });
  return steps;
}

const stepCache = new WeakMap();

/** guideSteps, computed once per path (the walk asks every frame). */
export function stepsOf(path) {
  if (!path) return [];
  let steps = stepCache.get(path);
  if (!steps) { steps = guideSteps(path); stepCache.set(path, steps); }
  return steps;
}

/**
 * @param {Object[]} steps – guideSteps().
 * @param {number} s – Walked distance along the path.
 * @param {boolean} arrived – The walk says the destination is reached.
 * @returns {{done:number, total:number, next:Object|null, toNext:number}}
 */
export function stepProgress(steps, s, arrived = false) {
  let done = 0;
  while (done < steps.length && (steps[done].kind === 'arrive' ? arrived : steps[done].s <= s + GUIDE.REACHED)) done++;
  const next = steps[done] || null;
  return { done, total: steps.length, next, toNext: next ? Math.max(0, next.s - s) : 0 };
}

/**
 * routeAhead
 * ----------
 * @returns {number[][]} Plan points [x, y] every `every` metres from s, on
 *   the walker's floor only (stops at stairs / a lift), at most `distance` m.
 */
export function routeAhead(path, s, distance = GUIDE.AHEAD, every = GUIDE.EVERY) {
  const out = [];
  if (!path || !path.valid) return out;
  const here = path.at(s);
  for (let d = 0; d <= distance + 1e-6; d += every) {
    const at = Math.min(path.length, s + d);
    const p = path.at(at);
    if (p.level !== here.level || p.connector) break;
    out.push([p.x, p.y]);
    if (at >= path.length) break;
  }
  return out;
}

/**
 * lookAhead
 * ---------
 * @param {number[][]} points – A polyline in a ground frame.
 * @param {number[]} here – [x, y] in the same frame.
 * @returns {number[]|null} The point `distance` m further along the polyline
 *   than the point of it nearest `here` (its end when shorter).
 */
export function lookAhead(points, here, distance = GUIDE.LOOKAHEAD) {
  if (!points || !points.length) return null;
  if (points.length === 1) return [...points[0]];
  let best = Infinity;
  let index = 0;
  let foot = points[0];
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((here[0] - ax) * dx + (here[1] - ay) * dy) / len2)) : 0;
    const fx = ax + dx * t;
    const fy = ay + dy * t;
    const d2 = (here[0] - fx) ** 2 + (here[1] - fy) ** 2;
    if (d2 < best - 1e-9) { best = d2; index = i; foot = [fx, fy]; }
  }
  let [x, y] = foot;
  let left = distance;
  for (let i = index; i + 1 < points.length; i++) {
    const [bx, by] = points[i + 1];
    const seg = Math.hypot(bx - x, by - y);
    if (seg >= left) return [x + ((bx - x) * left) / (seg || 1), y + ((by - y) * left) / (seg || 1)];
    left -= seg;
    x = bx;
    y = by;
  }
  return [x, y];
}

/**
 * arrowPose
 * ---------
 * @param {number[]} eye – [x, y] of the eyes on the ground frame.
 * @param {number} heading – Where the eyes look (deg).
 * @param {number[]|null} target – lookAhead() point.
 * @returns {{at:number[], bearing:number, turn:number}} Where the arrow
 *   floats (in front of the eyes), the bearing it points to, and the turn
 *   from the eyes' heading to it (positive: to the right).
 */
export function arrowPose(eye, heading, target, ahead = GUIDE.ARROW_AHEAD) {
  const h = heading * DEG;
  const at = [eye[0] + Math.sin(h) * ahead, eye[1] + Math.cos(h) * ahead];
  let bearing = heading;
  if (target) {
    // Target nearer than the arrow (the last metres): aim from the eyes, or
    // the arrow, floating past it, would point back at the user
    const from = Math.hypot(target[0] - eye[0], target[1] - eye[1]) > ahead + 0.5 ? at : eye;
    if (Math.hypot(target[0] - from[0], target[1] - from[1]) > 0.05) bearing = bearingOf(from[0], from[1], target[0], target[1]);
  }
  return { at, bearing, turn: turnBetween(heading, bearing) };
}

const round2 = ([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100];

/**
 * phoneGuide
 * ----------
 * What the PC sends to the phone with each status: the route ahead and the
 * destination in the phone's AR ground frame (so the phone draws them at
 * its own frame rate, turning with it), and the steps reached.
 * @param {{toArGround: Function}} calibration – PhoneCalibration.
 * @param {import('./route-path.mjs').RoutePath} path
 * @param {number} s – Walked distance along the path.
 * @param {boolean} arrived
 * @param {number} [from=0] – Where the phone started on the path: a step
 *   within a metre of it (turning out of the start doorway) is not counted.
 */
export function phoneGuide(calibration, path, s, arrived = false, from = 0) {
  if (!calibration || !path || !path.valid) return null;
  const steps = stepsOf(path).filter((step) => step.kind === 'arrive' || step.s > from + 1);
  const progress = stepProgress(steps, s, arrived);
  const here = path.at(s);
  const end = path.at(path.length);
  return {
    path: routeAhead(path, s).map(([x, y]) => round2(calibration.toArGround(x, y))),
    goal: end.level === here.level ? round2(calibration.toArGround(end.x, end.y)) : null,
    step: {
      done: progress.done,
      total: progress.total,
      next: progress.next ? progress.next.kind : null,
      toNext: Math.round(progress.toNext)
    },
    arrived: Boolean(arrived)
  };
}

/**
 * guideInstances
 * --------------
 * The phone's AR drawing for one frame, in its AR space (x, y up, z).
 * @param {Object} options
 * @param {number[]} options.eye – Viewer position [x, y, z] (AR space).
 * @param {number} options.heading – Viewer heading on the AR ground (deg).
 * @param {number} options.floorY – Floor height (hit test).
 * @param {Object|null} options.guide – Last phoneGuide() received.
 * @param {number} [options.time=0] – Seconds (pin animation).
 * @returns {{mesh:string, x:number, y:number, z:number, yaw:number, pitch:number, scale:number, color:number[]}[]}
 *   yaw / pitch in radians (the meshes point to −z), color [r, g, b, a].
 */
export function guideInstances({ eye, heading, floorY, guide, time = 0 }) {
  const out = [];
  if (!guide) return out;
  const here = [eye[0], -eye[2]];
  const points = guide.path || [];
  // Floor chevrons along the route, fading with the distance
  for (let i = 0; i + 1 < points.length; i++) {
    const [px, py] = points[i];
    const d = Math.hypot(px - here[0], py - here[1]);
    if (d < 0.6) continue;  // under the feet
    const bearing = bearingOf(px, py, points[i + 1][0], points[i + 1][1]);
    const alpha = Math.max(0.2, Math.min(0.85, 1 - d / GUIDE.AHEAD));
    out.push({ mesh: 'chevron', x: px, y: floorY + 0.02, z: -py, yaw: -bearing * DEG, pitch: 0, scale: 1, color: [...COLORS.route, alpha] });
  }
  // The arrow in front of the eyes, toward the route a few metres ahead
  if (!guide.arrived && points.length >= 2) {
    const pose = arrowPose(here, heading, lookAhead(points, here));
    const back = Math.abs(pose.turn) > GUIDE.BACK_TURN;
    out.push({ mesh: 'arrow', x: pose.at[0], y: eye[1] - GUIDE.ARROW_DROP, z: -pose.at[1], yaw: -pose.bearing * DEG, pitch: 0, scale: 1, color: [...(back ? COLORS.back : COLORS.route), 0.95] });
  }
  // Destination pin: a green arrow pointing down, turning and bobbing
  if (guide.goal) {
    const [gx, gy] = guide.goal;
    out.push({ mesh: 'arrow', x: gx, y: floorY + 1.15 + 0.08 * Math.sin(time * 3), z: -gy, yaw: time * 1.5, pitch: -Math.PI / 2, scale: guide.arrived ? 1.5 : 1.1, color: [...COLORS.goal, 0.95] });
  }
  return out;
}

/** Extruded flat shape (outline in x, z; pointing −z) as [x, y, z, shade] + indices. */
function extrude(outline, triangles, thickness) {
  const vertices = [];
  const indices = [];
  const half = thickness / 2;
  const n = outline.length;
  for (const [x, z] of outline) vertices.push(x, half, z, 1);      // top
  for (const [x, z] of outline) vertices.push(x, -half, z, 0.55);  // bottom
  for (const [a, b, c] of triangles) indices.push(a, b, c, n + a, n + c, n + b);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const base = vertices.length / 4;
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[j];
    vertices.push(x0, half, z0, 0.78, x1, half, z1, 0.78, x1, -half, z1, 0.78, x0, -half, z0, 0.78);
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

/** The guidance arrow: 0.7 m long, pointing −z (ahead). */
export const ARROW_MESH = extrude(
  [[0, -0.36], [0.24, -0.04], [0.09, -0.04], [0.09, 0.34], [-0.09, 0.34], [-0.09, -0.04], [-0.24, -0.04]],
  [[0, 6, 1], [2, 5, 4], [2, 4, 3]],
  0.07
);

/** A floor chevron « ^ », 0.5 m wide, pointing −z. */
export const CHEVRON_MESH = extrude(
  [[0, -0.2], [0.26, 0.06], [0.26, 0.16], [0, -0.1], [-0.26, 0.16], [-0.26, 0.06]],
  [[0, 5, 3], [0, 3, 1], [1, 3, 2], [5, 4, 3]],
  0.01
);
