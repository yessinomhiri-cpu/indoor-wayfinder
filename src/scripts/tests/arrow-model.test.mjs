/**
 * ==========================================================================
 * Module       : tests/arrow-model.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Version      : 5.0.0
 * Description  : Node tests of the guide arrow model:
 *                - tools/make-arrow-model.mjs: the outline cut in
 *                  triangles, the bevel, a closed solid with outward flat
 *                  normals, the walls before the caps (drawn without depth
 *                  test), a valid glTF 2.0 document;
 *                - src/assets/models/arrow.gltf is the one the tool writes
 *                  today (run the tool after changing it);
 *                - xr/arrow-model.mjs: the size and direction checks, the
 *                  mesh taken from a model, loaded once, and the built-in
 *                  arrow kept on any failure (fake three.js objects).
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ARROW_OUTLINE, ARROW_EXTRUSION, ARROW_MESH_NAME, ARROW_MODEL_PATH,
  signedArea, triangulate, crossesItself, offsetVectors, arrowTriangles, arrowGltf
} from '../tools/make-arrow-model.mjs';
import { checkArrowBox, arrowShapeOf, ArrowShapeLoader, ARROW_MESH_NAME as RUNTIME_NAME, ARROW_MODEL_URL } from '../xr/arrow-model.mjs';

/** Area of a triangle of the outline. */
function triangleArea(points, [i, j, k]) {
  const [a, b, c] = [points[i], points[j], points[k]];
  return ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
}

// ===========================================================================
// The tool
// ===========================================================================

test('outline: cut in counter-clockwise triangles that cover it exactly, either direction', () => {
  const area = Math.abs(signedArea(ARROW_OUTLINE));
  assert.ok(Math.abs(area - (0.22 * 0.32 + 0.54 * 0.32 / 2)) < 1e-9, 'shaft + head');
  for (const outline of [ARROW_OUTLINE, [...ARROW_OUTLINE].reverse()]) {
    const triangles = triangulate(outline);
    assert.equal(triangles.length, outline.length - 2);
    assert.ok(triangles.every((triangle) => triangleArea(outline, triangle) > 0), 'counter-clockwise');
    const covered = triangles.reduce((sum, triangle) => sum + triangleArea(outline, triangle), 0);
    assert.ok(Math.abs(covered - area) < 1e-9, `covers ${covered} of ${area}`);
  }
  assert.throws(() => triangulate([[0, 0], [2, 2], [2, 0], [0, 3]]), /crosses itself/, 'a bow tie');
  assert.throws(() => triangulate([[0, 0], [1, 1], [1, 0], [0, 1]]), /no area/, 'a symmetric bow tie: no area at all');
  assert.throws(() => triangulate([[0, 0], [1, 1]]), /no area/);
  assert.equal(crossesItself(ARROW_OUTLINE), false);
  assert.equal(crossesItself([[0, 0], [2, 2], [2, 0], [0, 3]]), true);
});

test('bevel: every corner of the outline moves outwards, both of its edges pushed by 1', () => {
  const offsets = offsetVectors(ARROW_OUTLINE);
  // The shaft's bottom corners go down and out; the tip goes up
  assert.ok(offsets[0][0] < 0 && offsets[0][1] < 0);
  assert.ok(offsets[3][1] > 1, 'the sharp tip moves further');
  // Square: (±1, ±1) at each corner, whichever way it turns
  for (const square of [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 0], [0, 1], [1, 1], [1, 0]]]) {
    const moved = offsetVectors(square).map(([x, y]) => [Math.round(x * 1e9) / 1e9, Math.round(y * 1e9) / 1e9]);
    assert.deepEqual(moved.map(([x, y]) => [Math.sign(x), Math.sign(y)]), square.map(([x, y]) => [x ? 1 : -1, y ? 1 : -1]));
    assert.ok(moved.every(([x, y]) => Math.abs(Math.abs(x) - 1) < 1e-9 && Math.abs(Math.abs(y) - 1) < 1e-9));
  }
});

