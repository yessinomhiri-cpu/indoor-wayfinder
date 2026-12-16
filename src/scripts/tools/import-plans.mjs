/**
 * ==========================================================================
 * Module       : tools/import-plans.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-12
 * Modified     : 2026-12-16
 * Version      : 4.0.0 (any building from its profile; outside doors; room regions; outlines)
 * Description  : Builds assets/buildings/<id>/map.json for any building
 *                whose floor plans are published as an ArcGIS feature
 *                service (one layer of CAD lines per floor + a label layer),
 *                plus its surroundings from OpenStreetMap (ODbL). Every
 *                building-specific value (service URL, layers, line types,
 *                label patterns, origin, OSM box) is read from the building
 *                profile assets/buildings/<id>/building.json ("import").
 *                It computes, per floor, a walkable occupancy grid (doorways
 *                opened from the door symbols), rooms (closed regions), named
 *                places, stair / lift connectors between floors, the outside
 *                doors of the ground floor (which can be opened / closed in
 *                the app) and the outlines used by the 3D models.
 *
 * Usage        : npm run import-plans -- [buildingId]   (default: supcom)
 * ==========================================================================
 */

import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'); // src/
const BUILDING_ID = process.argv[2] || 'supcom';
const FOLDER = join(ROOT, 'assets', 'buildings', BUILDING_ID);
const PROFILE = JSON.parse(await readFile(join(FOLDER, 'building.json'), 'utf8'));
const SOURCE = PROFILE.import || {};
const OUTPUT = join(FOLDER, PROFILE.map || 'map.json');
/** Surveyed fixes: passages missing from the CAD plans and room names. */
const CORRECTIONS = join(FOLDER, PROFILE.corrections || 'corrections.json');

const ARCGIS_SERVICE = SOURCE.arcgis.service;
/** ArcGIS layer id → building level, with the floor names. */
const FLOOR_LAYERS = SOURCE.arcgis.floors;
const LABEL_LAYER = SOURCE.arcgis.labelLayer;
/** Label patterns: wings ("BLOC A"), stairs and lifts (case-insensitive). */
const LABELS = {
  wing: new RegExp(SOURCE.arcgis.labelPatterns.wing, 'i'),
  stairs: new RegExp(SOURCE.arcgis.labelPatterns.stairs, 'i'),
  lift: new RegExp(SOURCE.arcgis.labelPatterns.lift, 'i')
};
const WING_NAME = SOURCE.arcgis.labelPatterns.wingName || 'Bloc';

const OSM_BBOX = SOURCE.osm.bbox; // lon/lat min, lon/lat max
const OSM_RADIUS = SOURCE.osm.radius || 550;
const OSM_SKIP = SOURCE.osm.skip ? { tag: SOURCE.osm.skip.building, name: new RegExp(SOURCE.osm.skip.name, 'i') } : null;

/** Local frame origin (usually the main entrance). */
const ORIGIN = SOURCE.origin;
const KX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const KY = 110540;

/** CAD line types of the plans (values from the profile). */
const TYPE = Object.fromEntries(Object.entries(SOURCE.arcgis.lineTypes).map(([key, value]) => [key.toUpperCase(), value]));

const GRID_RES = 0.25;       // metres per routing cell
const GRID_MARGIN = 8;       // metres of outdoor space around the building
const FLOOR_HEIGHT = SOURCE.floorHeight || 3.6; // metres between levels
const MAX_DOOR_SPAN = Number(process.env.MAX_DOOR_SPAN || 3.5); // m; a larger door symbol is not one door
const MIN_ROOM_AREA = 4;     // m²
const MAX_ROOM_AREA = 900;   // m²
const MAX_ROOM_DOORS = 4;    // more doors than this = corridor / hall
const MIN_DOOR_WIDTH = 0.7;  // m; narrower inside/outside gaps are drawing artefacts
const ENTRANCE_CLUSTER = 5;  // m; openings this close to a group's first opening join it
const MAIN_ENTRANCE_RADIUS = 15; // m; openings this close to the entrance place form the main entrance
const APRON_WIDTH = 6;       // metres of paved forecourt drawn around the ground floor

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** WGS84 → local metres (x east, y north). */
function toLocal(lon, lat) {
  return [(lon - ORIGIN.lon) * KX, (lat - ORIGIN.lat) * KY];
}

/** Rounds to centimetres to keep the JSON small. */
const cm = (value) => Math.round(value * 100) / 100;

