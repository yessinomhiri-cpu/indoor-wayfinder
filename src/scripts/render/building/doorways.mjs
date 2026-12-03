/**
 * ==========================================================================
 * Module       : render/building/doorways.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-03
 * Version      : 4.3.0 (frames fitted to the wall gaps; closed doors that open in front of the walker; code on every door)
 * Description  : Interior doors of one floor, from the doorways of the plan
 *                data (every door symbol, any building):
 *                  - a metal frame;
 *                  - a wooden leaf, CLOSED by default, hinged on one post and
 *                    swinging into the room it serves; during the walk the
 *                    leaves near the walker open smoothly and close behind
 *                    (DoorSet.update, a system of the animation loop);
 *                  - the room's code on the leaf itself, on both faces, at
 *                    eye height (moves with the leaf);
 *                  - the room's name on a plate above the door, corridor side.
 *                One texture atlas for every label; four draw calls per floor.
 * ==========================================================================
 */

import * as THREE from 'three';
import { Soup } from './mesh-soup.mjs';
import { createPlateAtlas } from './interior-textures.mjs';

const DOOR_HEIGHT = 2.1;
const FRAME = 0.07;
const LEAF_THICKNESS = 0.045;
const OPEN_ANGLE = THREE.MathUtils.degToRad(90); // fully open
const OPEN_DEPTH = 1.8;        // the door opens when the walker is in front of it, this close (m)
const DOUBLE_DOOR = 1.6;       // wider openings get two leaves
const OPEN_SPEED = 2.2;        // open / close progress per second
const PLATE_HEIGHT = 2.32;     // centre of the name plate above the door
const PLATE_W = 0.62;
const LEAF_PLATE_HEIGHT = 1.55;
const LEAF_PLATE_W = 0.34;
const WALL_OFFSET = 0.16;      // from the wall axis to its face

const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide });
const leafMaterial = new THREE.MeshStandardMaterial({ color: 0x9a6b43, roughness: 0.6 });
// Leaf geometry: hinge at the local origin, leaf along +x (scaled to the width)
const leafGeometry = new THREE.BoxGeometry(1, DOOR_HEIGHT - 0.02, LEAF_THICKNESS).translate(0.5, (DOOR_HEIGHT - 0.02) / 2, 0);

/**
 * The doors of one floor: closed leaves that open near the walker.
 */
export class DoorSet {
  constructor(doors, leafMesh, leafPlates, base) {
    this.doors = doors;
    this.leafCount = doors.reduce((n, door) => n + door.leaves.length, 0);
    this.leafMesh = leafMesh;
    this.leafPlates = leafPlates;
    this.base = base;
    this.moving = new Set();
    this.matrix = new THREE.Matrix4();
    this.rotation = new THREE.Quaternion();
    this.axis = new THREE.Vector3(0, 1, 0);
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    doors.forEach((door) => this.#place(door));
    leafMesh.instanceMatrix.needsUpdate = true;
  }

  /** Leaf matrices and code plate of one door from its opening (0 shut … 1 open). */
  #place(door) {
    for (const leaf of door.leaves) {
      const angle = leaf.angle + OPEN_ANGLE * door.swing * leaf.turn * smooth(door.open);
      this.rotation.setFromAxisAngle(this.axis, angle);
      this.position.set(leaf.hinge[0], this.base, -leaf.hinge[1]);
      this.scale.set(leaf.width, 1, 1);
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.leafMesh.setMatrixAt(leaf.index, this.matrix);
      if (this.leafPlates && door.plate >= 0 && leaf === door.leaves[0]) writeLeafPlates(this.leafPlates.geometry, door, leaf, angle, this.base);
    }
  }

  /**
   * Animation-loop system during the walk: a door opens when the walker is
   * in front of it (within its width, OPEN_DEPTH away), away from the
   * walker; the others close.
   * @param {number} delta – Seconds since the last frame.
   * @param {{x:number, y:number}|null} walker – null: close every door.
   */
  update(delta, walker) {
    let changed = false;
    for (const door of this.doors) {
      let near = false;
      let side = 0;
      if (walker) {
        const rx = walker.x - door.x;
        const ry = walker.y - door.y;
        const across = rx * door.nx + ry * door.ny;
        const along = Math.abs(rx * door.ny - ry * door.nx);
        near = Math.abs(across) < OPEN_DEPTH && along < door.half + 0.5;
        side = Math.sign(across);
      }
      // A shut door opens away from the walker
      if (near && door.open === 0 && side) door.swing = -side;
      const target = near ? 1 : 0;
      if (door.open === target) continue;
      door.open = target > door.open ? Math.min(1, door.open + OPEN_SPEED * delta) : Math.max(0, door.open - OPEN_SPEED * delta);
      this.#place(door);
      changed = true;
    }
    if (changed) {
      this.leafMesh.instanceMatrix.needsUpdate = true;
      if (this.leafPlates) this.leafPlates.geometry.attributes.position.needsUpdate = true;
    }
  }

