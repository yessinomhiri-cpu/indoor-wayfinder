/**
 * ==========================================================================
 * Module       : core/building.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (the open air around the building and its exits: one per doorway of an outside door, routable like a place; stairwells; stair halls and lift shafts out of the rooms)
 * Description  : Data model of one building, independent of SUP'COM: places,
 *                floors, stair / lift connectors, doors with a state, room
 *                regions and the walkable grid of every floor, plus
 *                conversions between local metres and GPS coordinates.
 *                Building-specific facts (name, entrance, QR aliases) come
 *                from the building profile. The exits (ways out to the open
 *                air) are found from the doors and the grid.
 * ==========================================================================
 */

import { findStairwells, liftShafts, insideStairwell } from './stairwells.mjs';

/**
 * An outdoor area of the ground floor at least this share of the largest
 * one is the open air; a smaller one is an inner courtyard closed by the
 * building (no way out ends there).
 */
export const OPEN_AIR_SHARE = 0.25;

/** How far past a doorway an exit lies (metres): clear of the door, in the open air. */
export const EXIT_DEPTH = 1.5;

// ===========================================================================
// BuildingMap – data model of one building (any building)
// ===========================================================================

export class BuildingMap {
  /**
   * @param {Object} data – Plan data (assets/buildings/<id>/map.json).
   * @param {Object} [profile] – Building profile (assets/buildings/<id>/building.json):
   *        name, entrance, aliases, exterior look, access rules.
   */
  constructor(data, profile = {}) {
    this.data = data;
    this.profile = profile;
    this.origin = data.origin;
    this.kx = data.metresPerDegree.lon;
    this.ky = data.metresPerDegree.lat;
    this.floors = data.floors;
    this.levels = data.floors.map((floor) => floor.level);
    this.floorHeight = data.floorHeight;
    this.blocks = data.blocks;
    this.connectors = data.connectors;
    /** Doors with a state (outside doors of the ground floor, …). */
    this.doors = data.doors || [];

    const grid = data.grid;
    this.res = grid.res;
    this.minX = grid.minX;
    this.minY = grid.minY;
    this.width = grid.width;
    this.height = grid.height;
    this.cellsPerFloor = grid.width * grid.height;
    this.cells = grid.floors.map((runs) => decodeRuns(runs, this.cellsPerFloor));
    // Room regions (closed by walls and door symbols): 0 = corridor / hall,
    // k = room roomIds[floor][k - 1]
    this.roomCells = (grid.rooms || []).map((floor) => decodeRuns(floor.runs, this.cellsPerFloor));
    this.roomIds = (grid.rooms || []).map((floor) => floor.ids);
    /** Stairwells (3D flights, walk climbs) found from the tread lines of the plans. */
    this.stairwells = findStairwells(this);
    this.#freeConnectorCells();
    this.#burnWalls();

    /** @type {Map<string, Object>} */
    this.places = new Map();
    for (const place of data.places) this.places.set(place.id, { ...place });
    for (const place of data.places) {
      if (place.code && place.code !== place.id) this.aliases.set(place.code, place.id);
    }
    // Short QR aliases declared by the building profile (e.g. ENTREE → ENTREE_PRINCIPALE)
    for (const [alias, id] of Object.entries(profile.aliases || {})) this.aliases.set(alias.toUpperCase(), id);
  }

