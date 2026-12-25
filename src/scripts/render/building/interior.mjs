/**
 * ==========================================================================
 * Module       : render/building/interior.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-26
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (prepare(): a floor built before it is needed; ceilings computed about five times faster; staircases, openings over the stairwells; furniture, doors and name plates, tiled floors, LED ceilings for the walk; exact room regions from the plans)
 * Description  : Daylight interior of each SUP'COM floor for the cut-away
 *                3D view, generated from assets/campus/supcom.json:
 *                floor slab with each room's floor tinted (room regions of
 *                the plans, shared with the router),
 *                walls cut at CUT_HEIGHT with a dark section line on top,
 *                door swings, stair treads, glass lift shafts and the four
 *                amphitheatres with tiers rising away from a stage, seat
 *                rows, a lectern and a board. The plans give no furniture:
 *                the amphitheatre seating is a plausible layout, not a survey.
 *                Floors are built on first display (fast start-up).
 *                WebGPU only. Local frame: x = east, y = north → world (x, h, −y).
 * ==========================================================================
 */

import * as THREE from 'three';
import { Soup, UP } from './mesh-soup.mjs';
import { FurnitureLayout, clearFurnitureAlong } from './furniture.mjs';
import { buildDoorways } from './doorways.mjs';
import { buildStairs } from './stairs.mjs';
import { insideStairwell } from '../../core/stairwells.mjs';
import { createFloorTexture, createWallTexture, createCeilingTextures, FLOOR_TILE, CEILING_TILE, WALL_TILE } from './interior-textures.mjs';
import { roomTypeOf } from '../../core/room-types.mjs';

/** Height at which walls (and the exterior) are cut in the cut-away view. */
export const CUT_HEIGHT = 2.2;
/** Wall height for the first-person walk (under the ceiling). */
export const FULL_HEIGHT = 3.2;

const SLAB = 0.15;            // interior floor level above the floor base (over the forecourt paving)
const WALL_CAP = 0.14;        // width of the dark section line on top of the walls

const COLOR = {
  corridor: 0xd3d4d6,
  /** Floor tint per room type (multiplies the tile texture) */
  floors: {
    classroom: 0xe8dcc4,
    office: 0xc59f74,
    meeting: 0xc59f74,
    lab: 0xdce4ea,
    library: 0xbd966a,
    cafeteria: 0xece6da,
    storage: 0xbcbcbc,
    sanitary: 0xd9e3ea,
    amphi: 0xb8946a
  },
  wall: 0xf4f3ef,
  section: 0x4b5563,
  door: 0x9c6b3e,
  tread: 0x9aa0a6,
  glass: 0x9cc7e6,
  tierTop: 0xb8946a,
  tierSide: 0x8d6b47,
  stage: 0x6b4f35,
  seat: 0x9b2c2c,
  board: 0xf8fafc,
  lectern: 0x5b4636
};

const AMPHI = {
  stageDepth: 3.5,   // flat stage nearest the tower centre (m)
  rowDepth: 0.9,     // depth of one tier (m)
  maxRise: 1.7,      // highest tier above the stage floor (m)
  seatSpacing: 0.56
};

const colorOf = (hex) => new THREE.Color(hex).toArray();

