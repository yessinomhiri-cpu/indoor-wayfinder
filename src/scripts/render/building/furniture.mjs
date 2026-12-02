/**
 * ==========================================================================
 * Module       : render/building/furniture.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Furniture of the rooms, generated from each room's real
 *                shape (any building):
 *                  classroom  whiteboard on the wall away from the door,
 *                             teacher's desk, rows of double tables + chairs
 *                  office     desk with monitor and chair, cabinet, plant
 *                  meeting    central table with chairs around it
 *                  lab        benches with computers and stools
 *                  library    bookshelves and reading tables
 *                  cafeteria  small tables with four chairs
 *                  storage    shelving along the walls
 *                Layout: the room's main axis (principal axis of its cells)
 *                orients the rows; every piece is placed only where its
 *                footprint lies inside the room, away from the walls.
 *                Models are merged boxes with vertex colours; one
 *                InstancedMesh per model and floor. The footprints are also
 *                returned so the first-person walk cannot cross a table.
 *                The plans contain no furniture: this is a plausible layout.
 * ==========================================================================
 */

import * as THREE from 'three';
import { Soup } from './mesh-soup.mjs';
import { ROOM_TYPE, roomTypeOf } from '../../core/room-types.mjs';

const c = (hex) => new THREE.Color(hex).toArray();
const WOOD = c(0xc49a6c);
const WOOD_DARK = c(0x8a6544);
const METAL = c(0x6b7280);
const SEAT = c(0x2f4a7a);
const WHITE = c(0xf5f5f2);
const SCREEN = c(0x111827);
const GREY = c(0xc9c6bf);
const TERRACOTTA = c(0xb4643c);
const GREEN = c(0x3f7d3a);

/** Box in a model's local frame: centre (x, z), size (sx, sz), from y0 to y1. */
function cuboid(soup, x, z, sx, sz, y0, y1, color) {
  soup.box([x - sx / 2, -z], [x + sx / 2, -z], sz, y0, y1, color);
}

// ---------------------------------------------------------------- models
// Local frame: x to the right, y up; the user of the piece stands on its
// +z side and looks toward −z (monitors, boards, panels on the −z side).

function chair() {
  const s = new Soup();
  cuboid(s, 0, 0, 0.44, 0.42, 0.43, 0.47, SEAT);
  cuboid(s, 0, 0.2, 0.44, 0.04, 0.47, 0.9, SEAT);
  for (const [x, z] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) cuboid(s, x, z, 0.03, 0.03, 0, 0.43, METAL);
  return s;
}

function studentTable() {
  const s = new Soup();
  cuboid(s, 0, 0, 1.2, 0.55, 0.72, 0.75, WOOD);
  cuboid(s, 0, -0.24, 1.14, 0.02, 0.4, 0.72, GREY); // front panel
  for (const x of [-0.56, 0.56]) cuboid(s, x, 0, 0.04, 0.5, 0, 0.72, METAL);
  return s;
}

function teacherDesk() {
  const s = new Soup();
  cuboid(s, 0, 0, 1.5, 0.75, 0.73, 0.77, WOOD_DARK);
  for (const x of [-0.72, 0.72]) cuboid(s, x, 0, 0.05, 0.72, 0, 0.73, WOOD_DARK);
  cuboid(s, 0, -0.34, 1.4, 0.04, 0.25, 0.73, WOOD_DARK); // modesty panel (far side)
  cuboid(s, 0.45, -0.2, 0.42, 0.04, 0.8, 1.08, SCREEN); // monitor (far side)
  return s;
}

function whiteboard() {
  const s = new Soup();
  cuboid(s, 0, 0, 2.7, 0.06, 0.88, 2.12, METAL);
  cuboid(s, 0, -0.035, 2.6, 0.02, 0.93, 2.07, WHITE);
  cuboid(s, 0, -0.08, 2.0, 0.08, 0.88, 0.92, METAL); // tray
  return s;
}