  /**
   * The plan's wall lines, burnt into the walkable grid: the import's
   * rasterization sometimes leaves the last cell of a wall open, and routes
   * then slipped through the wall's tip. Walls drawn across a door opening
   * (door symbol or outside entrance) are doors and stay open.
   */
  #burnWalls() {
    this.levels.forEach((level, floorIndex) => {
      const floor = this.floors[floorIndex];
      const cells = this.cells[floorIndex];
      const openings = [
        ...(floor.doorways || []),
        ...this.doors.filter((door) => door.level === level).flatMap((door) => door.openings || [])
      ];
      // Loose ends of the wall lines (not shared with another wall)
      const endKey = (x, y) => `${Math.round(x * 4)},${Math.round(y * 4)}`;
      const count = new Map();
      for (const part of floor.walls || []) {
        for (const k of [endKey(part[0], part[1]), endKey(part[part.length - 2], part[part.length - 1])]) count.set(k, (count.get(k) || 0) + 1);
      }
      // Cells within 0.5 m of a loose end
      const tips = new Set();
      for (const part of floor.walls || []) {
        for (const [ex, ey, nx, ny] of [[part[0], part[1], part[2], part[3]], [part[part.length - 2], part[part.length - 1], part[part.length - 4], part[part.length - 3]]]) {
          if (count.get(endKey(ex, ey)) !== 1) continue;
          const length = Math.hypot(nx - ex, ny - ey) || 1;
          for (let d = 0; d <= Math.min(0.5, length); d += 0.1) {
            tips.add(endKey(ex + ((nx - ex) * d) / length, ey + ((ny - ey) * d) / length));
          }
        }
      }
      for (const part of floor.walls || []) {
        for (let i = 0; i + 3 < part.length; i += 2) {
          const [x0, y0, x1, y1] = [part[i], part[i + 1], part[i + 2], part[i + 3]];
          const length = Math.hypot(x1 - x0, y1 - y0);
          if (length < 1e-3) continue;
          const steps = Math.ceil(length / 0.1);
          for (let k = 0; k <= steps; k++) {
            const x = x0 + ((x1 - x0) * k) / steps;
            const y = y0 + ((y1 - y0) * k) / steps;
            if (openings.some((o) => Math.hypot(o.x - x, o.y - y) < o.width / 2 + 0.05)) continue;
            const cell = this.cellIndex(x, y);
            if (cell < 0 || !(cells[cell] > 0 && cells[cell] <= 4)) continue;
            // Only a wall's tip: the cell carries the line on from a blocked
            // neighbour (open gaps between two walls stay open)
            const [cx, cy] = this.cellCentre(cell);
            if (distanceToLine(cx, cy, x0, y0, x1, y1) > 0.13) continue;
            const w = this.width;
            const blockedNear = [-1, 1, -w, w].some((d) => cells[cell + d] === 0);
            const blockedFar = [-1, 1, -w, w].filter((d) => cells[cell + d] === 0).length;
            if (blockedNear && blockedFar <= 2 && tips.has(endKey(x, y))) cells[cell] = 0;
          }
        }
      }
    });
  }

  /**
   * Stair halls and lift shafts are not part of any room: the room regions
   * of the plan import sometimes wrap them (a classroom "containing" the
   * stairs), which put furniture on the stairs and a room around them.
   */
  #freeConnectorCells() {
    this.levels.forEach((level, floorIndex) => {
      const rooms = this.roomCells[floorIndex];
      if (!rooms) return;
      const wells = this.stairwells.filter((s) => s.level === level || s.level === level - 1);
      const shafts = liftShafts(this.floors[floorIndex]);
      if (!wells.length && !shafts.length) return;
      for (let i = 0; i < rooms.length; i++) {
        if (!rooms[i]) continue;
        const [x, y] = this.cellCentre(i);
        if (wells.some((s) => insideStairwell(s, x, y, 0.4))
          || shafts.some((b) => x > b.minX - 0.5 && x < b.maxX + 0.5 && y > b.minY - 0.5 && y < b.maxY + 0.5)) rooms[i] = 0;
      }
    });
  }

  /** @returns {string} Building name (profile, else plan data). */
  get name() {
    return this.profile.name || this.data.name || 'Bâtiment';
  }

  /** @returns {string|null} Id of the main entrance place (profile, else first place). */
  get entranceId() {
    const id = this.profile.entrance;
    if (id && this.getPlace(id)) return this.getPlace(id).id;
    const first = this.getPlaces().find((place) => place.kind === 'entrance') || this.getPlaces()[0];
    return first ? first.id : null;
  }

  /** @returns {string} Floor name, e.g. "Rez-de-chaussée", "Étage 2". */
  levelName(level) {
    const floor = this.getFloor(level);
    return (floor && floor.name) || (level === 0 ? 'Rez-de-chaussée' : `Étage ${level}`);
  }

  /** @returns {string} Short floor name, e.g. "RDC", "E2". */
  levelShort(level) {
    const floor = this.getFloor(level);
    return (floor && floor.short) || (level === 0 ? 'RDC' : `E${level}`);
  }

  /** @returns {Object|null} Door by id. */
  getDoor(id) {
    return this.doors.find((door) => door.id === id) || null;
  }

  /** @returns {Object|null} Door whose cells include this cell (lazy index). */
  doorAtCell(level, cell) {
    if (!this.doorIndex) {
      this.doorIndex = new Map();
      for (const door of this.doors) {
        for (const c of door.cells || []) this.doorIndex.set(`${door.level}:${c}`, door);
      }
    }
    return this.doorIndex.get(`${level}:${cell}`) || null;
  }

  /** @type {Map<string, string>} alternative QR payloads → place ids */
  aliases = new Map();

  /**
   * getPlace
   * --------
   * @param {string} id – Place id, room code, alias, or the id of an exit
   *        (see exits: an evacuation route goes to it like to a place).
   * @returns {Object|null}
   */
  getPlace(id) {
    if (!id) return null;
    const key = String(id).trim().toUpperCase();
    return this.places.get(key) || this.places.get(this.aliases.get(key)) || this.getExit(key);
  }

  /**
   * getExit
   * -------
   * @param {string} id – Exit id (« PORTE_B_6 », « PORTE_A_1/2 »), any case.
   * @returns {Object|null} The exit (see exits); the exits are only looked
   *          for when the id names a door.
   */
  getExit(id) {
    if (!id) return null;
    const key = String(id).trim().toUpperCase();
    const doorId = key.split('/')[0];
    if (!this.doors.some((door) => String(door.id).toUpperCase() === doorId)) return null;
    if (!this.exitIndex) this.exitIndex = new Map(this.exits.map((exit) => [exit.id.toUpperCase(), exit]));
    return this.exitIndex.get(key) || null;
  }

  /** @returns {Object[]} All places. */
  getPlaces() {
    return [...this.places.values()];
  }

  /** @returns {Object|null} Floor by level. */
  getFloor(level) {
    return this.floors.find((floor) => floor.level === level) || null;
  }

  /**
   * renamePlace
   * -----------
   * Applies a surveyed room name (survey mode / committed names file).
   */
  renamePlace(id, name) {
    const place = this.getPlace(id);
    if (!place || !name) return false;
    if (place.originalName === undefined) {
      place.originalName = place.name;
      place.originalSurveyed = Boolean(place.surveyed);
    }
    place.name = name;
    place.surveyed = true;
    return true;
  }

  /** Restores the names from the data file (before re-applying a survey). */
  resetSurveyNames() {
    for (const place of this.places.values()) {
      if (place.originalName === undefined) continue;
      place.name = place.originalName;
      place.surveyed = place.originalSurveyed;
    }
  }

  // ----- Coordinates ------------------------------------------------------

  /** @returns {[number, number]} Local metres (x east, y north). */
  toLocal(lat, lon) {
    return [(lon - this.origin.lon) * this.kx, (lat - this.origin.lat) * this.ky];
  }

  /** @returns {{lat:number, lon:number}} GPS coordinates of a local point. */
  toLatLon(x, y) {
    return { lat: this.origin.lat + y / this.ky, lon: this.origin.lon + x / this.kx };
  }

  /** @returns {boolean} True when the point lies on the routing grid. */
  isOnGrid(x, y) {
    const cx = Math.floor((x - this.minX) / this.res);
    const cy = Math.floor((y - this.minY) / this.res);
    return cx >= 0 && cy >= 0 && cx < this.width && cy < this.height;
  }

  // ----- Grid -------------------------------------------------------------

  cellIndex(x, y) {
    const cx = Math.floor((x - this.minX) / this.res);
    const cy = Math.floor((y - this.minY) / this.res);
    if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) return -1;
    return cy * this.width + cx;
  }

  cellCentre(index) {
    const cx = index % this.width;
    const cy = (index - cx) / this.width;
    return [this.minX + (cx + 0.5) * this.res, this.minY + (cy + 0.5) * this.res];
  }

  /** @returns {number} Walkable class 0–4 (0 = blocked). */
  walkClass(level, index) {
    const floorIndex = this.levels.indexOf(level);
    if (floorIndex < 0 || index < 0) return 0;
    const value = this.cells[floorIndex][index];
    return value > 4 ? value - 4 : value;
  }

  /** @returns {number} Room index of a cell on a floor (0 = not in a room). */
  roomIndex(level, index) {
    const floorIndex = this.levels.indexOf(level);
    const rooms = this.roomCells[floorIndex];
    return rooms && index >= 0 ? rooms[index] : 0;
  }

  /** @returns {string|null} Place id of the room containing a cell. */
  roomAt(level, index) {
    const room = this.roomIndex(level, index);
    return room ? this.roomIds[this.levels.indexOf(level)][room - 1] : null;
  }

  /** @returns {boolean} True for outdoor cells (ground floor around the building). */
  isOutdoor(level, index) {
    const floorIndex = this.levels.indexOf(level);
    return floorIndex >= 0 && this.cells[floorIndex][index] > 4;
  }

  // ----- Open air and exits ----------------------------------------------

  /** @returns {number} The ground floor: level of the main door (else of the first door, else the lowest floor). */
  get groundLevel() {
    const door = this.doors.find((d) => d.main) || this.doors[0];
    return door ? door.level : Math.min(...this.levels);
  }

  /**
   * openAir
   * -------
   * The open air around the building: the outdoor cells of the ground floor
   * in a large outdoor area (at least OPEN_AIR_SHARE of the largest one).
   * An inner courtyard closed by the building, a terrace or a balcony is not
   * the open air. Same 8-neighbour moves as the router. Found once.
   *
   * @param {number} level
   * @returns {Uint8Array|null} 1 for the open-air cells; null on the other floors.
   */
  openAir(level) {
    if (level !== this.groundLevel) return null;
    if (this.openAirMask !== undefined) return this.openAirMask;
    const floorIndex = this.levels.indexOf(level);
    this.openAirMask = floorIndex < 0 ? null : openAirOf(this.cells[floorIndex], this.width, this.height);
    return this.openAirMask;
  }

  /** @returns {boolean} True when a point of the plan is in the open air (outside the building). */
  isOpenAir(level, x, y) {
    const open = this.openAir(level);
    const cell = this.cellIndex(x, y);
    return Boolean(open && cell >= 0 && open[cell]);
  }

  /**
   * exits
   * -----
   * The ways out of the building: one per doorway of an outside door that
   * joins the inside to the open air (a door may have several doorways; a
   * door onto an inner courtyard or a gate between two outdoor areas has
   * none). Each exit is a place, kind 'exit', up to EXIT_DEPTH past its
   * doorway, so a route to it crosses the door and ends outside:
   * { id, name, kind, level, x, y, block, door, official }. The id is the
   * door's for its first doorway, « PORTE_X/2 », « PORTE_X/3 »… for the
   * others. Found once, on first use.
   *
   * @returns {Object[]}
   */
  get exits() {
    if (this.exitList) return this.exitList;
    const exits = [];
    for (const door of this.doors) {
      const open = this.openAir(door.level);
      if (!open) continue;
      const cells = this.cells[this.levels.indexOf(door.level)];
      doorwayExits(this, cells, open, new Set(door.cells || [])).forEach((point, k) => exits.push({
        id: k ? `${door.id}/${k + 1}` : door.id,
        name: door.name,
        kind: 'exit',
        level: door.level,
        x: point.x,
        y: point.y,
        block: door.block || null,
        door: door.id,
        official: false
      }));
    }
    this.exitList = exits;
    return exits;
  }

  /**
   * snap
   * ----
   * Nearest walkable cell to a point, preferring cells away from walls.
   *
   * @returns {number} Cell index or -1.
   */
  snap(level, x, y, maxMetres = 12) {
    const floorIndex = this.levels.indexOf(level);
    if (floorIndex < 0) return -1;
    const cells = this.cells[floorIndex];
    const cx0 = Math.floor((x - this.minX) / this.res);
    const cy0 = Math.floor((y - this.minY) / this.res);
    const radius = Math.round(maxMetres / this.res);
    let best = -1;
    let bestScore = Infinity;
    for (let r = 0; r <= radius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = cx0 + dx;
          const cy = cy0 + dy;
          if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) continue;
          const index = cy * this.width + cx;
          const value = cells[index];
          if (!value) continue;
          const klass = value > 4 ? value - 4 : value;
          const score = Math.hypot(dx, dy) + (4 - klass) * 1.5;
          if (score < bestScore) { bestScore = score; best = index; }
        }
      }
      if (best >= 0 && r * 1 > bestScore) break;
    }
    return best;
  }
}