/** Douglas–Peucker polyline simplification. */
function simplify(points, tolerance) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const [ax, ay] = points[first];
    const [bx, by] = points[last];
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy || 1e-12;
    let maxDistance = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = points[i];
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
      const distance = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (distance > maxDistance) { maxDistance = distance; index = i; }
    }
    if (maxDistance > tolerance && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// ---------------------------------------------------------------------------
// Grid helpers
// ---------------------------------------------------------------------------

class Grid {
  constructor(minX, minY, width, height, res) {
    Object.assign(this, { minX, minY, width, height, res });
  }
  cx(x) { return Math.floor((x - this.minX) / this.res); }
  cy(y) { return Math.floor((y - this.minY) / this.res); }
  index(cx, cy) { return cy * this.width + cx; }
  inside(cx, cy) { return cx >= 0 && cy >= 0 && cx < this.width && cy < this.height; }
  centre(index) {
    return [
      this.minX + ((index % this.width) + 0.5) * this.res,
      this.minY + (Math.floor(index / this.width) + 0.5) * this.res
    ];
  }
}

/** Bresenham rasterisation of a polyline into a mask. */
function rasterPolyline(grid, mask, points) {
  for (let i = 0; i < points.length - 1; i++) {
    let x0 = grid.cx(points[i][0]);
    let y0 = grid.cy(points[i][1]);
    const x1 = grid.cx(points[i + 1][0]);
    const y1 = grid.cy(points[i + 1][1]);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      if (grid.inside(x0, y0)) mask[grid.index(x0, y0)] = 1;
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * error;
      if (e2 >= dy) { error += dy; x0 += sx; }
      if (e2 <= dx) { error += dx; y0 += sy; }
    }
  }
}

/** Square (Chebyshev) dilation by `radius` cells. */
function dilate(grid, mask, radius) {
  const { width, height } = grid;
  const horizontal = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    let last = -Infinity;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x]) last = x;
      if (x - last <= radius) horizontal[row + x] = 1;
    }
    last = Infinity;
    for (let x = width - 1; x >= 0; x--) {
      if (mask[row + x]) last = x;
      if (last - x <= radius) horizontal[row + x] = 1;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) {
      if (horizontal[y * width + x]) last = y;
      if (y - last <= radius) out[y * width + x] = 1;
    }
    last = Infinity;
    for (let y = height - 1; y >= 0; y--) {
      if (horizontal[y * width + x]) last = y;
      if (last - y <= radius) out[y * width + x] = 1;
    }
  }
  return out;
}

const invert = (mask) => mask.map((v) => (v ? 0 : 1));

/** 4-connected component labelling of cells where open[i] is set. */
function label(grid, open) {
  const { width, height } = grid;
  const labels = new Int32Array(open.length);
  const sizes = [0];
  const touchesBorder = [false];
  const queue = new Int32Array(open.length);
  let count = 0;
  for (let start = 0; start < open.length; start++) {
    if (!open[start] || labels[start]) continue;
    count++;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = count;
    let size = 0;
    let border = false;
    while (head < tail) {
      const i = queue[head++];
      size++;
      const x = i % width;
      const y = (i - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border = true;
      const neighbours = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
      for (const n of neighbours) {
        if (n >= 0 && open[n] && !labels[n]) { labels[n] = count; queue[tail++] = n; }
      }
    }
    sizes.push(size);
    touchesBorder.push(border);
  }
  return { labels, sizes, touchesBorder, count };
}

/** Chamfer (3-4) distance to the nearest blocked cell, in cells. */
function distanceToWalls(grid, blocked) {
  const { width, height } = grid;
  const big = 1e9;
  const d = new Float32Array(blocked.length);
  for (let i = 0; i < d.length; i++) d[i] = blocked[i] ? 0 : big;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) v = Math.min(v, d[i - width] + 3);
      if (x > 0 && y > 0) v = Math.min(v, d[i - width - 1] + 4);
      if (x < width - 1 && y > 0) v = Math.min(v, d[i - width + 1] + 4);
      d[i] = v;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x < width - 1) v = Math.min(v, d[i + 1] + 3);
      if (y < height - 1) v = Math.min(v, d[i + width] + 3);
      if (x < width - 1 && y < height - 1) v = Math.min(v, d[i + width + 1] + 4);
      if (x > 0 && y < height - 1) v = Math.min(v, d[i + width - 1] + 4);
      d[i] = v;
    }
  }
  return d.map((v) => v / 3);
}

/**
 * Outline polygons of a mask (marching squares on a decimated grid, then
 * Douglas–Peucker). Returns [{ outer: [x,y,…], holes: [[x,y,…]] }] with
 * outer rings counter-clockwise (x east, y north), used for the exterior.
 */