function officeDesk() {
  const s = new Soup();
  cuboid(s, 0, 0, 1.4, 0.7, 0.72, 0.75, WOOD);
  cuboid(s, -0.5, 0, 0.36, 0.66, 0, 0.72, GREY); // drawer block
  cuboid(s, 0.67, 0, 0.04, 0.66, 0, 0.72, GREY);
  cuboid(s, 0, -0.22, 0.56, 0.04, 0.85, 1.18, SCREEN); // monitor (far side)
  cuboid(s, 0, -0.24, 0.06, 0.06, 0.75, 0.85, METAL);
  cuboid(s, 0, 0.08, 0.45, 0.15, 0.75, 0.77, c(0xe5e7eb)); // keyboard (user side)
  return s;
}

function cabinet() {
  const s = new Soup();
  cuboid(s, 0, 0, 0.9, 0.45, 0, 1.95, GREY);
  cuboid(s, 0, -0.23, 0.02, 0.01, 0.2, 1.8, METAL);
  return s;
}

function bookshelf() {
  const s = new Soup();
  const books = [0x7c2d12, 0x1e3a8a, 0x166534, 0xa16207, 0x6b21a8, 0x334155];
  cuboid(s, 0, 0.15, 1.0, 0.05, 0, 2.0, WOOD_DARK); // back
  for (const x of [-0.49, 0.49]) cuboid(s, x, 0, 0.03, 0.34, 0, 2.0, WOOD_DARK);
  for (let k = 0; k < 5; k++) {
    const y = 0.05 + k * 0.42;
    cuboid(s, 0, 0, 0.98, 0.34, y, y + 0.03, WOOD_DARK);
    if (k < 4) {
      let x = -0.45;
      let n = k * 3;
      while (x < 0.42) {
        const w = 0.05 + ((n * 7) % 5) * 0.012;
        cuboid(s, x + w / 2, 0.02, w, 0.24, y + 0.03, y + 0.3 + ((n * 3) % 4) * 0.02, c(books[n % books.length]));
        x += w + 0.008;
        n++;
      }
    }
  }
  return s;
}

function labBench() {
  const s = new Soup();
  cuboid(s, 0, 0, 2.4, 0.75, 0.88, 0.92, c(0xe5e7eb));
  cuboid(s, 0, -0.1, 2.3, 0.5, 0, 0.88, c(0x9ca3af));
  for (const x of [-0.6, 0.6]) {
    cuboid(s, x, -0.22, 0.52, 0.04, 1.0, 1.32, SCREEN);
    cuboid(s, x, -0.24, 0.06, 0.06, 0.92, 1.0, METAL);
    cuboid(s, x, 0.1, 0.42, 0.14, 0.92, 0.94, c(0xd1d5db));
  }
  return s;
}

function stool() {
  const s = new Soup();
  cuboid(s, 0, 0, 0.36, 0.36, 0.6, 0.65, SEAT);
  cuboid(s, 0, 0, 0.05, 0.05, 0, 0.6, METAL);
  cuboid(s, 0, 0, 0.4, 0.4, 0, 0.03, METAL);
  return s;
}

function meetingTable() {
  const s = new Soup();
  cuboid(s, 0, 0, 2.6, 1.1, 0.72, 0.76, WOOD_DARK);
  for (const x of [-1.0, 1.0]) cuboid(s, x, 0, 0.12, 0.8, 0, 0.72, METAL);
  return s;
}

function cafeTable() {
  const s = new Soup();
  cuboid(s, 0, 0, 0.8, 0.8, 0.72, 0.75, WHITE);
  cuboid(s, 0, 0, 0.08, 0.08, 0, 0.72, METAL);
  cuboid(s, 0, 0, 0.5, 0.5, 0, 0.03, METAL);
  return s;
}