/** Decodes [value, count, value, count, …] runs into a Uint8Array. */
export function decodeRuns(runs, length) {
  const cells = new Uint8Array(length);
  let offset = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const value = runs[i];
    const count = runs[i + 1];
    if (value) cells.fill(value, offset, offset + count);
    offset += count;
  }
  return cells;
}

/**
 * openAirOf
 * ---------
 * Outdoor areas of one floor (cells > 4, 8-neighbour moves, a diagonal needs
 * one free side cell as in the router); the large ones are the open air.
 *
 * @param {Uint8Array} cells – Walkable grid of the floor.
 * @returns {Uint8Array|null} 1 for open-air cells, null without outdoor cells.
 */
export function openAirOf(cells, width, height) {
  const area = new Int32Array(cells.length).fill(-1);
  const sizes = [];
  const stack = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] <= 4 || area[i] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    area[i] = id;
    stack.push(i);
    while (stack.length) {
      const cell = stack.pop();
      size++;
      const cx = cell % width;
      const cy = (cell - cx) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (cells[next] <= 4 || area[next] >= 0) continue;
          if (dx && dy && !cells[cy * width + nx] && !cells[ny * width + cx]) continue;
          area[next] = id;
          stack.push(next);
        }
      }
    }
    sizes.push(size);
  }
  if (!sizes.length) return null;
  const least = sizes.reduce((a, b) => Math.max(a, b), 0) * OPEN_AIR_SHARE;
  const open = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i++) {
    if (area[i] >= 0 && sizes[area[i]] >= least) open[i] = 1;
  }
  return open;
}