function outlinePolygons(grid, mask, { step = 2, tolerance = 0.3, minArea = 25 } = {}) {
  const w = Math.ceil(grid.width / step);
  const h = Math.ceil(grid.height / step);
  const value = new Uint8Array((w + 2) * (h + 2)); // 1-cell empty border
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let count = 0;
      let total = 0;
      for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) {
        const gx = x * step + dx;
        const gy = y * step + dy;
        if (gx >= grid.width || gy >= grid.height) continue;
        total++;
        count += mask[grid.index(gx, gy)] ? 1 : 0;
      }
      value[(y + 1) * (w + 2) + (x + 1)] = count * 2 >= total ? 1 : 0;
    }
  }
  const W = w + 2;
  const H = h + 2;
  const cell = grid.res * step;
  const at = (x, y) => value[y * W + x];
  // Edge midpoints keyed on a doubled lattice: corner (x, y) → (2x, 2y)
  const key = (a, b) => `${a},${b}`;
  const next = new Map();
  const addSegment = (a, b) => next.set(key(...a), b);
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const c = (at(x, y + 1) << 3) | (at(x + 1, y + 1) << 2) | (at(x + 1, y) << 1) | at(x, y);
      if (c === 0 || c === 15) continue;
      const bottom = [2 * x + 1, 2 * y];
      const right = [2 * x + 2, 2 * y + 1];
      const top = [2 * x + 1, 2 * y + 2];
      const left = [2 * x, 2 * y + 1];
      // Directed with the inside (value 1) on the right; loops are reversed below
      switch (c) {
        case 1: addSegment(left, bottom); break;
        case 2: addSegment(bottom, right); break;
        case 3: addSegment(left, right); break;
        case 4: addSegment(right, top); break;
        case 5: addSegment(left, top); addSegment(right, bottom); break;
        case 6: addSegment(bottom, top); break;
        case 7: addSegment(left, top); break;
        case 8: addSegment(top, left); break;
        case 9: addSegment(top, bottom); break;
        case 10: addSegment(top, right); addSegment(bottom, left); break;
        case 11: addSegment(top, right); break;
        case 12: addSegment(right, left); break;
        case 13: addSegment(right, bottom); break;
        case 14: addSegment(bottom, left); break;
        default: break;
      }
    }
  }
  const toLocal = ([a, b]) => [grid.minX + ((a / 2) - 1 + 0.5) * cell, grid.minY + ((b / 2) - 1 + 0.5) * cell];
  const loops = [];
  const visited = new Set();
  for (const [startKey, first] of next) {
    if (visited.has(startKey)) continue;
    const loop = [];
    let currentKey = startKey;
    let point = startKey.split(',').map(Number);
    while (!visited.has(currentKey)) {
      visited.add(currentKey);
      loop.push(toLocal(point));
      point = next.get(currentKey);
      if (!point) break;
      currentKey = key(...point);
    }
    if (loop.length < 4) continue;
    loop.reverse();
    const simplified = simplify([...loop, loop[0]], tolerance).slice(0, -1);
    let area = 0;
    for (let i = 0; i < simplified.length; i++) {
      const [x0, y0] = simplified[i];
      const [x1, y1] = simplified[(i + 1) % simplified.length];
      area += x0 * y1 - x1 * y0;
    }
    area /= 2;
    if (Math.abs(area) < minArea || simplified.length < 3) continue;
    loops.push({ points: simplified, area });
  }
  // Counter-clockwise = outer ring; clockwise = hole
  const inside = ([px, py], ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const outers = loops.filter((l) => l.area > 0).sort((a, b) => b.area - a.area);
  const result = outers.map((outer) => ({ outer, holes: [] }));
  for (const hole of loops.filter((l) => l.area < 0)) {
    const owner = result.find((r) => inside(hole.points[0], r.outer.points));
    if (owner) owner.holes.push(hole);
  }
  const flat = (points) => points.flatMap(([x, y]) => [cm(x), cm(y)]);
  return result.map((r) => ({ outer: flat(r.outer.points), holes: r.holes.map((hole) => flat(hole.points)) }));
}

/** Run-length encoding of a byte array: [value, count, value, count, …]. */
function runLength(bytes) {
  const out = [];
  let value = bytes[0];
  let count = 0;
  for (const b of bytes) {
    if (b === value && count < 65535) { count++; continue; }
    out.push(value, count);
    value = b;
    count = 1;
  }
  out.push(value, count);
  return out;
}

// ---------------------------------------------------------------------------
// Data download
// ---------------------------------------------------------------------------

async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'indoor-wayfinder-student-project/3.0' } });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'indoor-wayfinder-student-project/3.0' } });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.text();
}

async function fetchLayer(layer) {
  return fetchJson(`${ARCGIS_SERVICE}/${layer}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`);
}

/** Minimal parser for the OSM API XML (nodes, ways and their tags). */
function parseOsm(xml) {
  const nodes = new Map();
  for (const match of xml.matchAll(/<node id="(\d+)"[^>]*?lat="([-\d.]+)" lon="([-\d.]+)"/g)) {
    nodes.set(match[1], [Number(match[3]), Number(match[2])]);
  }
  const ways = [];
  for (const match of xml.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
    const refs = [...match[2].matchAll(/<nd ref="(\d+)"/g)].map((m) => m[1]);
    const tags = {};
    for (const tag of match[2].matchAll(/<tag k="([^"]+)" v="([^"]*)"/g)) {
      tags[tag[1]] = tag[2].replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    }
    const points = refs.map((ref) => nodes.get(ref)).filter(Boolean);
    ways.push({ id: match[1], tags, points });
  }
  return ways;
}

// ---------------------------------------------------------------------------
// Floor processing
// ---------------------------------------------------------------------------

function collectParts(geojson) {
  const parts = {};
  for (const feature of geojson.features) {
    const type = feature.properties.type;
    const geometry = feature.geometry;
    if (!geometry) continue;
    const lines = geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates];
    for (const line of lines) {
      (parts[type] ||= []).push(line.map(([lon, lat]) => toLocal(lon, lat)));
    }
  }
  return parts;
}

const bboxOf = (points) => {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
};