function shelving() {
  const s = new Soup();
  for (const x of [-0.58, 0.58]) cuboid(s, x, 0, 0.04, 0.5, 0, 2.0, METAL);
  for (let k = 0; k < 4; k++) cuboid(s, 0, 0, 1.2, 0.5, 0.1 + k * 0.6, 0.13 + k * 0.6, GREY);
  cuboid(s, -0.2, 0, 0.4, 0.35, 0.13, 0.45, c(0xb08d63)); // boxes
  cuboid(s, 0.3, 0, 0.35, 0.3, 0.73, 1.0, c(0xa07c55));
  return s;
}

function plant() {
  const s = new Soup();
  cuboid(s, 0, 0, 0.34, 0.34, 0, 0.38, TERRACOTTA);
  for (const [x, z, h] of [[0, 0, 1.2], [0.08, 0.06, 0.95], [-0.08, -0.05, 1.05], [0.06, -0.08, 0.85]]) {
    cuboid(s, x, z, 0.26, 0.26, 0.5, h, GREEN);
  }
  cuboid(s, 0, 0, 0.04, 0.04, 0.38, 0.6, c(0x5b4630));
  return s;
}

function bench() {
  const s = new Soup();
  cuboid(s, 0, 0, 1.6, 0.42, 0.42, 0.47, WOOD);
  cuboid(s, 0, 0.19, 1.6, 0.04, 0.47, 0.85, WOOD);
  for (const x of [-0.7, 0.7]) cuboid(s, x, 0, 0.05, 0.4, 0, 0.42, METAL);
  return s;
}

const MODELS = {
  chair: { build: chair, size: [0.45, 0.45] },
  studentTable: { build: studentTable, size: [1.2, 0.55] },
  teacherDesk: { build: teacherDesk, size: [1.5, 0.75] },
  whiteboard: { build: whiteboard, size: [2.7, 0.1] },
  officeDesk: { build: officeDesk, size: [1.4, 0.7] },
  cabinet: { build: cabinet, size: [0.9, 0.45] },
  bookshelf: { build: bookshelf, size: [1.0, 0.36] },
  labBench: { build: labBench, size: [2.4, 0.75] },
  stool: { build: stool, size: [0.4, 0.4] },
  meetingTable: { build: meetingTable, size: [2.6, 1.1] },
  cafeTable: { build: cafeTable, size: [0.8, 0.8] },
  shelving: { build: shelving, size: [1.2, 0.5] },
  plant: { build: plant, size: [0.36, 0.36] },
  bench: { build: bench, size: [1.6, 0.45] }
};

let geometries = null;
function modelGeometries() {
  if (!geometries) geometries = Object.fromEntries(Object.entries(MODELS).map(([name, model]) => [name, model.build().geometry()]));
  return geometries;
}

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide });

// ---------------------------------------------------------------- layout

/**
 * Room frame: principal axis of its cells. Returns helpers to go from room
 * coordinates (u along the main axis, v across) to plan coordinates.
 */
function roomFrame(buildingMap, cells) {
  let sx = 0; let sy = 0;
  const pts = cells.map((i) => buildingMap.cellCentre(i));
  for (const [x, y] of pts) { sx += x; sy += y; }
  const cx = sx / pts.length;
  const cy = sy / pts.length;
  let xx = 0; let yy = 0; let xy = 0;
  for (const [x, y] of pts) { xx += (x - cx) ** 2; yy += (y - cy) ** 2; xy += (x - cx) * (y - cy); }
  const theta = 0.5 * Math.atan2(2 * xy, xx - yy);
  const ux = Math.cos(theta); const uy = Math.sin(theta);
  let umin = Infinity; let umax = -Infinity; let vmin = Infinity; let vmax = -Infinity;
  for (const [x, y] of pts) {
    const u = (x - cx) * ux + (y - cy) * uy;
    const v = -(x - cx) * uy + (y - cy) * ux;
    umin = Math.min(umin, u); umax = Math.max(umax, u);
    vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
  }
  return {
    cx, cy, ux, uy, umin, umax, vmin, vmax,
    toPlan: (u, v) => [cx + u * ux - v * uy, cy + u * uy + v * ux],
    toRoom: (x, y) => [(x - cx) * ux + (y - cy) * uy, -(x - cx) * uy + (y - cy) * ux]
  };
}