  /** Every door shut at once (map views). */
  closeAll() {
    for (const door of this.doors) {
      if (!door.open) continue;
      door.open = 0;
      this.#place(door);
    }
    this.leafMesh.instanceMatrix.needsUpdate = true;
    if (this.leafPlates) this.leafPlates.geometry.attributes.position.needsUpdate = true;
  }
}

/** Vertices of the floor's wall lines (wall ends and corners), for fitting the doors. */
function wallEndsOf(floor) {
  const points = [];
  for (const part of (floor && floor.walls) || []) {
    for (let i = 0; i + 1 < part.length; i += 2) points.push([part[i], part[i + 1]]);
  }
  return points;
}

/**
 * Fits a doorway of the plan data to the gap between the wall ends on each
 * side of it (the import gives a door symbol's centre and a rounded width):
 * the frame posts then stand against the walls, without gaps or overlaps.
 */
function fitToWalls(d, wallEnds) {
  const ax = Math.cos(d.angle);
  const ay = Math.sin(d.angle);
  let left = -Infinity;
  let right = Infinity;
  for (const [x, y] of wallEnds) {
    const dx = x - d.x;
    const dy = y - d.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) continue;
    if (Math.abs(-ay * dx + ax * dy) > 0.35) continue; // not on the door's wall line
    const along = ax * dx + ay * dy;
    if (along < -0.25 && along > left) left = along;
    if (along > 0.25 && along < right) right = along;
  }
  const half = d.width / 2;
  if (Number.isFinite(left) && Number.isFinite(right) && right - left >= 0.6 && right - left <= 2.6) {
    const mid = (left + right) / 2;
    return { ...d, x: d.x + ax * mid, y: d.y + ay * mid, width: right - left };
  }
  // One wall end only: the door keeps its width, its post against that end
  if (Number.isFinite(left) && left > -half - 0.6) return { ...d, x: d.x + ax * (left + half), y: d.y + ay * (left + half) };
  if (Number.isFinite(right) && right < half + 0.6) return { ...d, x: d.x + ax * (right - half), y: d.y + ay * (right - half) };
  return d;
}

/** Ease in-out of the opening. */
function smooth(t) {
  return t * t * (3 - 2 * t);
}

/**
 * Writes the two code plates of a leaf (front and back faces, 6 vertices
 * each) into the shared geometry, for the leaf turned to plan `angle`.
 */
function writeLeafPlates(geometry, door, leaf, angle, base) {
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const lx = Math.cos(angle);
  const ly = Math.sin(angle);
  const nx = -ly;
  const ny = lx;
  const centre = leaf.width * 0.55;
  const cx = leaf.hinge[0] + lx * centre;
  const cy = leaf.hinge[1] + ly * centre;
  const h = LEAF_PLATE_W / door.plateAspect;
  const y0 = base + LEAF_PLATE_HEIGHT - h / 2;
  const y1 = base + LEAF_PLATE_HEIGHT + h / 2;
  const w = LEAF_PLATE_W / 2;
  const off = LEAF_THICKNESS / 2 + 0.004;
  let k = door.plate * 12;
  for (const side of [1, -1]) {
    // Face toward side·n; text runs to the reader's right (−side·leaf direction)
    const px = cx + nx * off * side;
    const py = cy + ny * off * side;
    const rx = -lx * side;
    const ry = -ly * side;
    const corners = [
      [px - rx * w, y0, py - ry * w], [px + rx * w, y0, py + ry * w], [px + rx * w, y1, py + ry * w],
      [px - rx * w, y0, py - ry * w], [px + rx * w, y1, py + ry * w], [px - rx * w, y1, py - ry * w]
    ];
    for (const [x, y, z] of corners) {
      position.setXYZ(k, x, y, -z);
      normal.setXYZ(k, nx * side, 0, -ny * side);
      k++;
    }
  }
}

/**
 * buildDoorways
 * -------------
 * @param {import('../../core/building.mjs').BuildingMap} buildingMap
 * @param {number} level
 * @returns {{group: THREE.Group, plates: THREE.Mesh|null, doors: DoorSet|null}}
 */
