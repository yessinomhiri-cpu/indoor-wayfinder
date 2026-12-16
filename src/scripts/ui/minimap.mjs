/**
 * ==========================================================================
 * Module       : ui/minimap.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs)
 * Description  : Heading-up mini-map of the AR and camera guidance (Canvas
 *                2D): the real walls of the floor within 18 m, the route
 *                ahead in cyan, the user at the centre pointing up, and the
 *                north mark on the rim. The wall segments of each floor are
 *                flattened once into a Float32Array and kept.
 * ==========================================================================
 */

/** Radius shown around the user (m). */
export const MINIMAP_RADIUS = 18;

/** Walls farther than this on both ends are skipped (m). */
const WALL_RANGE = 20;

const COLOR = Object.freeze({
  wall: 'rgba(203, 213, 225, 0.85)',
  route: '#00d2ff',
  user: '#10b981',
  north: '#f87171'
});

/**
 * wallSegments
 * ------------
 * @param {{walls?:number[][], facade?:number[][]}} floor – Polylines [x0, y0, x1, y1, …].
 * @returns {Float32Array} Segments, 4 numbers each (x0, y0, x1, y1).
 */
export function wallSegments(floor) {
  const segments = [];
  for (const part of [...((floor && floor.walls) || []), ...((floor && floor.facade) || [])]) {
    for (let i = 0; i + 3 < part.length; i += 2) segments.push(part[i], part[i + 1], part[i + 2], part[i + 3]);
  }
  return new Float32Array(segments);
}

export class MiniMap {
  /** @param {import('../core/building.mjs').BuildingMap|null} [buildingMap] */
  constructor(buildingMap = null) {
    this.setBuilding(buildingMap);
  }

  /** @type {Map<number, Float32Array>} */
  #walls = new Map();

  /** Uses another building (the wall cache is emptied). */
  setBuilding(buildingMap) {
    this.buildingMap = buildingMap;
    this.#walls = new Map();
  }

  /**
   * wallsOf
   * -------
   * @param {number} level
   * @returns {Float32Array} Wall segments of a floor (computed once).
   */
  wallsOf(level) {
    if (!this.#walls.has(level)) {
      this.#walls.set(level, wallSegments(this.buildingMap ? this.buildingMap.getFloor(level) : null));
    }
    return this.#walls.get(level);
  }

  /**
   * draw
   * ----
   * @param {HTMLCanvasElement} canvas – Square canvas.
   * @param {Object} state
   * @param {{x:number, y:number, level:number}} state.position – Plan metres.
   * @param {number} state.bearing – Heading of the user (° from north).
   * @param {Array<[number, number]>} [state.ahead] – Route ahead (plan metres).
   * @returns {number} Number of wall segments drawn.
   */
  draw(canvas, { position, bearing, ahead }) {
    const context = canvas.getContext('2d');
    const size = canvas.width;
    const half = size / 2;
    const scale = half / MINIMAP_RADIUS;
    const { x, y, level } = position;
    const turn = -bearing * Math.PI / 180; // heading up
    context.clearRect(0, 0, size, size);
    context.save();
    context.beginPath();
    context.arc(half, half, half, 0, Math.PI * 2);
    context.clip();
    context.translate(half, half);
    context.rotate(turn);
    const px = (wx) => (wx - x) * scale;
    const py = (wy) => -(wy - y) * scale;

    const walls = this.wallsOf(level);
    let drawn = 0;
    context.strokeStyle = COLOR.wall;
    context.lineWidth = 1.5;
    context.beginPath();
    for (let i = 0; i < walls.length; i += 4) {
      if (Math.abs(walls[i] - x) > WALL_RANGE && Math.abs(walls[i + 2] - x) > WALL_RANGE) continue;
      if (Math.abs(walls[i + 1] - y) > WALL_RANGE && Math.abs(walls[i + 3] - y) > WALL_RANGE) continue;
      context.moveTo(px(walls[i]), py(walls[i + 1]));
      context.lineTo(px(walls[i + 2]), py(walls[i + 3]));
      drawn++;
    }
    context.stroke();

    if (ahead && ahead.length > 1) {
      context.strokeStyle = COLOR.route;
      context.lineWidth = 4;
      context.lineCap = 'round';
      context.beginPath();
      ahead.forEach(([ax, ay], i) => (i ? context.lineTo(px(ax), py(ay)) : context.moveTo(px(ax), py(ay))));
      context.stroke();
    }
    context.restore();

    // User (always at the centre, pointing up)
    context.fillStyle = COLOR.user;
    context.beginPath();
    context.moveTo(half, half - 12);
    context.lineTo(half + 8, half + 8);
    context.lineTo(half, half + 3);
    context.lineTo(half - 8, half + 8);
    context.closePath();
    context.fill();
    // North mark on the rim
    context.fillStyle = COLOR.north;
    context.font = 'bold 20px system-ui';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('N', half + Math.sin(turn) * (half - 14), half - Math.cos(turn) * (half - 14));
    return drawn;
  }
}