export class FurnitureLayout {
  /**
   * @param {import('../../core/building.mjs').BuildingMap} buildingMap
   */
  constructor(buildingMap) {
    this.buildingMap = buildingMap;
    this.profileTypes = (buildingMap.profile && buildingMap.profile.roomTypes) || {};
  }

  /**
   * build
   * -----
   * @param {number} level
   * @param {{map: Uint8Array, list: {place, index, cells}[]}} rooms – room regions of the floor
   * @param {Object[]} doorways – floor doorways ({x, y, rooms: [idA, idB]})
   * @returns {{group: THREE.Group, footprints: Uint8Array}} furniture and the cells it covers
   */
  build(level, rooms, doorways) {
    const map = this.buildingMap;
    const floorIndex = map.levels.indexOf(level);
    this.walk = map.cells[floorIndex];
    this.rooms = rooms;
    this.base = level * map.floorHeight + 0.15;
    this.instances = Object.fromEntries(Object.keys(MODELS).map((name) => [name, []]));
    this.footprints = new Uint8Array(map.cellsPerFloor);

    for (const room of rooms.list) {
      if (room.place.kind === 'amphi' || room.cells.length < 20) continue;
      const doors = doorways.filter((d) => d.rooms && d.rooms.includes(room.place.id));
      this.#furnish(room, roomTypeOf(room.place, this.profileTypes), doors);
    }
    return { group: this.#meshes(), footprints: this.footprints };
  }

  // -------------------------------------------------------------- per room

  #furnish(room, type, doors) {
    const frame = roomFrame(this.buildingMap, room.cells);
    // The far end from the door is the "front" (board / main desk)
    let doorU = 0;
    if (doors.length) doorU = doors.reduce((sum, d) => sum + frame.toRoom(d.x, d.y)[0], 0) / doors.length;
    const frontAtMin = doorU > (frame.umin + frame.umax) / 2;
    const ctx = { room, frame, front: frontAtMin ? frame.umin : frame.umax, dir: frontAtMin ? 1 : -1, doors };
    switch (type) {
      case ROOM_TYPE.CLASSROOM: return this.#classroom(ctx);
      case ROOM_TYPE.LAB: return this.#lab(ctx);
      case ROOM_TYPE.OFFICE: return this.#office(ctx);
      case ROOM_TYPE.MEETING: return this.#meeting(ctx);
      case ROOM_TYPE.LIBRARY: return this.#library(ctx);
      case ROOM_TYPE.CAFETERIA: return this.#cafeteria(ctx);
      case ROOM_TYPE.STORAGE: return this.#storage(ctx);
      default: return null;
    }
  }

