/**
 * ==========================================================================
 * Module       : core/building.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-03
 * Version      : 4.3.0 (stairwells; stair halls and lift shafts out of the rooms)
 * Description  : Data model of one building, independent of SUP'COM: places,
 *                floors, stair / lift connectors, doors with a state, room
 *                regions and the walkable grid of every floor, plus
 *                conversions between local metres and GPS coordinates.
 *                Building-specific facts (name, entrance, QR aliases) come
 *                from the building profile.
 * ==========================================================================
 */

import { findStairwells, liftShafts, insideStairwell } from './stairwells.mjs';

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

  /** @returns {Object|null} Place by id, room code or alias. */
  getPlace(id) {
    if (!id) return null;
    const key = String(id).trim().toUpperCase();
    return this.places.get(key) || this.places.get(this.aliases.get(key)) || null;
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

/** Distance from (x, y) to the segment (x0, y0)–(x1, y1). */
function distanceToLine(x, y, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const span = dx * dx + dy * dy;
  const t = span ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / span)) : 0;
  return Math.hypot(x0 + dx * t - x, y0 + dy * t - y);
}