/**
 * doorwayExits
 * ------------
 * The ways out through one door. Its cells joined to each other form its
 * doorways; a doorway with cells of the inside of the building on one side
 * and of the open air on the other is a way out, and its exit is the open-
 * air cell up to EXIT_DEPTH straight out from it (stepOut).
 *
 * @param {BuildingMap} map
 * @param {Uint8Array} cells – Grid of the door's floor.
 * @param {Uint8Array} open – openAir() of that floor.
 * @param {Set<number>} doorCells – The door's cells.
 * @returns {{x:number, y:number}[]} One point per way out, doorways in
 *          the order of their first cell (none for a gate between two
 *          outdoor areas or a door onto an inner courtyard).
 */
export function doorwayExits(map, cells, open, doorCells) {
  const seen = new Set();
  const points = [];
  for (const first of [...doorCells].sort((a, b) => a - b)) {
    if (seen.has(first)) continue;
    const doorway = [];
    const stack = [first];
    seen.add(first);
    while (stack.length) {
      const cell = stack.pop();
      doorway.push(cell);
      for (const next of neighbours(map, cell)) {
        if (doorCells.has(next) && !seen.has(next)) { seen.add(next); stack.push(next); }
      }
    }
    let inside = false;
    const outside = new Set();
    for (const cell of doorway) {
      for (const next of neighbours(map, cell)) {
        if (doorCells.has(next) || !cells[next]) continue;
        if (cells[next] <= 4) inside = true;
        else if (open[next]) outside.add(next);
      }
    }
    if (inside && outside.size) points.push(stepOut(map, open, doorway, [...outside]));
  }
  return points;
}