export class BuildingInterior {
  /**
   * @param {import('../../core/building.mjs').BuildingMap} campus – Campus model.
   */
  constructor(buildingMap) {
    this.buildingMap = buildingMap;
    this.group = new THREE.Group();
    this.group.name = 'campusInterior';
    /** @type {Map<number, THREE.Group>} level → built floor */
    this.levels = new Map();
    /** @type {Map<number, Uint8Array>} level → cells covered by furniture (walk collisions) */
    this.footprints = new Map();
    this.furniture = new FurnitureLayout(buildingMap);
    /** Wall height above the floor base (cut-away: CUT_HEIGHT, walk: FULL_HEIGHT). */
    this.wallHeight = CUT_HEIGHT;
    this.ceilings = false;
    this.materials = {
      slab: new THREE.MeshStandardMaterial({ vertexColors: true, map: createFloorTexture(), roughness: 0.55, metalness: 0.02 }),
      wall: new THREE.MeshStandardMaterial({ map: createWallTexture(), roughness: 0.85, side: THREE.DoubleSide }),
      section: new THREE.MeshStandardMaterial({ color: COLOR.section, roughness: 0.9, side: THREE.DoubleSide }),
      door: new THREE.LineBasicMaterial({ color: COLOR.door }),
      tread: new THREE.MeshStandardMaterial({ color: COLOR.tread, roughness: 0.8, side: THREE.DoubleSide }),
      glass: new THREE.MeshStandardMaterial({ color: COLOR.glass, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.35, depthWrite: false }),
      tier: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }),
      seat: new THREE.MeshStandardMaterial({ color: COLOR.seat, roughness: 0.8 }),
      board: new THREE.MeshStandardMaterial({ color: COLOR.board, roughness: 0.4, side: THREE.DoubleSide }),
      lectern: new THREE.MeshStandardMaterial({ color: COLOR.lectern, roughness: 0.6 }),
      ceiling: (() => {
        const { map, emissiveMap } = createCeilingTextures();
        return new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.9, side: THREE.BackSide });
      })()
    };
  }

  /**
   * setWallHeight
   * -------------
   * Cut-away (CUT_HEIGHT) or full walls with ceilings (first-person walk).
   * Walls are built one unit tall and scaled, so this is instant.
   */
  setWallHeight(height, { ceilings = false } = {}) {
    this.wallHeight = height;
    this.ceilings = ceilings;
    for (const group of this.levels.values()) this.#applyHeight(group);
  }

  #applyHeight(group) {
    const { rig, ceiling, plates } = group.userData;
    if (rig) rig.scale.y = this.wallHeight - SLAB;
    if (ceiling) ceiling.visible = this.ceilings;
    if (plates) plates.visible = this.ceilings; // plates hang above the doors: full walls only
    this.materials.section.visible = !this.ceilings; // the dark cut line only shows in the cut-away
  }

  /** @returns {Uint8Array|null} Cells of a floor covered by furniture (built floors only). */
  footprintsOf(level) {
    if (!this.levels.has(level)) this.#buildLevel(level);
    return this.footprints.get(level) || null;
  }

  /** @returns {import('./doorways.mjs').DoorSet|null} Doors of a floor (built floors only). */
  doorsOf(level) {
    const group = this.levels.get(level);
    return (group && group.userData.doors) || null;
  }

  /**
   * Keeps a route clear on a floor: furniture standing on `cells` is hidden.
   * @param {number} level
   * @param {Set<number>} cells – Empty set: every piece back.
   * @returns {Uint8Array|null} Footprints of the furniture left (walk collisions).
   */
  clearFurnitureAlong(level, cells) {
    if (!this.levels.has(level)) this.#buildLevel(level);
    const furniture = this.levels.get(level).userData.furniture;
    return furniture ? clearFurnitureAlong(furniture, cells) : this.footprints.get(level) || null;
  }

  /** Builds a floor without showing it: on the stairs it is needed at once. */
  prepare(level) {
    if (!this.buildingMap.levels.includes(level) || this.levels.has(level)) return;
    this.#buildLevel(level);
    this.levels.get(level).visible = false;
  }

  /**
   * show
   * ----
   * @param {number[]} levels – Floors to display (built on first use).
   */
  show(levels) {
    for (const level of levels) if (!this.levels.has(level)) this.#buildLevel(level);
    for (const [level, group] of this.levels) group.visible = levels.includes(level);
  }

  /** @returns {THREE.Mesh[]} Floor slabs of the displayed floors (tap to place). */
  get pickTargets() {
    return [...this.levels.values()].filter((group) => group.visible).map((group) => group.userData.slab).filter(Boolean);
  }

  // ---------------------------------------------------------------------------
  // One floor
  // ---------------------------------------------------------------------------

  #buildLevel(level) {
    const buildingMap = this.buildingMap;
    const floor = buildingMap.getFloor(level);
    const group = new THREE.Group();
    group.name = `interior-${level}`;
    this.levels.set(level, group);
    this.group.add(group);
    if (!floor) return;

    const base = level * buildingMap.floorHeight;
    const rooms = this.#findRooms(level);

    const slab = this.#buildSlab(level, base, rooms);
    if (slab) {
      group.add(slab);
      group.userData.slab = slab;
    }
    // Walls, section caps and lift shafts live in a rig scaled to the wall height
    const rig = new THREE.Group();
    rig.position.y = base + SLAB;
    rig.add(...this.#buildWalls([...(floor.walls || []), ...(floor.columns || [])]));
    for (const lift of floor.lifts || []) rig.add(this.#buildLift(lift));
    group.add(rig);
    group.userData.rig = rig;
    const ceiling = this.#buildCeiling(level, base);
    if (ceiling) {
      group.add(ceiling);
      group.userData.ceiling = ceiling;
    }
    group.add(this.#buildLines(floor.doors || [], base + SLAB + 0.02, this.materials.door));
    // Staircases up to the next floor (real flights); tread lines of the plan
    // only where no stairwell was found
    const stairs = buildStairs(buildingMap, level);
    if (stairs) group.add(stairs);
    const wells = buildingMap.stairwells.filter((w) => w.level === level || w.level === level - 1);
    const loose = (floor.stairs || []).filter((part) => !wells.some((w) => insideStairwell(w, part[0], part[1], 0.5)));
    const treads = this.#buildTreads(loose, base);
    if (treads) group.add(treads);
    for (const room of rooms.list.filter((r) => r.place.kind === 'amphi')) group.add(this.#buildAmphitheatre(room, rooms, base));

    // Furniture of every room and the doors with their name plates
    const furnished = this.furniture.build(level, rooms, floor.doorways || []);
    group.add(furnished.group);
    group.userData.furniture = furnished.group;
    this.footprints.set(level, furnished.footprints);
    const doorways = buildDoorways(buildingMap, level);
    group.add(doorways.group);
    group.userData.plates = doorways.plates;
    group.userData.doors = doorways.doors;

    group.traverse((child) => {
      if (child.isMesh && child.material !== this.materials.glass && child.material !== this.materials.ceiling) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    this.#applyHeight(group);
  }

  /**
   * Ceiling just under the top of the full walls: every indoor cell, grown
   * by 0.75 m into the wall cells (never over outdoor cells), so it meets
   * every wall without a gap.
   */
  #buildCeiling(level, base) {
    const { width, height, res, minX, minY } = this.buildingMap;
    const floorIndex = this.buildingMap.levels.indexOf(level);
    const cells = this.buildingMap.cells[floorIndex];
    const above = this.buildingMap.cells[floorIndex + 1] || null;
    const indoor = (v) => v > 0 && v <= 4;
    // Roofed: indoor cells, and outdoor cells with the floor above over them
    // (covered galleries and porches between the blocks)
    const wellsUp = this.buildingMap.stairwells.filter((w) => w.level === level);
    const inWell = new Uint8Array(width * height);
    if (wellsUp.length) {
      for (let i = 0; i < inWell.length; i++) {
        const [x, y] = this.buildingMap.cellCentre(i);
        if (wellsUp.some((w) => insideStairwell(w, x, y, -0.05))) inWell[i] = 1;
      }
    }
    // Inside the floor's outline (the walls of the exterior model): roofed,
    // even where the plan marks the floor as outdoor (glazed halls)
    const inOutline = outlineMask(this.buildingMap, level);
    const roofed = new Uint8Array(width * height); // each cell is looked at many times below: decided once
    for (let i = 0; i < roofed.length; i++) {
      if (!inWell[i] && (indoor(cells[i]) || (cells[i] > 4 && (inOutline[i] || (above !== null && above[i] > 0))))) roofed[i] = 1;
    }
    const covered = new Uint8Array(width * height);
    const GROW = 3;
    for (let cy = 0; cy < height; cy++) {
      for (let cx = 0; cx < width; cx++) {
        const i = cy * width + cx;
        if (roofed[i]) { covered[i] = 1; continue; }
        if (cells[i] !== 0 || inWell[i]) continue; // open outdoor: sky; stairwell: open to the floor above
        search: for (let dy = -GROW; dy <= GROW; dy++) {
          const y = cy + dy;
          if (y < 0 || y >= height) continue;
          for (let dx = -GROW; dx <= GROW; dx++) {
            const x = cx + dx;
            if (x >= 0 && x < width && roofed[y * width + x]) { covered[i] = 1; break search; }
          }
        }
      }
    }
    // Close cracks and notches between roofed areas (≈ 1.5 m), never over a stairwell
    closeMask(covered, width, height, 3);
    for (let i = 0; i < covered.length; i++) if (inWell[i]) covered[i] = 0;
    const soup = new Soup();
    const y = base + FULL_HEIGHT - 0.03;
    for (let cy = 0; cy < height; cy++) {
      let cx = 0;
      while (cx < width) {
        if (!covered[cy * width + cx]) { cx++; continue; }
        const start = cx;
        while (cx < width && covered[cy * width + cx]) cx++;
        const x0 = minX + start * res;
        const x1 = minX + cx * res;
        const y0 = minY + cy * res;
        const y1 = y0 + res;
        soup.quad([x0, y, -y0], [x1, y, -y0], [x1, y, -y1], [x0, y, -y1], [UP, UP], [x0 / CEILING_TILE, y0 / CEILING_TILE, x1 / CEILING_TILE, y1 / CEILING_TILE]);
      }
    }
    return soup.empty ? null : new THREE.Mesh(soup.geometry(), this.materials.ceiling);
  }

  /**
   * Room regions of the plan (closed by walls and door symbols, exported by
   * scripts/build-campus.mjs and also used by the router).
   *
   * @returns {{map: Uint8Array, list: {place, index, cells: number[]}[]}}
   */
  #findRooms(level) {
    const buildingMap = this.buildingMap;
    const floorIndex = buildingMap.levels.indexOf(level);
    const map = buildingMap.roomCells[floorIndex] || new Uint8Array(buildingMap.cellsPerFloor);
    const ids = buildingMap.roomIds[floorIndex] || [];
    const cells = ids.map(() => []);
    for (let i = 0; i < map.length; i++) if (map[i]) cells[map[i] - 1].push(i);
    const list = ids
      .map((id, k) => ({ place: buildingMap.getPlace(id), index: k + 1, cells: cells[k] }))
      .filter((room) => room.place && room.cells.length);
    return { map, list };
  }

  /** Floor slab: one quad per run of cells of the same room (or corridor) along a row. */
  #buildSlab(level, base, rooms) {
    const buildingMap = this.buildingMap;
    const { width, height, res, minX, minY } = buildingMap;
    const cells = buildingMap.cells[buildingMap.levels.indexOf(level)];
    const corridor = colorOf(COLOR.corridor);
    const profileTypes = (buildingMap.profile && buildingMap.profile.roomTypes) || {};
    const tintOf = new Map(rooms.list.map((room) => [room.index, colorOf(COLOR.floors[roomTypeOf(room.place, profileTypes)] || COLOR.floors.classroom)]));
    const soup = new Soup();
    const y = base + SLAB;
    const wellsBelow = buildingMap.stairwells.filter((w) => w.level === level - 1);
    const open = (i) => {
      if (!wellsBelow.length) return false;
      const [x, yy] = buildingMap.cellCentre(i);
      return wellsBelow.some((w) => insideStairwell(w, x, yy, -0.05));
    };
    for (let cy = 0; cy < height; cy++) {
      let cx = 0;
      while (cx < width) {
        const i = cy * width + cx;
        if (!(cells[i] > 0 && cells[i] <= 4) || open(i)) { cx++; continue; }
        const key = rooms.map[i];
        const start = cx;
        while (cx < width) {
          const j = cy * width + cx;
          if (!(cells[j] > 0 && cells[j] <= 4) || rooms.map[j] !== key || open(j)) break;
          cx++;
        }
        const x0 = minX + start * res;
        const x1 = minX + cx * res;
        const y0 = minY + cy * res;
        const y1 = y0 + res;
        const color = (key && tintOf.get(key)) || corridor;
        soup.quad([x0, y, -y0], [x1, y, -y0], [x1, y, -y1], [x0, y, -y1], [UP, UP], [x0 / FLOOR_TILE, y0 / FLOOR_TILE, x1 / FLOOR_TILE, y1 / FLOOR_TILE], color);
      }
    }
    if (soup.empty) return null;
    const mesh = new THREE.Mesh(soup.geometry(), this.materials.slab);
    mesh.userData.level = level;
    return mesh;
  }

  /**
   * Walls as vertical faces one unit tall (the rig scales them to the wall
   * height), with a dark section line on top.
   */
  #buildWalls(parts) {
    const faces = new Soup();
    const caps = new Soup();
    const y0 = 0;
    const y1 = 1;
    for (const part of parts) {
      for (let i = 0; i + 3 < part.length; i += 2) {
        const ax = part[i]; const ay = part[i + 1];
        const bx = part[i + 2]; const by = part[i + 3];
        const length = Math.hypot(bx - ax, by - ay);
        if (length < 1e-3) continue;
        const nx = (by - ay) / length;
        const ny = -(bx - ax) / length;
        const normal = [nx, 0, -ny];
        faces.quad([ax, y0, -ay], [bx, y0, -by], [bx, y1, -by], [ax, y1, -ay], [normal, normal], [0, 0, length / WALL_TILE, 1]);
        const w = WALL_CAP / 2;
        const top = y1 + 0.002;
        caps.quad(
          [ax - nx * w, top, -(ay - ny * w)], [bx - nx * w, top, -(by - ny * w)],
          [bx + nx * w, top, -(by + ny * w)], [ax + nx * w, top, -(ay + ny * w)],
          [UP, UP]
        );
      }
    }
    return [new THREE.Mesh(faces.geometry(), this.materials.wall), new THREE.Mesh(caps.geometry(), this.materials.section)];
  }

  #buildLines(parts, height, material) {
    const positions = [];
    for (const part of parts) {
      for (let i = 0; i + 3 < part.length; i += 2) {
        positions.push(part[i], height, -part[i + 1], part[i + 2], height, -part[i + 3]);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return new THREE.LineSegments(geometry, material);
  }

  /** Stair treads: the plan's tread lines as low concrete bars. */
  #buildTreads(parts, base) {
    const soup = new Soup();
    for (const part of parts) {
      for (let i = 0; i + 3 < part.length; i += 2) {
        const a = [part[i], part[i + 1]];
        const b = [part[i + 2], part[i + 3]];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
        soup.box(a, b, 0.07, base + SLAB, base + SLAB + 0.16);
      }
    }
    return soup.empty ? null : new THREE.Mesh(soup.geometry(), this.materials.tread);
  }

  /** Glass lift shaft over the lift outline of the plan (unit height, scaled by the rig). */
  #buildLift(part) {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (let i = 0; i + 1 < part.length; i += 2) {
      minX = Math.min(minX, part[i]); maxX = Math.max(maxX, part[i]);
      minY = Math.min(minY, part[i + 1]); maxY = Math.max(maxY, part[i + 1]);
    }
    const shaft = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(maxX - minX, 0.5), 1, Math.max(maxY - minY, 0.5)).translate(0, 0.5, 0),
      this.materials.glass
    );
    shaft.position.set((minX + maxX) / 2, 0, -(minY + maxY) / 2);
    return shaft;
  }

  // ---------------------------------------------------------------------------
  // Amphitheatres
  // ---------------------------------------------------------------------------

  /**
   * Fan-shaped amphitheatre: stage on the side of the tower centre, tiers
   * rising outward in arcs around that centre, seat rows on each tier.
   */
  #buildAmphitheatre(room, rooms, base) {
    const buildingMap = this.buildingMap;
    const { width, res, minX, minY } = buildingMap;
    const group = new THREE.Group();
    group.name = `amphi-${room.place.id}`;
    const block = buildingMap.blocks.find((b) => b.id === room.place.block) || { x: room.place.x, y: room.place.y };
    const centre = (i) => {
      const x = i % width;
      return [minX + (x + 0.5) * res, minY + ((i - x) / width + 0.5) * res];
    };
    const radius = (i) => {
      const [x, y] = centre(i);
      return Math.hypot(x - block.x, y - block.y);
    };
    let rMin = Infinity;
    let rMax = 0;
    for (const i of room.cells) {
      const r = radius(i);
      rMin = Math.min(rMin, r);
      rMax = Math.max(rMax, r);
    }
    const rows = Math.max(1, Math.floor((rMax - rMin - AMPHI.stageDepth) / AMPHI.rowDepth));
    const rise = Math.min(0.17, AMPHI.maxRise / rows);
    const tierOf = (r) => (r - rMin < AMPHI.stageDepth ? -1 : Math.min(rows - 1, Math.floor((r - rMin - AMPHI.stageDepth) / AMPHI.rowDepth)));
    const floorY = base + SLAB;
    const heightOf = (tier) => (tier < 0 ? 0.3 : 0.08 + rise * (tier + 1));

    // Tiers and stage: boxes over runs of cells of the same tier along each row
    const soup = new Soup();
    const top = colorOf(COLOR.tierTop);
    const stage = colorOf(COLOR.stage);
    const byRow = new Map();
    for (const i of room.cells) {
      const y = Math.floor(i / width);
      if (!byRow.has(y)) byRow.set(y, []);
      byRow.get(y).push(i % width);
    }
    const stageCells = [];
    for (const [cy, xs] of byRow) {
      xs.sort((a, b) => a - b);
      let k = 0;
      while (k < xs.length) {
        const startX = xs[k];
        const tier = tierOf(radius(cy * width + startX));
        let endX = startX;
        while (k + 1 < xs.length && xs[k + 1] === endX + 1 && tierOf(radius(cy * width + xs[k + 1])) === tier) {
          k++;
          endX = xs[k];
        }
        k++;
        const y = minY + (cy + 0.5) * res;
        const a = [minX + startX * res, y];
        const b = [minX + (endX + 1) * res, y];
        soup.box(a, b, res, floorY, floorY + heightOf(tier), tier < 0 ? stage : top);
        if (tier < 0) for (let x = startX; x <= endX; x++) stageCells.push(cy * width + x);
      }
    }
    group.add(new THREE.Mesh(soup.geometry(), this.materials.tier));

    // Seat rows along each tier's arc (only where the room is, away from walls)
    const inRoom = (x, y) => {
      const cx = Math.floor((x - minX) / res);
      const cy = Math.floor((y - minY) / res);
      return rooms.map[cy * width + cx] === room.index;
    };
    const seats = [];
    for (let tier = 0; tier < rows; tier++) {
      const r = rMin + AMPHI.stageDepth + (tier + 0.45) * AMPHI.rowDepth;
      const step = AMPHI.seatSpacing / r;
      for (let angle = -Math.PI; angle < Math.PI; angle += step) {
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        const x = block.x + dx * r;
        const y = block.y + dy * r;
        // the seat and the space around it must be inside the amphitheatre
        if (!inRoom(x, y) || !inRoom(x + dx * 0.4, y + dy * 0.4) || !inRoom(x - dx * 0.4, y - dy * 0.4)
          || !inRoom(x - dy * 0.35, y + dx * 0.35) || !inRoom(x + dy * 0.35, y - dx * 0.35)) continue;
        seats.push({ x, y, yaw: Math.atan2(dx, -dy), h: floorY + heightOf(tier) });
      }
    }
    if (seats.length) {
      const seatMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 0.08, 0.44).translate(0, 0.44, 0), this.materials.seat, seats.length);
      const backMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 0.5, 0.06).translate(0, 0.7, 0.2), this.materials.seat, seats.length);
      const matrix = new THREE.Matrix4();
      const rotation = new THREE.Quaternion();
      const one = new THREE.Vector3(1, 1, 1);
      seats.forEach((seat, index) => {
        rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), seat.yaw);
        matrix.compose(new THREE.Vector3(seat.x, seat.h, -seat.y), rotation, one);
        seatMesh.setMatrixAt(index, matrix);
        backMesh.setMatrixAt(index, matrix);
      });
      group.add(seatMesh, backMesh);
    }

    // Board and lectern on the stage, facing the seats
    if (stageCells.length) {
      let sx = 0;
      let sy = 0;
      for (const i of stageCells) {
        const [x, y] = centre(i);
        sx += x;
        sy += y;
      }
      sx /= stageCells.length;
      sy /= stageCells.length;
      const dx = sx - block.x;
      const dy = sy - block.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      const yaw = Math.atan2(ux, -uy); // local +z → toward the seats
      const stageTop = floorY + heightOf(-1);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.2), this.materials.board);
      board.position.set(sx - ux * 1.2, stageTop + 1.3, -(sy - uy * 1.2));
      board.rotation.y = yaw;
      const lectern = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 0.5).translate(0, 0.55, 0), this.materials.lectern);
      lectern.position.set(sx + ux * 0.6 + uy * 1.6, stageTop, -(sy + uy * 0.6 - ux * 1.6));
      lectern.rotation.y = yaw;
      group.add(board, lectern);
    }
    return group;
  }
}