export function buildDoorways(buildingMap, level) {
  const floor = buildingMap.getFloor(level);
  const group = new THREE.Group();
  group.name = `doorways-${level}`;
  const doorways = (floor && floor.doorways) || [];
  if (!doorways.length) return { group, plates: null, doors: null };
  const base = level * buildingMap.floorHeight + 0.15;

  const frames = new Soup();
  const doors = [];
  let leafCount = 0;
  const plates = [];
  const labels = [];
  const labelIndex = new Map();
  const label = (text) => {
    if (!labelIndex.has(text)) { labelIndex.set(text, labels.length); labels.push(text); }
    return labelIndex.get(text);
  };
  const nameOf = (id) => {
    const place = buildingMap.getPlace(id);
    if (!place) return null;
    return place.official || place.surveyed ? place.name : (place.code || place.name);
  };
  const codeOf = (id) => {
    const place = buildingMap.getPlace(id);
    return place ? (place.code || place.name) : null;
  };

  const wallEnds = wallEndsOf(floor);
  for (const raw of doorways) {
    const d = fitToWalls(raw, wallEnds);
    const ax = Math.cos(d.angle);
    const ay = Math.sin(d.angle);
    const nx = -ay;              // normal (+n side = rooms[0])
    const ny = ax;
    const half = d.width / 2;
    const a = [d.x - ax * half, d.y - ay * half];
    const b = [d.x + ax * half, d.y + ay * half];
    // Frame: two posts and the lintel
    frames.box([a[0] - ax * FRAME, a[1] - ay * FRAME], a, 0.22, base, base + DOOR_HEIGHT + FRAME);
    frames.box(b, [b[0] + ax * FRAME, b[1] + ay * FRAME], 0.22, base, base + DOOR_HEIGHT + FRAME);
    frames.box(a, b, 0.22, base + DOOR_HEIGHT, base + DOOR_HEIGHT + FRAME);

    // Leaves, shut across the opening: one hinged at `a`, or two (double
    // door) hinged at both posts; they open into the room unless the walker
    // comes from it
    const intoSide = d.rooms && d.rooms[0] ? 1 : d.rooms && d.rooms[1] ? -1 : 1;
    const served = d.rooms && (d.rooms[0] || d.rooms[1]);
    const code = served && codeOf(served);
    const leaves = d.width > DOUBLE_DOOR
      ? [
          { index: leafCount++, hinge: [a[0] + ax * 0.01, a[1] + ay * 0.01], angle: d.angle, turn: 1, width: d.width / 2 - 0.02 },
          { index: leafCount++, hinge: [b[0] - ax * 0.01, b[1] - ay * 0.01], angle: d.angle + Math.PI, turn: -1, width: d.width / 2 - 0.02 }
        ]
      : [{ index: leafCount++, hinge: [a[0] + ax * 0.01, a[1] + ay * 0.01], angle: d.angle, turn: 1, width: d.width - 0.03 }];
    doors.push({
      x: d.x,
      y: d.y,
      nx,
      ny,
      half,
      swing: intoSide,
      leaves,
      open: 0,
      plate: -1,
      label: code ? label(code) : -1
    });

    // Name plates above the door: on the side opposite the room, naming it
    for (const [index, sign] of [[0, -1], [1, 1]]) {
      const id = d.rooms && d.rooms[index];
      const name = id && nameOf(id);
      if (!name) continue;
      plates.push({ label: label(name), x: d.x + nx * WALL_OFFSET * sign, y: d.y + ny * WALL_OFFSET * sign, faceX: nx * sign, faceY: ny * sign });
    }
  }

  group.add(new THREE.Mesh(frames.geometry(), frameMaterial));
  const leafMesh = new THREE.InstancedMesh(leafGeometry, leafMaterial, leafCount);
  leafMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(leafMesh);
  group.traverse((child) => { if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; } });

  let plateMesh = null;
  let leafPlates = null;
  if (labels.length) {
    const atlas = createPlateAtlas(labels);
    const plateMaterial = new THREE.MeshBasicMaterial({ map: atlas.texture, toneMapped: false, side: THREE.FrontSide });

    // Name plates above the doors (static)
    if (plates.length) {
      const soup = new Soup();
      const h = PLATE_W / atlas.aspect;
      for (const p of plates) {
        const rx = -p.faceY; // text runs to the reader's right
        const ry = p.faceX;
        const w = PLATE_W / 2;
        const y0 = base + PLATE_HEIGHT - h / 2;
        const y1 = base + PLATE_HEIGHT + h / 2;
        const normal = [p.faceX, 0, -p.faceY];
        soup.quad(
          [p.x - rx * w, y0, -(p.y - ry * w)], [p.x + rx * w, y0, -(p.y + ry * w)],
          [p.x + rx * w, y1, -(p.y + ry * w)], [p.x - rx * w, y1, -(p.y - ry * w)],
          [normal, normal], atlas.uv(p.label)
        );
      }
      plateMesh = new THREE.Mesh(soup.geometry(), plateMaterial);
      plateMesh.name = 'door-plates';
      group.add(plateMesh);
    }

    // Code plates on the leaves (moved with them): 12 vertices per door
    const labelled = doors.filter((door) => door.label >= 0);
    if (labelled.length) {
      const count = labelled.length * 12;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const uvs = new Float32Array(count * 2);
      labelled.forEach((door, i) => {
        door.plate = i;
        door.plateAspect = atlas.aspect;
        const [u0, v0, u1, v1] = atlas.uv(door.label);
        uvs.set([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1, u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], i * 24);
      });
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      leafPlates = new THREE.Mesh(geometry, plateMaterial);
      leafPlates.name = 'door-codes';
      leafPlates.frustumCulled = false; // vertices move with the doors
      group.add(leafPlates);
    }
  }
  const doorSet = new DoorSet(doors, leafMesh, leafPlates, base);
  return { group, plates: plateMesh, doors: doorSet };
}