  /**
   * Places a model at room coordinates (u, v), facing `facing` (+1 = toward
   * +u, −1 = toward −u; 'v+' / 'v-' across), if its footprint fits.
   * @returns {boolean}
   */
  #place(ctx, name, u, v, facing, { margin = 2, wall = false, tuck = false } = {}) {
    const { frame } = ctx;
    const [w, d] = MODELS[name].size;
    // Facing direction in room coordinates
    const fu = facing === 'v+' || facing === 'v-' ? 0 : facing;
    const fv = facing === 'v+' ? 1 : facing === 'v-' ? -1 : 0;
    // Footprint corners: width along the "right" axis, depth along the facing axis
    const ru = -fv; const rv = fu; // right = facing rotated −90°
    const pts = [];
    for (const a of [-0.5, 0, 0.5]) for (const b of [-0.5, 0, 0.5]) {
      pts.push([u + ru * w * a + fu * d * b, v + rv * w * a + fv * d * b]);
    }
    const map = this.buildingMap;
    const cells = [];
    for (const [pu, pv] of pts) {
      const [x, y] = frame.toPlan(pu, pv);
      const cell = map.cellIndex(x, y);
      if (cell < 0 || this.rooms.map[cell] !== ctx.room.index) return false;
      const klass = this.walk[cell] > 4 ? this.walk[cell] - 4 : this.walk[cell];
      if (!wall && klass < margin) return false;
      if (this.footprints[cell] && !tuck) return false; // chairs may tuck under their table
      cells.push(cell);
    }
    // Facing in plan coordinates → yaw (model −z toward the facing direction)
    const [px, py] = frame.toPlan(u, v);
    const [qx, qy] = frame.toPlan(u + fu, v + fv);
    const fx = qx - px; const fy = qy - py;
    const item = { x: px, y: py, yaw: Math.atan2(-fx, fy), cells: [] };
    this.instances[name].push(item);
    // Footprint for the walk collisions (a slightly smaller rectangle)
    for (let a = -0.4; a <= 0.4; a += 0.2) for (let b = -0.4; b <= 0.4; b += 0.2) {
      const [x, y] = frame.toPlan(u + ru * w * a + fu * d * b, v + rv * w * a + fv * d * b);
      const cell = map.cellIndex(x, y);
      if (cell >= 0) { this.footprints[cell] = 1; item.cells.push(cell); }
    }
    return true;
  }

  /** Room coordinate of the wall at the far end of the room along u (front wall). */
  #wallU(ctx, v, from, dir, inset) {
    const { frame } = ctx;
    const map = this.buildingMap;
    let u = from;
    for (let k = 0; k < 80; k++) {
      const [x, y] = frame.toPlan(u + dir * 0.25, v);
      const cell = map.cellIndex(x, y);
      if (cell < 0 || this.rooms.map[cell] !== ctx.room.index) break;
      u += dir * 0.25;
    }
    return u - dir * inset;
  }

  /** Whiteboard on the front wall; further from it when the wall is curved or oblique. */
  #board(ctx, v, toFront) {
    const { frame, dir } = ctx;
    for (const inset of [0.08, 0.25, 0.45, 0.7]) {
      for (const dv of [0, 0.5, -0.5]) {
        const u = this.#wallU(ctx, v + dv, (frame.umin + frame.umax) / 2, toFront, inset);
        if (this.#place(ctx, 'whiteboard', u, v + dv, dir, { wall: true })) return true;
      }
    }
    return false;
  }

  #classroom(ctx) {
    const { frame, front, dir } = ctx;
    const vmid = (frame.vmin + frame.vmax) / 2;
    const toFront = -dir; // students face the front
    this.#board(ctx, vmid, toFront);
    // Teacher's desk in front of the board (closer to the wall in small rooms); chair behind it
    const deskV = vmid + (frame.vmax - frame.vmin) * 0.22;
    const spots = [[1.5, deskV, 2], [1.5, vmid, 2], [1.2, deskV, 1], [1.2, vmid, 1], [1.0, vmid, 1]];
    const desk = spots.find(([du, v, margin]) => this.#place(ctx, 'teacherDesk', front + dir * du, v, dir, { margin }));
    if (desk) this.#place(ctx, 'chair', front + dir * (desk[0] - 0.6), desk[1], dir, { margin: 1, tuck: true });
    for (let u = front + dir * 3.0; dir > 0 ? u < frame.umax - 0.6 : u > frame.umin + 0.6; u += dir * 1.3) {
      for (let v = frame.vmin + 0.9; v < frame.vmax - 0.7; v += 1.75) {
        if (!this.#place(ctx, 'studentTable', u, v, toFront)) continue;
        this.#place(ctx, 'chair', u + dir * 0.45, v - 0.3, toFront, { margin: 1, tuck: true });
        this.#place(ctx, 'chair', u + dir * 0.45, v + 0.3, toFront, { margin: 1, tuck: true });
      }
    }
    this.#corner(ctx, 'plant');
  }

  #lab(ctx) {
    const { frame, front, dir } = ctx;
    const vmid = (frame.vmin + frame.vmax) / 2;
    const toFront = -dir;
    this.#board(ctx, vmid, toFront);
    for (let u = front + dir * 2.2; dir > 0 ? u < frame.umax - 0.7 : u > frame.umin + 0.7; u += dir * 1.9) {
      for (let v = frame.vmin + 1.5; v < frame.vmax - 1.2; v += 2.8) {
        if (!this.#place(ctx, 'labBench', u, v, toFront)) continue;
        this.#place(ctx, 'stool', u + dir * 0.6, v - 0.6, toFront, { margin: 1, tuck: true });
        this.#place(ctx, 'stool', u + dir * 0.6, v + 0.6, toFront, { margin: 1, tuck: true });
      }
    }
  }

  #office(ctx) {
    const { frame, front, dir } = ctx;
    const vmid = (frame.vmin + frame.vmax) / 2;
    const span = frame.vmax - frame.vmin;
    const desks = ctx.room.cells.length * this.buildingMap.res ** 2 > 16 && span > 3.2 ? [vmid - span / 4, vmid + span / 4] : [vmid];
    for (const v of desks) {
      // Desk near the far wall, facing the door; its chair behind it
      if (this.#place(ctx, 'officeDesk', front + dir * 1.1, v, dir)) {
        this.#place(ctx, 'chair', front + dir * 0.55, v, dir, { margin: 1, tuck: true });
      }
    }
    this.#againstSide(ctx, 'cabinet');
    this.#corner(ctx, 'plant');
  }

  #meeting(ctx) {
    const { frame } = ctx;
    const um = (frame.umin + frame.umax) / 2;
    const vm = (frame.vmin + frame.vmax) / 2;
    if (!this.#place(ctx, 'meetingTable', um, vm, 'v+')) {
      this.#office(ctx);
      return;
    }
    for (const du of [-0.8, 0, 0.8]) {
      this.#place(ctx, 'chair', um + du, vm + 0.85, 'v-', { margin: 1, tuck: true });
      this.#place(ctx, 'chair', um + du, vm - 0.85, 'v+', { margin: 1, tuck: true });
    }
    this.#corner(ctx, 'plant');
  }

  #library(ctx) {
    const { frame, front, dir } = ctx;
    const length = frame.umax - frame.umin;
    // Shelves in the far half, reading tables near the door
    for (let u = front + dir * 0.6; Math.abs(u - front) < length * 0.45; u += dir * 1.6) {
      for (let v = frame.vmin + 0.9; v < frame.vmax - 0.9; v += 1.1) this.#place(ctx, 'bookshelf', u, v, -dir);
    }
    for (let u = front + dir * length * 0.55; dir > 0 ? u < frame.umax - 1 : u > frame.umin + 1; u += dir * 2.2) {
      for (let v = frame.vmin + 1.4; v < frame.vmax - 1.2; v += 3) {
        if (!this.#place(ctx, 'meetingTable', u, v, 'v+')) continue;
        for (const du of [-0.8, 0.8]) {
          this.#place(ctx, 'chair', u + du, v + 0.85, 'v-', { margin: 1, tuck: true });
          this.#place(ctx, 'chair', u + du, v - 0.85, 'v+', { margin: 1, tuck: true });
        }
      }
    }
  }

  #cafeteria(ctx) {
    const { frame } = ctx;
    for (let u = frame.umin + 1.4; u < frame.umax - 1.2; u += 2.3) {
      for (let v = frame.vmin + 1.4; v < frame.vmax - 1.2; v += 2.3) {
        if (!this.#place(ctx, 'cafeTable', u, v, 1)) continue;
        this.#place(ctx, 'chair', u, v + 0.62, 'v-', { margin: 1, tuck: true });
        this.#place(ctx, 'chair', u, v - 0.62, 'v+', { margin: 1, tuck: true });
        this.#place(ctx, 'chair', u + 0.62, v, -1, { margin: 1, tuck: true });
        this.#place(ctx, 'chair', u - 0.62, v, 1, { margin: 1, tuck: true });
      }
    }
  }

  #storage(ctx) {
    const { frame } = ctx;
    for (let u = frame.umin + 0.8; u < frame.umax - 0.6; u += 1.3) {
      this.#place(ctx, 'shelving', u, frame.vmax - 0.35, 'v-', { margin: 1 });
      this.#place(ctx, 'shelving', u, frame.vmin + 0.35, 'v+', { margin: 1 });
    }
  }

  /** A piece against a side wall (searching along it). */
  #againstSide(ctx, name) {
    const { frame } = ctx;
    for (let u = (frame.umin + frame.umax) / 2; u < frame.umax - 0.5; u += 0.5) {
      if (this.#place(ctx, name, u, frame.vmax - 0.3, 'v-', { margin: 1 })) return;
      if (this.#place(ctx, name, u, frame.vmin + 0.3, 'v+', { margin: 1 })) return;
    }
  }

  /** A small piece in one of the room's corners. */
  #corner(ctx, name) {
    const { frame } = ctx;
    for (const [u, v] of [[frame.umax - 0.35, frame.vmax - 0.35], [frame.umin + 0.35, frame.vmax - 0.35], [frame.umax - 0.35, frame.vmin + 0.35], [frame.umin + 0.35, frame.vmin + 0.35]]) {
      if (this.#place(ctx, name, u, v, 1, { margin: 1 })) return;
    }
  }

  // ------------------------------------------------------------- meshes

  #meshes() {
    const group = new THREE.Group();
    group.name = 'furniture';
    const geometryOf = modelGeometries();
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const axis = new THREE.Vector3(0, 1, 0);
    for (const [name, list] of Object.entries(this.instances)) {
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(geometryOf[name], material, list.length);
      list.forEach((item, i) => {
        rotation.setFromAxisAngle(axis, item.yaw);
        matrix.compose(new THREE.Vector3(item.x, this.base, -item.y), rotation, one);
        mesh.setMatrixAt(i, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.items = list;
      mesh.userData.matrices = mesh.instanceMatrix.array.slice();
      group.add(mesh);
    }
    group.userData.cellCount = this.footprints.length;
    return group;
  }
}

/**
 * clearFurnitureAlong
 * -------------------
 * Hides the pieces of a floor's furniture standing on `cells` (the route of
 * the walk: it must stay passable even where the plan routes through a
 * furnished room) and returns the footprints of the pieces left.
 *
 * @param {THREE.Group} group – Furniture group of one floor (FurnitureLayout.build).
 * @param {Set<number>} cells – Cells to keep clear (empty: show everything).
 * @returns {Uint8Array} Cells covered by the visible furniture.
 */
export function clearFurnitureAlong(group, cells) {
  const footprints = new Uint8Array(group.userData.cellCount || 0);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const mesh of group.children) {
    const { items, matrices } = mesh.userData;
    if (!items) continue;
    items.forEach((item, i) => {
      const blocking = cells.size && item.cells.some((cell) => cells.has(cell));
      if (blocking) {
        mesh.setMatrixAt(i, hidden);
      } else {
        mesh.instanceMatrix.array.set(matrices.subarray(i * 16, i * 16 + 16), i * 16);
        for (const cell of item.cells) footprints[cell] = 1;
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  return footprints;
}

/** Corridor benches and plants (exposed for the interior builder). */
export { MODELS as FURNITURE_MODELS };