/**
 * Cells inside a floor's outline polygons (outer rings minus holes), by
 * scanlines over the grid rows (even–odd rule).
 * @returns {Uint8Array}
 */
function outlineMask(buildingMap, level) {
  const { width, height, res, minX, minY } = buildingMap;
  const mask = new Uint8Array(width * height);
  const floor = buildingMap.getFloor(level);
  const rings = [];
  for (const polygon of (floor && floor.outline) || []) {
    rings.push(polygon.outer, ...(polygon.holes || []));
  }
  if (!rings.length) return mask;
  for (let cy = 0; cy < height; cy++) {
    const y = minY + (cy + 0.5) * res;
    const xs = [];
    for (const ring of rings) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const x0 = ring[i * 2]; const y0 = ring[i * 2 + 1];
        const x1 = ring[((i + 1) % n) * 2]; const y1 = ring[((i + 1) % n) * 2 + 1];
        if ((y0 <= y) !== (y1 <= y)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - minX) / res - 0.5));
      const to = Math.min(width - 1, Math.floor((xs[k + 1] - minX) / res - 0.5));
      for (let cx = from; cx <= to; cx++) mask[cy * width + cx] = 1;
    }
  }
  return mask;
}

/**
 * Morphological closing of a grid mask (dilate then erode by r cells,
 * square neighbourhood, separable passes): fills gaps up to 2r cells wide.
 */
function closeMask(mask, width, height, r) {
  const pass = (source, horizontal, keepIf) => {
    const out = new Uint8Array(source.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let any = 0;
        let all = 1;
        for (let d = -r; d <= r; d++) {
          const xx = horizontal ? x + d : x;
          const yy = horizontal ? y : y + d;
          const v = xx >= 0 && xx < width && yy >= 0 && yy < height ? source[yy * width + xx] : 0;
          any |= v;
          all &= v;
        }
        out[y * width + x] = keepIf === 'any' ? any : all;
      }
    }
    return out;
  };
  const dilated = pass(pass(mask, true, 'any'), false, 'any');
  const closed = pass(pass(dilated, true, 'all'), false, 'all');
  for (let i = 0; i < mask.length; i++) mask[i] = mask[i] | closed[i];
}
