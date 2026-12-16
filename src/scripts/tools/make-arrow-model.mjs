/**
 * ==========================================================================
 * Module       : tools/make-arrow-model.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Version      : 5.0.0
 * Description  : Writes src/assets/models/arrow.gltf, the shape of the big
 *                guide arrow of the AR and camera modes, as a glTF 2.0 model
 *                (loaded by xr/arrow-model.mjs with three.js GLTFLoader).
 *                The arrow outline is extruded 7 cm with a rounded bevel,
 *                like the built-in arrow of xr/ar-session.mjs, then laid
 *                flat with its tip along +Z. Flat normals; the walls come
 *                first and the caps last, the top one before the underside:
 *                the arrow is drawn without depth test, so the visible top
 *                face must be painted after the walls.
 *                Any glTF 2.0 tool (Blender…) can redraw the model: the app
 *                takes the mesh named « guide-arrow » (else the first one)
 *                and keeps its own materials and animation.
 *                Run: node src/scripts/tools/make-arrow-model.mjs
 *                Pure functions, tested in Node (tests/arrow-model.test.mjs).
 * ==========================================================================
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The arrow outline (m): shaft 22 cm wide, head 54 cm, 64 cm long. */
export const ARROW_OUTLINE = Object.freeze([
  [-0.11, -0.3], [-0.11, 0.02], [-0.27, 0.02], [0, 0.34], [0.27, 0.02], [0.11, 0.02], [0.11, -0.3]
]);

/** Extrusion of the built-in arrow (xr/ar-session.mjs createGuideArrow). */
export const ARROW_EXTRUSION = Object.freeze({ depth: 0.07, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, lift: 0.035 });

/** Name of the mesh the app looks for. */
export const ARROW_MESH_NAME = 'guide-arrow';

/** Where the model is written (src/assets/models/arrow.gltf). */
export const ARROW_MODEL_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'models', 'arrow.gltf');

// ===========================================================================
// Outline helpers
// ===========================================================================

/**
 * signedArea
 * ----------
 * @param {number[][]} points – [x, y] outline.
 * @returns {number} > 0 counter-clockwise, < 0 clockwise.
 */
export function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    area += x0 * y1 - x1 * y0;
  }
  return area / 2;
}