/** @returns {number[]} The 8 cells around a cell (inside the grid). */
function neighbours(map, cell) {
  const cx = cell % map.width;
  const cy = (cell - cx) / map.width;
  const around = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx;
      const ny = cy + dy;
      if ((dx || dy) && nx >= 0 && ny >= 0 && nx < map.width && ny < map.height) around.push(ny * map.width + nx);
    }
  }
  return around;
}

/**
 * From the open-air cells along a doorway, straight out (from the
 * doorway's middle towards theirs) for up to EXIT_DEPTH while the cells
 * stay in the open air.
 *
 * @returns {{x:number, y:number}}
 */
function stepOut(map, open, doorway, outside) {
  const middle = (list) => {
    let sx = 0;
    let sy = 0;
    for (const cell of list) {
      const [x, y] = map.cellCentre(cell);
      sx += x;
      sy += y;
    }
    return [sx / list.length, sy / list.length];
  };
  const [dx, dy] = middle(doorway);
  const [ox, oy] = middle(outside);
  const length = Math.hypot(ox - dx, oy - dy);
  const ux = length ? (ox - dx) / length : 0;
  const uy = length ? (oy - dy) / length : 0;
  // The open-air cell nearest to the middle of the open-air side
  let cell = outside[0];
  let best = Infinity;
  for (const candidate of outside) {
    const [x, y] = map.cellCentre(candidate);
    const distance = Math.hypot(x - ox, y - oy);
    if (distance < best) { best = distance; cell = candidate; }
  }
  const [x0, y0] = map.cellCentre(cell);
  for (let d = map.res; d <= EXIT_DEPTH + 1e-9; d += map.res) {
    const next = map.cellIndex(x0 + ux * d, y0 + uy * d);
    if (next < 0 || !open[next]) break;
    cell = next;
  }
  const [x, y] = map.cellCentre(cell);
  return { x, y };
}

/** Distance from (x, y) to the segment (x0, y0)–(x1, y1). */
function distanceToLine(x, y, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const span = dx * dx + dy * dy;
  const t = span ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / span)) : 0;
  return Math.hypot(x0 + dx * t - x, y0 + dy * t - y);
}