function processFloor(grid, parts, passages = []) {
  const size = grid.width * grid.height;
  const rasterTypes = (types) => {
    const mask = new Uint8Array(size);
    for (const type of types) for (const part of parts[type] || []) rasterPolyline(grid, mask, part);
    return mask;
  };

  const walls = rasterTypes([TYPE.WALL, TYPE.FACADE, TYPE.COLUMN]);
  const doors = rasterTypes([TYPE.DOOR]);
  // Upper floors have no façade layer: their outline is the outer walls.
  const outline = rasterTypes([TYPE.WALL, TYPE.FACADE]);

  // Building footprint: close the outline, flood the outside from the border.
  const closeRadius = Math.round(1.5 / grid.res);
  const closed = dilate(grid, outline, closeRadius);
  const outside = label(grid, invert(closed));
  const footprintWide = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    footprintWide[i] = closed[i] || !outside.touchesBorder[outside.labels[i]] ? 1 : 0;
  }
  // Shrink back to the façade line (erosion = dilation of the complement).
  const footprint = invert(dilate(grid, invert(footprintWide), closeRadius));

  // A door symbol is several parts (leaf, swing arc, frame): group touching
  // parts into one door, then open the wall cells under each door.
  const doorClusters = label(grid, dilate(grid, doors, 1));
  const boxes = new Map();
  for (let i = 0; i < size; i++) {
    const cluster = doorClusters.labels[i];
    if (!cluster) continue;
    const x = i % grid.width;
    const y = (i - x) / grid.width;
    const box = boxes.get(cluster);
    if (!box) boxes.set(cluster, [x, y, x, y]);
    else {
      if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y;
      if (x > box[2]) box[2] = x; if (y > box[3]) box[3] = y;
    }
  }
  const maxSpan = Math.round(MAX_DOOR_SPAN / grid.res);
  const doorBoxes = [...boxes.values()].filter(([x0, y0, x1, y1]) => x1 - x0 <= maxSpan && y1 - y0 <= maxSpan);
  const opened = walls.slice();
  for (const [x0, y0, x1, y1] of doorBoxes) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) opened[grid.index(x, y)] = 0;
  }

  // Surveyed passages (corrections.json): carve a corridor of the given width.
  for (const passage of passages) {
    const line = new Uint8Array(size);
    rasterPolyline(grid, line, [passage.from, passage.to]);
    const wide = dilate(grid, line, Math.max(1, Math.round((passage.width || 1) / 2 / grid.res)));
    for (let i = 0; i < size; i++) if (wide[i]) opened[i] = 0;
  }

  return { walls, doors, footprint, opened, doorBoxes };
}

/**
 * One doorway from a door symbol box: the wall cells it opened give the
 * centre, the direction (principal axis) and the width; the rooms 0.9 m on
 * each side (normal of the doorway) tell which room the door serves.
 */
function doorwayOf(grid, walls, opened, [x0, y0, x1, y1], roomMap, roomIds) {
  const cells = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = grid.index(x, y);
    if (walls[i] && !opened[i]) cells.push(grid.centre(i));
  }
  if (cells.length < 2) return null;
  let cx = 0; let cy = 0;
  for (const [x, y] of cells) { cx += x; cy += y; }
  cx /= cells.length; cy /= cells.length;
  let xx = 0; let yy = 0; let xy = 0;
  for (const [x, y] of cells) { xx += (x - cx) ** 2; yy += (y - cy) ** 2; xy += (x - cx) * (y - cy); }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  let min = Infinity; let max = -Infinity;
  for (const [x, y] of cells) {
    const t = (x - cx) * Math.cos(angle) + (y - cy) * Math.sin(angle);
    min = Math.min(min, t); max = Math.max(max, t);
  }
  const width = Math.min(1.9, Math.max(0.8, max - min + grid.res));
  // First room met walking away from the doorway on each side (the door
  // swing area itself is outside the room region)
  const side = (sign) => {
    for (const d of [0.6, 0.9, 1.3, 1.8, 2.4]) {
      const x = cx - Math.sin(angle) * d * sign;
      const y = cy + Math.cos(angle) * d * sign;
      const gx = grid.cx(x); const gy = grid.cy(y);
      if (!grid.inside(gx, gy)) return null;
      const room = roomMap[grid.index(gx, gy)];
      if (room) return roomIds[room - 1];
    }
    return null;
  };
  return { x: cm(cx), y: cm(cy), width: cm(width), angle: Math.round(angle * 1000) / 1000, rooms: [side(1), side(-1)] };
}

/**
 * Outside doors of the ground floor: every opening where walkable cells
 * inside the footprint touch walkable cells outside it (with or without a
 * door symbol on the plan — glazed entrances are often drawn as a gap).
 * A door keeps its threshold cells (the indoor cells touching the outside):
 * blocking them closes the opening. Centre, width and direction come from
 * the principal axis of those cells.
 */