/** True when p is inside the triangle abc or on its edges. */
function inTriangle(p, a, b, c) {
  const side = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  const d1 = side(a, b, p);
  const d2 = side(b, c, p);
  const d3 = side(c, a, p);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

/**
 * triangulate
 * -----------
 * Ear clipping of a simple outline (no holes): an ear is a convex corner
 * with no other outline point inside it or on its edges. An outline whose
 * edges cross is refused first (its « triangles » would overlap).
 *
 * @param {number[][]} points – [x, y] outline, either direction.
 * @returns {number[][]} Triangles as index triples, counter-clockwise.
 * @throws {Error} When the outline crosses itself or has no area.
 */
export function triangulate(points) {
  const area = signedArea(points);
  if (points.length < 3 || Math.abs(area) < 1e-12) throw new Error('triangulate: the outline has no area');
  if (crossesItself(points)) throw new Error('triangulate: the outline crosses itself');
  const ccw = area > 0;
  const order = points.map((_, i) => i);
  if (!ccw) order.reverse();
  const triangles = [];
  while (order.length > 3) {
    let clipped = false;
    for (let k = 0; k < order.length; k++) {
      const i0 = order[(k + order.length - 1) % order.length];
      const i1 = order[k];
      const i2 = order[(k + 1) % order.length];
      const [a, b, c] = [points[i0], points[i1], points[i2]];
      const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (turn <= 1e-12) continue; // reflex or flat corner
      if (order.some((j) => j !== i0 && j !== i1 && j !== i2 && inTriangle(points[j], a, b, c))) continue;
      triangles.push([i0, i1, i2]);
      order.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) throw new Error('triangulate: the outline crosses itself');
  }
  triangles.push(order.slice());
  return triangles;
}

/**
 * crossesItself
 * -------------
 * @param {number[][]} points – [x, y] outline.
 * @returns {boolean} True when two edges that do not share a corner cross.
 */
export function crossesItself(points) {
  const n = points.length;
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // neighbours share a corner
      const [a, b] = [points[i], points[(i + 1) % n]];
      const [c, d] = [points[j], points[(j + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

/**
 * offsetVectors
 * -------------
 * Per outline point, the move that pushes both of its edges 1 m outwards
 * (miter): the bevel grows the walls by bevelSize along it.
 *
 * @param {number[][]} points
 * @returns {number[][]} [dx, dy] per point.
 */
export function offsetVectors(points) {
  const ccw = signedArea(points) > 0;
  const normal = (from, to) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy) || 1;
    return ccw ? [dy / length, -dx / length] : [-dy / length, dx / length];
  };
  return points.map((point, i) => {
    const previous = points[(i + points.length - 1) % points.length];
    const next = points[(i + 1) % points.length];
    const [ax, ay] = normal(previous, point);
    const [bx, by] = normal(point, next);
    const k = 1 / Math.max(0.05, 1 + ax * bx + ay * by); // never infinite at a hairpin
    return [(ax + bx) * k, (ay + by) * k];
  });
}

// ===========================================================================
// The solid
// ===========================================================================

/**
 * arrowTriangles
 * --------------
 * The extruded, bevelled arrow, laid flat (outline y → model +Z, extrusion
 * → model −Y, lifted by `lift`): the frame of the built-in arrow after
 * rotateX(π/2) and its lift.
 *
 * @param {Object} [options]
 * @param {number[][]} [options.outline=ARROW_OUTLINE]
 * @param {Object} [options.extrusion=ARROW_EXTRUSION]
 * @returns {{positions:Float32Array, normals:Float32Array, count:number, caps:number}}
 *          Triangle list (3 vertices each), flat normals; `caps` vertices
 *          at the end are the two caps.
 */
export function arrowTriangles({ outline = ARROW_OUTLINE, extrusion = ARROW_EXTRUSION } = {}) {
  const { depth, bevelThickness, bevelSize, bevelSegments, lift } = extrusion;
  const offsets = offsetVectors(outline);
  // Rings of the outline from the top cap to the underside: [z, grow]
  const rings = [];
  for (let b = 0; b < bevelSegments; b++) {
    const t = b / bevelSegments;
    rings.push([-bevelThickness * Math.cos((t * Math.PI) / 2), bevelSize * Math.sin((t * Math.PI) / 2)]);
  }
  rings.push([0, bevelSize], [depth, bevelSize]);
  for (let b = bevelSegments - 1; b >= 0; b--) {
    const t = b / bevelSegments;
    rings.push([depth + bevelThickness * Math.cos((t * Math.PI) / 2), bevelSize * Math.sin((t * Math.PI) / 2)]);
  }
  // Shape space (x, y, z extruded) → model space: x, lift − z, y
  const point = (i, [z, grow]) => [
    outline[i][0] + offsets[i][0] * grow,
    lift - z,
    outline[i][1] + offsets[i][1] * grow
  ];

  const positions = [];
  const normals = [];
  const addTriangle = (a, b, c, outward) => {
    let n = cross(sub(b, a), sub(c, a));
    if (dot(n, outward) < 0) {
      [b, c] = [c, b];
      n = [-n[0], -n[1], -n[2]];
    }
    const length = Math.hypot(n[0], n[1], n[2]);
    if (length < 1e-12) return; // flat sliver: nothing to draw
    const unit = n.map((value) => value / length);
    for (const vertex of [a, b, c]) {
      positions.push(...vertex);
      normals.push(...unit);
    }
  };

  // Walls and bevels, ring after ring (drawn first)
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      const a = point(i, rings[r]);
      const b = point(j, rings[r]);
      const c = point(j, rings[r + 1]);
      const d = point(i, rings[r + 1]);
      // Outwards: away from the outline's inside, along the edge's normal
      const edgeOut = sideNormal(outline[i], outline[j], signedArea(outline) > 0);
      const slope = (rings[r][0] + rings[r + 1][0]) / 2 < depth / 2 ? 1 : -1; // bevel above: up, below: down
      const vertical = rings[r][1] !== rings[r + 1][1] ? slope : 0;
      const outward = [edgeOut[0], vertical, edgeOut[1]];
      addTriangle(a, b, c, outward);
      addTriangle(a, c, d, outward);
    }
  }
  const wallVertices = positions.length / 3;

  // Caps last: the top face (seen from above), then the underside
  const triangles = triangulate(outline);
  for (const [ring, outward] of [[rings[0], [0, 1, 0]], [rings[rings.length - 1], [0, -1, 0]]]) {
    for (const [i, j, k] of triangles) addTriangle(point(i, ring), point(j, ring), point(k, ring), outward);
  }
  const count = positions.length / 3;
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), count, caps: count - wallVertices };
}