test('solid: closed, flat outward normals, the walls drawn before the caps and the top before the underside', () => {
  const mesh = arrowTriangles();
  const { depth, bevelThickness, bevelSegments, lift } = ARROW_EXTRUSION;
  const rings = 2 * bevelSegments + 2;
  const walls = ARROW_OUTLINE.length * (rings - 1) * 2 * 3;
  const caps = (ARROW_OUTLINE.length - 2) * 2 * 3;
  assert.equal(mesh.count, walls + caps);
  assert.equal(mesh.caps, caps);
  assert.equal(mesh.positions.length, mesh.count * 3);

  // Laid flat: 10 cm thick around the lift, tip along +Z
  const ys = [];
  const zs = [];
  for (let i = 0; i < mesh.positions.length; i += 3) { ys.push(mesh.positions[i + 1]); zs.push(mesh.positions[i + 2]); }
  assert.ok(Math.abs(Math.max(...ys) - (lift + bevelThickness)) < 1e-6);
  assert.ok(Math.abs(Math.min(...ys) - (lift - depth - bevelThickness)) < 1e-6);
  assert.ok(Math.max(...zs) > 0.34 && Math.min(...zs) < -0.3);

  // Unit normals, along the triangle's own normal, away from the arrow's middle
  const centre = [0, lift - depth / 2, 0.02];
  for (let t = 0; t < mesh.count; t += 3) {
    const n = [mesh.normals[t * 3], mesh.normals[t * 3 + 1], mesh.normals[t * 3 + 2]];
    assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-5, 'unit');
    const p = [0, 1, 2].map((v) => [0, 1, 2].map((axis) => mesh.positions[(t + v) * 3 + axis]));
    const e1 = p[1].map((value, axis) => value - p[0][axis]);
    const e2 = p[2].map((value, axis) => value - p[0][axis]);
    const face = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    assert.ok(face[0] * n[0] + face[1] * n[1] + face[2] * n[2] > 0, 'counter-clockwise seen from outside');
    if (t >= walls) continue; // caps: checked below
    // A wall faces away from the outline: horizontal part outwards from the shaft or head
    const middle = [0, 1, 2].map((axis) => (p[0][axis] + p[1][axis] + p[2][axis]) / 3);
    const towards = [middle[0] - centre[0], 0, middle[2] - centre[2]];
    assert.ok(n[0] * towards[0] + n[2] * towards[2] > -1e-9 || Math.abs(n[1]) > 0.5, `wall ${t / 3} faces out`);
  }
  // Caps last: the top (+Y) first, then the underside (−Y)
  const capNormal = (index) => mesh.normals[index * 3 + 1];
  assert.equal(capNormal(walls), 1);
  assert.equal(capNormal(walls + caps / 2 - 1), 1);
  assert.equal(capNormal(walls + caps / 2), -1);
  assert.equal(capNormal(mesh.count - 1), -1);
  assert.ok([...Array(walls).keys()].every((i) => Math.abs(capNormal(i)) < 0.999), 'no flat face among the walls');
});

test('glTF: a valid 2.0 document, its buffer holding the solid, min / max of the positions', () => {
  const mesh = arrowTriangles();
  const gltf = arrowGltf(mesh);
  assert.equal(gltf.asset.version, '2.0');
  assert.equal(gltf.scenes[gltf.scene].nodes.length, 1);
  assert.equal(gltf.nodes[0].name, ARROW_MESH_NAME);
  assert.equal(ARROW_MESH_NAME, RUNTIME_NAME, 'the tool and the app agree on the mesh name');
  const primitive = gltf.meshes[gltf.nodes[0].mesh].primitives[0];
  assert.equal(primitive.mode, 4, 'triangles');
  const [position, normal] = [gltf.accessors[primitive.attributes.POSITION], gltf.accessors[primitive.attributes.NORMAL]];
  assert.equal(position.count, mesh.count);
  assert.equal(position.componentType, 5126, 'float');
  assert.equal(position.type, 'VEC3');
  assert.equal(normal.count, mesh.count);

  const uri = gltf.buffers[0].uri;
  assert.match(uri, /^data:application\/octet-stream;base64,/);
  const bytes = Buffer.from(uri.split(',')[1], 'base64');
  assert.equal(bytes.length, gltf.buffers[0].byteLength);
  const view = gltf.bufferViews[position.bufferView];
  assert.equal(view.byteLength, mesh.count * 12);
  assert.equal(view.byteOffset + view.byteLength + gltf.bufferViews[normal.bufferView].byteLength, bytes.length);
  const floats = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  assert.deepEqual([...floats.subarray(0, 9)], [...mesh.positions.subarray(0, 9)]);
  assert.deepEqual([...floats.subarray(mesh.count * 3, mesh.count * 3 + 3)], [...mesh.normals.subarray(0, 3)]);
  for (let axis = 0; axis < 3; axis++) {
    const values = [];
    for (let i = axis; i < mesh.positions.length; i += 3) values.push(mesh.positions[i]);
    assert.equal(position.min[axis], Math.min(...values));
    assert.equal(position.max[axis], Math.max(...values));
  }
  assert.ok(checkArrowBox(position.min, position.max), 'the app accepts its size and direction');
});

test('assets/models/arrow.gltf is the model the tool writes today', () => {
  const committed = readFileSync(ARROW_MODEL_PATH, 'utf8');
  assert.equal(committed, `${JSON.stringify(arrowGltf(arrowTriangles()), null, 2)}\n`,
    'run: node src/scripts/tools/make-arrow-model.mjs');
  assert.ok(ARROW_MODEL_URL.endsWith('/assets/models/arrow.gltf'), 'the app loads that file');
});

// ===========================================================================
// The app side (xr/arrow-model.mjs), with stand-ins for three.js objects
// ===========================================================================