function findOutsideDoors(grid, free, footprint) {
  const size = grid.width * grid.height;
  const threshold = new Uint8Array(size);
  for (let y = 1; y < grid.height - 1; y++) {
    for (let x = 1; x < grid.width - 1; x++) {
      const i = grid.index(x, y);
      if (!free[i] || !footprint[i]) continue;
      for (let dy = -1; dy <= 1 && !threshold[i]; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = grid.index(x + dx, y + dy);
          if (free[j] && !footprint[j]) { threshold[i] = 1; break; }
        }
      }
    }
  }
  // Group threshold cells that touch (diagonals included)
  const groups = label(grid, dilate(grid, threshold, 1));
  const byGroup = new Map();
  for (let i = 0; i < size; i++) {
    if (!threshold[i]) continue;
    const group = groups.labels[i];
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group).push(i);
  }
  const result = [];
  for (const cells of byGroup.values()) {
    const points = cells.map((i) => grid.centre(i));
    let sx = 0; let sy = 0;
    for (const [x, y] of points) { sx += x; sy += y; }
    const cx = sx / points.length;
    const cy = sy / points.length;
    let xx = 0; let yy = 0; let xy = 0;
    for (const [x, y] of points) { xx += (x - cx) ** 2; yy += (y - cy) ** 2; xy += (x - cx) * (y - cy); }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy); // along the opening
    let min = Infinity; let max = -Infinity;
    for (const [x, y] of points) {
      const t = (x - cx) * Math.cos(angle) + (y - cy) * Math.sin(angle);
      min = Math.min(min, t); max = Math.max(max, t);
    }
    const width = max - min + grid.res;
    if (width < MIN_DOOR_WIDTH) continue; // a gap between two wall lines, not a door
    result.push({ x: cx, y: cy, angle, width, cells });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const corrections = await readFile(CORRECTIONS, 'utf8').then(JSON.parse).catch(() => ({ passages: [], names: {} }));
  console.log(`Downloading the floor plans of ${PROFILE.name} (ArcGIS Online)…`);
  const floorSources = [];
  for (const floor of FLOOR_LAYERS) {
    floorSources.push({ ...floor, parts: collectParts(await fetchLayer(floor.layer)) });
  }
  const labels = (await fetchLayer(LABEL_LAYER)).features.map((feature) => {
    const [x, y] = toLocal(...feature.geometry.coordinates);
    return {
      label: feature.properties.Label.trim(),
      minLevel: feature.properties.level_min ?? 0,
      maxLevel: feature.properties.level_max ?? 0,
      x,
      y
    };
  });

  console.log('Downloading the surroundings (OpenStreetMap)…');
  const osmWays = parseOsm(await fetchText(`https://api.openstreetmap.org/api/0.6/map?bbox=${OSM_BBOX}`));

  // Shared grid for all floors
  const allPoints = floorSources.flatMap((floor) => Object.values(floor.parts).flat(2));
  const box = bboxOf(allPoints);
  const grid = new Grid(
    Math.floor(box.minX - GRID_MARGIN),
    Math.floor(box.minY - GRID_MARGIN),
    Math.ceil((box.maxX - box.minX + 2 * GRID_MARGIN) / GRID_RES),
    Math.ceil((box.maxY - box.minY + 2 * GRID_MARGIN) / GRID_RES),
    GRID_RES
  );
  console.log(`Grid ${grid.width} × ${grid.height} cells (${GRID_RES} m)`);

  const blocks = labels.filter((l) => LABELS.wing.test(l.label)).map((l) => ({
    id: l.label.replace(LABELS.wing, '').trim().toUpperCase(),
    name: `${WING_NAME} ${l.label.replace(LABELS.wing, '').trim().toUpperCase()}`,
    x: l.x,
    y: l.y
  }));
  const nearestBlock = (x, y) => {
    let best = null;
    for (const block of blocks) {
      const distance = Math.hypot(block.x - x, block.y - y);
      if (!best || distance < best.distance) best = { block, distance };
    }
    return best && best.distance < 45 ? best.block.id : 'H';
  };

  const floors = [];
  const places = [];
  const connectors = [];
  const gridFloors = [];
  const gridRooms = [];
  let outsideDoors = [];
  let apron = [];

  for (const source of floorSources) {
    const { level } = source;
    const passages = (corrections.passages || []).filter((p) => p.level === level);
    const { walls, doors, footprint, opened, doorBoxes } = processFloor(grid, source.parts, passages);
    const size = grid.width * grid.height;

    // Walkable cells: free after opening doorways; upper floors stay inside.
    const free = new Uint8Array(size);
    for (let i = 0; i < size; i++) free[i] = !opened[i] && (level === 0 || footprint[i]) ? 1 : 0;
    const components = label(grid, free);
    // Isolated pockets (lift shafts, ducts, wall cavities) are not walkable;
    // a lift then snaps to the landing in front of it.
    const minCells = Math.round(12 / (grid.res * grid.res));
    for (let i = 0; i < size; i++) if (free[i] && components.sizes[components.labels[i]] < minCells) free[i] = 0;

    // Outside doors (ground floor): doorways between indoor and outdoor cells
    if (level === 0) outsideDoors = findOutsideDoors(grid, free, footprint);

    // Walkability classes by clearance (keeps routes off the walls).
    const blocked = invert(free);
    const clearance = distanceToWalls(grid, blocked);
    const cells = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      if (!free[i]) continue;
      const metres = clearance[i] * grid.res;
      cells[i] = metres >= 0.75 ? 4 : metres >= 0.5 ? 3 : metres >= 0.25 ? 2 : 1;
      if (level === 0 && !footprint[i]) cells[i] = Math.min(cells[i], 3) + 4; // outdoor flag (+4)
    }
    gridFloors.push(runLength(cells));

    // Rooms: regions closed by walls AND door symbols, inside the building.
    const closedRooms = new Uint8Array(size);
    for (let i = 0; i < size; i++) closedRooms[i] = !walls[i] && !doors[i] && footprint[i] ? 1 : 0;
    const regions = label(grid, closedRooms);
    const regionDoors = new Map();
    doorBoxes.forEach(([x0, y0, x1, y1], doorIndex) => {
      const seen = new Set();
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const region = regions.labels[grid.index(x, y)];
        if (region) seen.add(region);
      }
      for (const region of seen) {
        if (!regionDoors.has(region)) regionDoors.set(region, new Set());
        regionDoors.get(region).add(doorIndex);
      }
    });

    // Interior point of each region: its cell farthest from the walls.
    const regionInfo = new Map();
    for (let i = 0; i < size; i++) {
      const region = regions.labels[i];
      if (!region) continue;
      let info = regionInfo.get(region);
      if (!info) { info = { sx: 0, sy: 0, n: 0, best: -1, bestClearance: -1, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }; regionInfo.set(region, info); }
      const [x, y] = grid.centre(i);
      info.sx += x; info.sy += y; info.n++;
      info.minX = Math.min(info.minX, x); info.maxX = Math.max(info.maxX, x);
      info.minY = Math.min(info.minY, y); info.maxY = Math.max(info.maxY, y);
      if (free[i] && clearance[i] > info.bestClearance) { info.bestClearance = clearance[i]; info.best = i; }
    }

    const floorRooms = [];
    for (const [region, info] of regionInfo) {
      const area = info.n * grid.res * grid.res;
      const doorCount = regionDoors.get(region)?.size || 0;
      if (area < MIN_ROOM_AREA || area > MAX_ROOM_AREA || doorCount === 0 || doorCount > MAX_ROOM_DOORS) continue;
      if (info.best < 0) continue; // not reachable
      const [tx, ty] = grid.centre(info.best);
      floorRooms.push({
        region,
        level,
        area: Math.round(area),
        cx: info.sx / info.n,
        cy: info.sy / info.n,
        x: tx,
        y: ty,
        bbox: [info.minX, info.minY, info.maxX, info.maxY].map(cm),
        block: nearestBlock(info.sx / info.n, info.sy / info.n)
      });
    }

    // Stable numbering: per block, clockwise from north around the block centre.
    const byBlock = new Map();
    for (const room of floorRooms) {
      if (!byBlock.has(room.block)) byBlock.set(room.block, []);
      byBlock.get(room.block).push(room);
    }
    for (const [blockId, rooms] of byBlock) {
      const centre = blocks.find((b) => b.id === blockId) || { x: 0, y: 0 };
      rooms.sort((a, b) => {
        const angle = (r) => (Math.atan2(r.cx - centre.x, r.cy - centre.y) + 2 * Math.PI) % (2 * Math.PI);
        return angle(a) - angle(b);
      });
      rooms.forEach((room, index) => {
        room.id = `${blockId}${level}-${String(index + 1).padStart(2, '0')}`;
      });
    }

    // Named places from the SUP'COM labels
    const regionAt = (x, y) => {
      const cx = grid.cx(x); const cy = grid.cy(y);
      return grid.inside(cx, cy) ? regions.labels[grid.index(cx, cy)] : 0;
    };
    const nearestFree = (x, y, maxMetres = 6) => {
      const cx0 = grid.cx(x); const cy0 = grid.cy(y);
      const r = Math.round(maxMetres / grid.res);
      let best = -1; let bestScore = Infinity;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const cx = cx0 + dx; const cy = cy0 + dy;
        if (!grid.inside(cx, cy)) continue;
        const i = grid.index(cx, cy);
        if (!free[i]) continue;
        const score = dx * dx + dy * dy - clearance[i] * 2;
        if (score < bestScore) { bestScore = score; best = i; }
      }
      return best < 0 ? null : grid.centre(best);
    };

    for (const l of labels) {
      if (level < l.minLevel || level > l.maxLevel) continue;
      if (LABELS.wing.test(l.label)) continue;
      const kind = LABELS.stairs.test(l.label) ? 'stairs' : LABELS.lift.test(l.label) ? 'lift' : 'place';
      if (kind !== 'place') continue;
      const region = regionAt(l.x, l.y);
      const room = floorRooms.find((r) => r.region === region);
      const name = l.label.replace(/^Acceuil$/i, 'Accueil');
      if (room) {
        room.name = name;
        room.official = true;
        continue;
      }
      const target = nearestFree(l.x, l.y);
      if (!target) continue;
      places.push({
        id: slug(name),
        name,
        kind: 'place',
        level,
        x: cm(target[0]),
        y: cm(target[1]),
        block: nearestBlock(l.x, l.y),
        official: true
      });
    }

    // Room regions on the grid (closed by walls and door symbols): the router
    // keeps routes out of rooms other than the start and the destination, and
    // the 3D view tints each room's floor. Values: 1..n → ids[value - 1].
    const roomMap = new Uint8Array(size);
    const roomIds = [];
    const roomIndex = new Map();
    for (const room of floorRooms) {
      if (roomIds.length >= 255) break;
      roomIds.push(room.official ? slug(room.name) : room.id);
      roomIndex.set(room.region, roomIds.length);
    }
    for (let i = 0; i < size; i++) {
      const index = roomIndex.get(regions.labels[i]);
      if (index) roomMap[i] = index;
    }
    gridRooms.push({ ids: roomIds, runs: runLength(roomMap) });

    for (const room of floorRooms) {
      places.push({
        id: room.official ? slug(room.name) : room.id,
        code: room.id,
        name: room.name || `Local ${room.id}`,
        kind: /amphi/i.test(room.name || '') ? 'amphi' : 'room',
        level,
        x: cm(room.x),
        y: cm(room.y),
        area: room.area,
        bbox: room.bbox,
        block: room.block,
        official: Boolean(room.official)
      });
    }

    // Geometry for the 3D view (simplified, centimetre precision)
    const geometry = {};
    const tolerances = { [TYPE.WALL]: 0.02, [TYPE.DOOR]: 0.05, [TYPE.STAIRS]: 0.03, [TYPE.LIFT]: 0.02, [TYPE.FACADE]: 0.03, [TYPE.COLUMN]: 0.03 };
    const keys = { [TYPE.WALL]: 'walls', [TYPE.DOOR]: 'doors', [TYPE.STAIRS]: 'stairs', [TYPE.LIFT]: 'lifts', [TYPE.FACADE]: 'facade', [TYPE.COLUMN]: 'columns' };
    for (const [type, list] of Object.entries(source.parts)) {
      const key = keys[type];
      if (!key) continue;
      geometry[key] = list
        .map((part) => simplify(part, tolerances[type]))
        .filter((part) => part.length > 1)
        .map((part) => part.flatMap(([x, y]) => [cm(x), cm(y)]));
    }

    // Building outline (outer rings + courtyards) for the exterior model
    geometry.outline = outlinePolygons(grid, footprint);
    // Interior doorways (every door symbol): centre, width, direction and the
    // room on each side, for door leaves and name plates in the 3D models
    geometry.doorways = doorBoxes.map((box) => doorwayOf(grid, walls, opened, box, roomMap, roomIds)).filter(Boolean);
    if (level === 0) {
      // Largest ring only: the forecourt around the main building
      apron = outlinePolygons(grid, dilate(grid, footprint, Math.round(APRON_WIDTH / grid.res)), { step: 4, tolerance: 0.8 })
        .slice(0, 1)
        .map((polygon) => polygon.outer);
    }

    floors.push({ level, name: source.name, short: source.short, elevation: level * FLOOR_HEIGHT, ...geometry });
    console.log(`  ${source.short}: ${floorRooms.length} rooms, ${places.filter((p) => p.level === level).length} places`);
  }

  // Stairs and lifts: one connector per label, snapped on every level it serves.
  const usedIds = new Map();
  for (const l of labels) {
    const kind = LABELS.stairs.test(l.label) ? 'stairs' : LABELS.lift.test(l.label) ? 'lift' : null;
    if (!kind) continue;
    const block = nearestBlock(l.x, l.y);
    const base = `${kind === 'stairs' ? 'ESCALIER' : 'ASCENSEUR'}_${block}`;
    const n = (usedIds.get(base) || 0) + 1;
    usedIds.set(base, n);
    const blockName = block === 'H' ? 'Hall' : `${WING_NAME} ${block}`;
    connectors.push({
      id: `${base}${n > 1 ? n : ''}`,
      kind,
      name: `${kind === 'stairs' ? 'Escalier' : 'Ascenseur'} ${blockName}${n > 1 ? ` (${n})` : ''}`,
      block,
      x: cm(l.x),
      y: cm(l.y),
      levels: Array.from({ length: l.maxLevel - l.minLevel + 1 }, (_, i) => l.minLevel + i)
    });
  }
  // Surveyed room names (survey mode export, reviewed by the team)
  for (const [id, name] of Object.entries(corrections.names || {})) {
    const place = places.find((p) => p.id === id || p.code === id);
    if (place && name) { place.name = name; place.surveyed = true; }
  }

  for (const c of connectors) {
    if (c.levels.length < 2) continue;
    places.push({ id: c.id, name: c.name, kind: c.kind, level: 0, x: c.x, y: c.y, block: c.block, official: true, connector: c.id });
  }

  // Entrances: compact groups of openings (double doors, glazed entrances
  // with several leaves): an opening joins the first group whose seed is
  // within ENTRANCE_CLUSTER metres. Seeds are taken from the main entrance
  // outwards, so the main entrance is the first group.
  const entrancePlace = places.find((p) => p.id === PROFILE.entrance) || { x: 0, y: 0 };
  const ordered = [...outsideDoors].sort((a, b) =>
    Math.hypot(a.x - entrancePlace.x, a.y - entrancePlace.y) - Math.hypot(b.x - entrancePlace.x, b.y - entrancePlace.y));
  // The main entrance: every opening of the main façade around the entrance place
  const mainOpenings = ordered.filter((o) => Math.hypot(o.x - entrancePlace.x, o.y - entrancePlace.y) < MAIN_ENTRANCE_RADIUS);
  const groups = mainOpenings.length ? [{ seed: mainOpenings[0], openings: mainOpenings, main: true }] : [];
  for (const opening of ordered) {
    if (mainOpenings.includes(opening)) continue;
    const group = groups.find((g) => Math.hypot(g.seed.x - opening.x, g.seed.y - opening.y) < ENTRANCE_CLUSTER);
    if (group) group.openings.push(opening);
    else groups.push({ seed: opening, openings: [opening] });
  }
  const clusters = new Map(groups.map((g, i) => [i, g.openings]));
  const mainGroup = groups.find((g) => g.main);
  const entrance = entrancePlace;
  const centre = blocks.length
    ? blocks.reduce((acc, b) => [acc[0] + b.x / blocks.length, acc[1] + b.y / blocks.length], [0, 0])
    : [0, 0];
  const SIDES = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
  const entrances = [...clusters.values()].map((openings) => {
    const total = openings.reduce((sum, o) => sum + o.cells.length, 0);
    const x = openings.reduce((sum, o) => sum + o.x * o.cells.length, 0) / total;
    const y = openings.reduce((sum, o) => sum + o.y * o.cells.length, 0) / total;
    return { x, y, openings, distance: Math.hypot(x - entrance.x, y - entrance.y) };
  });
  const mainEntrance = mainGroup ? entrances.find((e) => e.openings === mainGroup.openings) : null;
  const doorIds = new Map();
  const doors = entrances
    .sort((a, b) => a.distance - b.distance)
    .map((e) => {
      const block = nearestBlock(e.x, e.y);
      const bearing = ((Math.atan2(e.x - centre[0], e.y - centre[1]) * 180) / Math.PI + 360) % 360;
      const side = SIDES[Math.round(bearing / 45) % 8];
      const main = e === mainEntrance;
      const base = main ? 'PORTE_PRINCIPALE' : `PORTE_${block}`;
      const n = (doorIds.get(base) || 0) + 1;
      doorIds.set(base, n);
      const wing = block === 'H' ? 'Hall' : `${WING_NAME} ${block}`;
      return {
        id: main ? base : `${base}_${n}`,
        name: main ? 'Entrée principale' : `Entrée ${wing} (${side})${n > 1 ? ` ${n}` : ''}`,
        kind: 'outside',
        main,
        level: 0,
        x: cm(e.x),
        y: cm(e.y),
        block,
        openings: e.openings.map((o) => ({ x: cm(o.x), y: cm(o.y), width: cm(o.width), angle: Math.round(o.angle * 1000) / 1000 })),
        cells: e.openings.flatMap((o) => o.cells)
      };
    });
  console.log(`  ${outsideDoors.length} openings → ${doors.length} entrances${doors.some((d) => d.main) ? ' (main entrance found)' : ''}`);

  // Surroundings from OpenStreetMap
  const context = { buildings: [], areas: [], paths: [] };
  for (const way of osmWays) {
    if (way.points.length < 2) continue;
    const local = way.points.map(([lon, lat]) => toLocal(lon, lat)).map(([x, y]) => [cm(x), cm(y)]);
    if (Math.min(...local.map(([x, y]) => Math.hypot(x, y))) > OSM_RADIUS) continue;
    const t = way.tags;
    if (t.building) {
      if (OSM_SKIP && t.building === OSM_SKIP.tag && OSM_SKIP.name.test(t.name || '')) continue; // drawn from the plans
      const levels = parseLevels(t['building:levels']);
      context.buildings.push({ name: t.name || null, levels, height: t.height ? Number(t.height) : levels * 3.2, polygon: local.flat(), osm: Number(way.id) });
    } else if (t.amenity === 'parking' || t.landuse || t.leisure) {
      context.areas.push({ kind: t.amenity || t.landuse || t.leisure, polygon: local.flat() });
    } else if (t.highway) {
      context.paths.push({ kind: t.highway, name: t.name || null, line: local.flat() });
    }
  }

  const campus = {
    version: 3,
    generated: new Date().toISOString().slice(0, 10),
    building: BUILDING_ID,
    name: PROFILE.fullName || PROFILE.name,
    address: PROFILE.address || '',
    origin: ORIGIN,
    metresPerDegree: { lon: cm(KX), lat: KY },
    floorHeight: FLOOR_HEIGHT,
    sources: [
      { name: SOURCE.arcgis.source || 'Plans des étages (ArcGIS Online)', url: `${ARCGIS_SERVICE}` },
      { name: 'OpenStreetMap contributors — bâtiments et voies alentour (ODbL 1.0)', url: 'https://www.openstreetmap.org/copyright' }
    ],
    blocks: blocks.map((b) => ({ ...b, x: cm(b.x), y: cm(b.y) })),
    floors,
    grid: { res: GRID_RES, minX: grid.minX, minY: grid.minY, width: grid.width, height: grid.height, floors: gridFloors, rooms: gridRooms },
    connectors,
    doors,
    places,
    context,
    exterior: { apron }
  };

  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, JSON.stringify(campus));
  console.log(`Wrote ${OUTPUT}: ${places.length} places, ${connectors.length} connectors, ${doors.length} doors, ${context.buildings.length} buildings around`);
}

function parseLevels(value) {
  if (!value) return 2;
  const match = String(value).match(/(\d+)/);
  if (!match) return 2;
  return /^R\+/i.test(value) ? Number(match[1]) + 1 : Number(match[1]);
}

function slug(name) {
  return name
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/Amphith[ée]?[aâ]?tre/i, 'AMPHI')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