function sideNormal(from, to, ccw) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy) || 1;
  return ccw ? [dy / length, -dx / length] : [-dy / length, dx / length];
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

// ===========================================================================
// glTF 2.0
// ===========================================================================

/**
 * arrowGltf
 * ---------
 * @param {{positions:Float32Array, normals:Float32Array, count:number}} mesh – arrowTriangles().
 * @returns {Object} A glTF 2.0 document (JSON), its buffer embedded in base64.
 */
export function arrowGltf(mesh) {
  const positionBytes = Buffer.from(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.byteLength);
  const normalBytes = Buffer.from(mesh.normals.buffer, mesh.normals.byteOffset, mesh.normals.byteLength);
  const data = Buffer.concat([positionBytes, normalBytes]);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], mesh.positions[i + axis]);
      max[axis] = Math.max(max[axis], mesh.positions[i + axis]);
    }
  }
  const round = (value) => Math.fround(value);
  return {
    asset: { version: '2.0', generator: 'Indoor Wayfinder tools/make-arrow-model.mjs' },
    scene: 0,
    scenes: [{ name: 'arrow', nodes: [0] }],
    nodes: [{ name: ARROW_MESH_NAME, mesh: 0 }],
    meshes: [{
      name: ARROW_MESH_NAME,
      primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: 0, mode: 4 }]
    }],
    // The app paints the arrow itself (colour of each guidance state): this
    // material is for other viewers only
    materials: [{
      name: 'guide-arrow-blue',
      pbrMetallicRoughness: { baseColorFactor: [0.102, 0.451, 0.91, 1], metallicFactor: 0.05, roughnessFactor: 0.35 },
      emissiveFactor: [0.043, 0.239, 0.569]
    }],
    buffers: [{ byteLength: data.length, uri: `data:application/octet-stream;base64,${data.toString('base64')}` }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionBytes.length, byteLength: normalBytes.length, target: 34962 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: mesh.count, type: 'VEC3', min: min.map(round), max: max.map(round) },
      { bufferView: 1, componentType: 5126, count: mesh.count, type: 'VEC3' }
    ]
  };
}

/**
 * writeArrowModel
 * ---------------
 * @param {string} [path=ARROW_MODEL_PATH]
 * @returns {{path:string, vertices:number, bytes:number}}
 */
export function writeArrowModel(path = ARROW_MODEL_PATH) {
  const mesh = arrowTriangles();
  const text = `${JSON.stringify(arrowGltf(mesh), null, 2)}\n`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return { path, vertices: mesh.count, bytes: Buffer.byteLength(text) };
}

// Run directly: write the model
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { path, vertices, bytes } = writeArrowModel();
  console.log(`arrow model: ${vertices} vertices, ${bytes} bytes → ${path}`);
}