/** A three.js-like geometry with a box. */
function fakeGeometry(min, max, { normal = true } = {}) {
  const geometry = {
    min, max, disposed: false, normalsComputed: false, applied: null,
    getAttribute: (name) => (name === 'position' || (name === 'normal' && (normal || geometry.normalsComputed)) ? {} : undefined),
    clone: () => fakeGeometry([...min], [...max], { normal }),
    applyMatrix4(matrix) { this.applied = matrix; },
    computeBoundingBox() { this.boundingBox = { min: { x: this.min[0], y: this.min[1], z: this.min[2] }, max: { x: this.max[0], y: this.max[1], z: this.max[2] } }; },
    computeVertexNormals() { this.normalsComputed = true; },
    dispose() { this.disposed = true; }
  };
  return geometry;
}

/** A model scene holding meshes. */
function fakeScene(meshes) {
  return { traverse: (visit) => { visit({ isMesh: false }); meshes.forEach(visit); } };
}

const GOOD = [[-0.3, -0.05, -0.31], [0.3, 0.05, 0.36]];

test('arrow model checks: a sensible size, lying flat, the tip along +Z', () => {
  assert.equal(checkArrowBox(...GOOD), true);
  assert.equal(checkArrowBox([-0.3, -0.05, -0.36], [0.3, 0.05, 0.31]), false, 'tip along −Z');
  assert.equal(checkArrowBox([-3, -0.5, -3], [3, 0.5, 3.6]), false, 'centimetres taken for metres');
  assert.equal(checkArrowBox([-0.03, -0.005, -0.03], [0.03, 0.005, 0.036]), false, 'too small');
  assert.equal(checkArrowBox([-0.3, -0.5, -0.31], [0.3, 0.5, 0.36]), false, 'standing up');
  assert.equal(checkArrowBox([0, 0, 0], [0, 0, 0]), false);
  assert.equal(checkArrowBox([NaN, 0, 0], [1, 1, 1]), false);
  assert.equal(checkArrowBox(null, [1, 1, 1]), false);
});

test('arrow model: the mesh named guide-arrow (else the first), placed as in the model, normals made if missing', () => {
  const other = { isMesh: true, name: 'base', geometry: fakeGeometry(...GOOD) };
  const arrow = { isMesh: true, name: RUNTIME_NAME, geometry: fakeGeometry(...GOOD, { normal: false }), matrixWorld: 'M', updateWorldMatrix() { this.updated = true; } };
  const shape = arrowShapeOf(fakeScene([other, arrow]));
  assert.ok(shape && shape !== arrow.geometry, 'a copy of the named mesh');
  assert.equal(shape.applied, 'M', 'the mesh placement applied');
  assert.ok(arrow.updated);
  assert.equal(shape.normalsComputed, true);
  assert.ok(arrowShapeOf(fakeScene([other])), 'no name: the first mesh');

  const wrong = { isMesh: true, name: RUNTIME_NAME, geometry: fakeGeometry([-0.3, -0.05, -0.36], [0.3, 0.05, 0.31]) };
  assert.equal(arrowShapeOf(fakeScene([wrong])), null, 'the tip the wrong way: refused');
  assert.equal(arrowShapeOf(fakeScene([])), null);
  assert.equal(arrowShapeOf(null), null);
  assert.equal(arrowShapeOf(fakeScene([{ isMesh: true, geometry: { getAttribute: () => undefined } }])), null, 'no positions');
});

test('ArrowShapeLoader: loaded once, given to arrows still in use, the built-in arrow kept on any failure', async () => {
  const warn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    let loads = 0;
    const loader = new ArrowShapeLoader({
      url: 'arrow.gltf',
      load: async (url) => { loads++; assert.equal(url, 'arrow.gltf'); return { scene: fakeScene([{ isMesh: true, name: RUNTIME_NAME, geometry: fakeGeometry(...GOOD) }]) }; }
    });
    const [first, second] = await Promise.all([loader.load(), loader.load()]);
    assert.equal(first, second);
    assert.equal(loads, 1, 'one download for the AR and the camera arrows');

    const given = [];
    const arrow = { userData: { setShape: (shape) => { given.push(shape); return true; } } };
    assert.equal(await loader.applyTo(arrow), true);
    assert.notEqual(given[0], first, 'each arrow its own copy');
    assert.equal(await loader.applyTo(arrow, () => false), false, 'an arrow dropped meanwhile keeps nothing');
    assert.equal(await loader.applyTo({ userData: {} }), false);
    assert.equal(given.length, 1);

    // Offline before the first visit, or a broken model: null, never a rejection
    const offline = new ArrowShapeLoader({ load: async () => { throw new Error('Failed to fetch'); } });
    assert.equal(await offline.load(), null);
    assert.equal(await offline.applyTo(arrow), false);
    const broken = new ArrowShapeLoader({ load: async () => ({ scene: fakeScene([]) }) });
    assert.equal(await broken.load(), null);
    const thrown = new ArrowShapeLoader({ load: () => { throw new Error('no loader'); } });
    assert.equal(await thrown.load(), null, 'even a loader failing at once');
    assert.equal(given.length, 1, 'the built-in arrow stays');
    assert.equal(warnings.length, 3, 'one warning per failure');
    assert.match(warnings[0], /built-in arrow kept/);
  } finally {
    console.warn = warn;
  }
});
