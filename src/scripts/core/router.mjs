/**
 * ==========================================================================
 * Module       : core/router.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (cells to keep off, for one search: the steps of a staircase; distances to a few places from a search that stops at the last one (the stops of a visit); one search loop for routes, distances and the nearest of several places (stops at the first reached: the way out in one Dijkstra); door steps at their place along the route; Dijkstra by default and A* optional, as in the design notebook; results name the algorithm and the cells explored; shortcuts keep 20 cm free on each side; access states: doors, lifts, stairs, places)
 * Description  : Route finding on any building: Dijkstra on the graph whose
 *                nodes are the walkable cells of all floors (8-neighbour edges)
 *                and whose vertical edges are stairs and lifts. Route
 *                strategies choose which connectors may be used; the access
 *                states (closed doors, lifts / stairs out of service, closed
 *                places) remove edges. Leaving a room other than the start
 *                room costs ROOM_EXIT_COST, so routes keep to the corridors
 *                and use the doors of the start and destination rooms.
 * ==========================================================================
 */

import { polylineLength } from './geometry.mjs';
import { ShortestPathStrategy } from './strategies.mjs';
import { buildSteps, placeDoorSteps } from './route-steps.mjs';

/** Cost multiplier per walkable class (1 = touching a wall … 4 = ≥ 0.75 m). */
const CLEARANCE_COST = [Infinity, 2.6, 1.6, 1.15, 1];
const SQRT2 = Math.SQRT2;
/** The 8 moves on a floor's grid: [dx, dy, length in cells]. */
const OFFSETS = Object.freeze([
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]
]);
const SHORTCUT_CLEARANCE = 0.2;  // metres free on each side of a smoothed route segment

/**
 * Extra cost (metres) for walking out of a room that is not the start room:
 * crossing a room from one door to another is only chosen when the corridor
 * detour is longer than this. Not counted in the reported distances.
 */
const ROOM_EXIT_COST = 80;

// ===========================================================================
// Binary min-heap on typed arrays (Dijkstra priority queue)
// ===========================================================================

class MinHeap {
  constructor(capacity) {
    this.keys = new Float64Array(capacity);
    this.values = new Int32Array(capacity);
    this.size = 0;
  }
  push(key, value) {
    if (this.size === this.keys.length) this.#grow();
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= key) break;
      this.keys[i] = this.keys[parent];
      this.values[i] = this.values[parent];
      i = parent;
    }
    this.keys[i] = key;
    this.values[i] = value;
  }
  pop() {
    const top = this.values[0];
    const last = --this.size;
    const key = this.keys[last];
    const value = this.values[last];
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= last) break;
      if (child + 1 < last && this.keys[child + 1] < this.keys[child]) child++;
      if (this.keys[child] >= key) break;
      this.keys[i] = this.keys[child];
      this.values[i] = this.values[child];
      i = child;
    }
    this.keys[i] = key;
    this.values[i] = value;
    return top;
  }
  #grow() {
    const keys = new Float64Array(this.keys.length * 2);
    const values = new Int32Array(this.values.length * 2);
    keys.set(this.keys);
    values.set(this.values);
    this.keys = keys;
    this.values = values;
  }
}

// ===========================================================================
// Router – Dijkstra over all floors of a building
// ===========================================================================

export class Router {
  /**
   * @param {import('./building.mjs').BuildingMap} buildingMap
   * @param {import('./strategies.mjs').RouteStrategy} [strategy]
   * @param {import('./access.mjs').AccessControl|null} [access] – Doors,
   *        lifts, stairs and places states (null = everything open).
   */
  constructor(buildingMap, strategy = new ShortestPathStrategy(), access = null) {
    this.buildingMap = buildingMap;
    this.strategy = strategy;
    this.access = access;
    /**
     * false (default): Dijkstra, as chosen in the design notebook.
     * true: A* with the straight-line distance on the floor plan, an
     * admissible and consistent heuristic (every step costs at least its
     * length), so A* returns a route of the same cost (« heuristique A*
     * optionnelle »). Switched on with ?astar in the app.
     */
    this.useHeuristic = false;
    this.#prepareConnectors();
  }

  /** @returns {'Dijkstra'|'A*'} Search in use (see useHeuristic). */
  get algorithm() {
    return this.useHeuristic ? 'A*' : 'Dijkstra';
  }

  /** @param {import('./strategies.mjs').RouteStrategy} strategy */
  setStrategy(strategy) {
    this.strategy = strategy;
  }

  /** @param {import('./access.mjs').AccessControl|null} access */
  setAccess(access) {
    this.access = access;
  }

  /** Cells blocked by closed doors, per floor (for the current search). */
  #blocked = [];
  /** Cells the current search keeps off on one floor (findRoute's `avoid`). */
  #avoid = null;

  /**
   * The closed doors for the next search. A strategy that opens the exits
   * (evacuation) lets the doors on the opening hours open from inside at
   * any time: only a door set closed stays shut.
   * @param {{level:number, cells:Uint8Array}|null} [avoid] – findRoute().
   */
  #refreshBlocked(avoid = null) {
    const access = this.access;
    const emergency = Boolean(this.strategy.opensExits);
    this.#avoid = avoid;
    this.#blocked = this.buildingMap.levels.map((level, floorIndex) => {
      const doors = access ? access.blockedCells(floorIndex, { emergency }) : null;
      if (!avoid || avoid.level !== level) return doors;
      return doors ? avoid.cells.map((cell, i) => cell || doors[i]) : avoid.cells;
    });
  }

  /** Price of a vertical edge: strategy, unless the stairs / lift is out of service. */
  #connectorPrice(link) {
    if (this.access && !this.access.isConnectorAvailable(link.connector.id)) return Infinity;
    return this.strategy.connectorCost(link.connector, link.levels);
  }

  /** Why no route exists when doors / lifts are closed, or null. */
  #closureReason(from, to) {
    const access = this.access;
    if (!access) return null;
    const summary = access.summary({ emergency: Boolean(this.strategy.opensExits) });
    if (!summary.closedDoors.length && !summary.outOfService.length) return null;
    this.access = null;
    const free = this.findRoute(from, to);
    this.access = access;
    if (!free.found || free.approximate) return null;
    if (summary.closedDoors.length && !summary.open) return 'Bâtiment fermé (horaires) : aucune entrée ouverte pour ce trajet';
    if (summary.closedDoors.length) return 'Aucune entrée ouverte pour ce trajet (portes fermées)';
    return 'Aucun escalier ni ascenseur en service pour ce trajet';
  }

  /**
   * findRoute
   * ---------
   * @param {{level:number,x:number,y:number}|string} from – Place id or point.
   * @param {{level:number,x:number,y:number}|string} to – Place id or point.
   * @param {Object} [options]
   * @param {{level:number, cells:Uint8Array}|null} [options.avoid] – Cells
   *        of one floor this route keeps off (1: not to walk on), as if
   *        they were walls (guidance/stair-route.mjs).
   * @returns {Object} { found, distance, legs, steps, strategy }
   */
  findRoute(from, to, { avoid = null } = {}) {
    const start = this.#resolve(from);
    const goal = this.#resolve(to);
    if (!start || !goal) return { found: false, reason: 'Point inconnu' };
    if (goal.place && this.access && this.access.isPlaceClosed(goal.place.id)) {
      return { found: false, reason: `${goal.place.name} est fermé`, strategy: this.strategy.label };
    }

    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    this.#refreshBlocked(avoid);
    const origin = this.#origin(start);
    const goalFloor = buildingMap.levels.indexOf(goal.level);
    const goalNode = goalFloor * n + goal.cell;
    if (origin.node === goalNode) return this.#alreadyThere();

    const [gx, gy] = buildingMap.cellCentre(goal.cell);
    // A*: straight-line distance on the floor plan (see useHeuristic)
    const heuristic = this.useHeuristic
      ? (node) => {
        const [x, y] = buildingMap.cellCentre(node % n);
        return Math.hypot(x - gx, y - gy);
      }
      : null;
    const search = this.#search(origin, { heuristic, stop: (node) => node === goalNode });

    // The plan may lack a doorway to the goal: stop at the closest point we
    // can reach on the goal's floor and say so, instead of failing silently.
    let endNode = goalNode;
    let gap = 0;
    if (search.reached < 0) {
      let best = -1;
      let bestDistance = Infinity;
      const offset = goalFloor * n;
      for (let cell = 0; cell < n; cell++) {
        if (!search.closed[offset + cell]) continue;
        const [x, y] = buildingMap.cellCentre(cell);
        const distance = Math.hypot(x - gx, y - gy);
        if (distance < bestDistance) { bestDistance = distance; best = offset + cell; }
      }
      const closure = this.#closureReason(from, to);
      if (closure) return { found: false, reason: closure, strategy: this.strategy.label };
      if (best < 0 || bestDistance > 30) {
        return { found: false, reason: 'Aucun itinéraire trouvé avec cette stratégie', strategy: this.strategy.label };
      }
      endNode = best;
      gap = bestDistance;
    }
    return this.#assemble(search, endNode, start, goal, { gap, startGap: origin.gap });
  }

  /**
   * distancesFrom
   * -------------
   * Single-source Dijkstra (no heuristic) from one endpoint to every place,
   * so the destination list can show walking distances in one pass.
   *
   * @param {Object|string} from – Place id or {level, x, y}.
   * @returns {Map<string, number>} Place id → walking cost in metres.
   */
  distancesFrom(from) {
    const start = this.#resolve(from);
    const result = new Map();
    if (!start) return result;
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    this.#refreshBlocked();
    const { cost, penalty } = this.#search(this.#origin(start));
    for (const place of buildingMap.getPlaces()) {
      const cell = buildingMap.snap(place.level, place.x, place.y);
      if (cell < 0) continue;
      const node = buildingMap.levels.indexOf(place.level) * n + cell;
      const value = cost[node] - penalty[node];
      if (Number.isFinite(value)) result.set(place.id, value);
    }
    return result;
  }

  /**
   * distancesTo
   * -----------
   * Walking costs from one endpoint to a few places (the stops of a visit):
   * the same Dijkstra as distancesFrom, stopped as soon as the last of the
   * places is settled instead of covering the whole building. A start or a
   * place off the connected plan (a pocket with no doorway drawn) counts
   * from its nearest connected cell plus that gap, as findRoute does; a
   * place on the start's own cell is 0 away. Closed places and places out
   * of reach are left out.
   *
   * @param {Object|string} from – Place id or {level, x, y}.
   * @param {string[]} placeIds – The places to measure.
   * @returns {Map<string, number>} Place id → walking cost in metres.
   */
  distancesTo(from, placeIds) {
    const result = new Map();
    const start = this.#resolve(from);
    if (!start) return result;
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    const network = this.#mainNetwork();
    // Before #origin(), which moves a start in a pocket onto the plan
    const startNode = buildingMap.levels.indexOf(start.level) * n + start.cell;
    /** @type {Map<number, Array<{id:string, gap:number}>>} node → places measured there */
    const targets = new Map();
    for (const id of new Set(placeIds || [])) {
      const place = buildingMap.getPlace(id);
      if (!place || (this.access && this.access.isPlaceClosed(place.id))) continue;
      const floor = buildingMap.levels.indexOf(place.level);
      let cell = floor < 0 ? -1 : buildingMap.snap(place.level, place.x, place.y);
      if (cell < 0) continue;
      if (floor * n + cell === startNode) { result.set(place.id, 0); continue; }
      let gap = 0;
      if (!network[floor * n + cell]) {
        const exit = this.#nearestMainCell(place.level, cell, 30);
        if (exit) { cell = exit.cell; gap = exit.distance; }
      }
      const node = floor * n + cell;
      if (!targets.has(node)) targets.set(node, []);
      targets.get(node).push({ id: place.id, gap });
    }
    if (!targets.size) return result;
    this.#refreshBlocked();
    const origin = this.#origin(start);
    const pending = new Set(targets.keys());
    pending.delete(origin.node);
    const search = pending.size
      ? this.#search(origin, { stop: (node) => pending.delete(node) && pending.size === 0 })
      : null;
    for (const [node, places] of targets) {
      let value = 0;
      if (node !== origin.node) {
        if (!search.closed[node]) continue;
        value = search.cost[node] - search.penalty[node];
      }
      if (!Number.isFinite(value)) continue;
      for (const { id, gap } of places) result.set(id, value + gap + origin.gap);
    }
    return result;
  }

  /**
   * findNearest
   * -----------
   * Route to the nearest of several places by walking cost (not as the crow
   * flies: a door on the other side of a wall is far), e.g. the way out in an
   * emergency. One Dijkstra from the start that stops at the first of the
   * places it reaches: that place is the nearest, and the route to it comes
   * from the same search.
   *
   * @param {Object|string} from – Place id or {level, x, y}.
   * @param {string[]} candidates – Place ids (unknown or closed ones skipped).
   * @param {Object} [options]
   * @param {import('./strategies.mjs').RouteStrategy} [options.strategy] – For
   *        this search only (the router's own strategy comes back after).
   * @returns {Object} findRoute() result plus `target` (the place chosen), or
   *          { found: false, reason }.
   */
  findNearest(from, candidates, { strategy = this.strategy } = {}) {
    const buildingMap = this.buildingMap;
    const places = [];
    for (const id of candidates || []) {
      const place = buildingMap.getPlace(id);
      if (!place || places.includes(place)) continue;
      if (this.access && this.access.isPlaceClosed(place.id)) continue;
      places.push(place);
    }
    if (!places.length) return { found: false, reason: 'Aucun lieu accessible parmi ceux demandés', strategy: strategy.label };
    const previous = this.strategy;
    this.strategy = strategy;
    try {
      if (places.length === 1) return { ...this.findRoute(from, places[0].id), target: places[0] };
      const start = this.#resolve(from);
      if (!start) return { found: false, reason: 'Point inconnu', strategy: strategy.label };
      const n = buildingMap.cellsPerFloor;
      /** @type {Map<number, Object>} node → goal endpoint (the first place listed on a shared cell) */
      const goals = new Map();
      for (const place of places) {
        const floor = buildingMap.levels.indexOf(place.level);
        const cell = floor < 0 ? -1 : buildingMap.snap(place.level, place.x, place.y);
        if (cell < 0) continue;
        const node = floor * n + cell;
        if (!goals.has(node)) goals.set(node, { level: place.level, cell, x: place.x, y: place.y, place });
      }
      this.#refreshBlocked();
      const origin = this.#origin(start);
      const here = goals.get(origin.node);
      if (here) return { ...this.#alreadyThere(), target: here.place };
      const search = this.#search(origin, { stop: (node) => goals.has(node) });
      if (search.reached < 0) return { found: false, reason: 'Aucun de ces lieux n’est joignable d’ici', strategy: strategy.label };
      const goal = goals.get(search.reached);
      return { ...this.#assemble(search, search.reached, start, goal, { startGap: origin.gap }), target: goal.place };
    } finally {
      this.strategy = previous;
    }
  }

  // ----- private ------------------------------------------------------------

  /** Result for a start already on the goal cell. */
  #alreadyThere() {
    return { found: true, distance: 0, legs: [], steps: [{ kind: 'arrive', text: 'Vous êtes déjà sur place.' }], strategy: this.strategy.label };
  }

  /**
   * Where a search starts: the start cell or, for a start inside a pocket
   * with no doorway on the plan, the nearest connected cell (`gap` metres
   * away, warned about in the steps). Changes start.cell in that case.
   *
   * @returns {{node:number, floor:number, room:number, gap:number}}
   */
  #origin(start) {
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    const floor = buildingMap.levels.indexOf(start.level);
    let gap = 0;
    if (!this.#mainNetwork()[floor * n + start.cell]) {
      const exit = this.#nearestMainCell(start.level, start.cell, 30);
      if (exit) { start.cell = exit.cell; gap = exit.distance; }
    }
    return { node: floor * n + start.cell, floor, room: buildingMap.roomIndex(start.level, start.cell), gap };
  }

  /**
   * #search
   * -------
   * Dijkstra over the cells of every floor (8-neighbour moves priced by the
   * clearance, stairs and lifts priced by the strategy, closed doors
   * skipped), A* when a heuristic is given. Leaving a room other than the
   * start room adds ROOM_EXIT_COST (kept apart in `penalty`). Stops at the
   * first node closed for which `stop` is true, else runs to the end.
   * Shared by findRoute, distancesFrom, distancesTo and findNearest.
   *
   * @param {{node:number, floor:number, room:number}} origin – #origin().
   * @param {Object} [options]
   * @param {Function|null} [options.heuristic] – node → lower bound to the goal.
   * @param {Function|null} [options.stop] – node → true at a goal.
   * @returns {{cost:Float32Array, parent:Int32Array, penalty:Float32Array, closed:Uint8Array, explored:number, reached:number, algorithm:string}}
   *          reached: the goal node, or -1; algorithm: 'A*' with a heuristic, else 'Dijkstra'.
   */
  #search(origin, { heuristic = null, stop = null } = {}) {
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    const total = n * buildingMap.levels.length;
    const cost = new Float32Array(total).fill(Infinity);
    const parent = new Int32Array(total).fill(-1);
    const penalty = new Float32Array(total); // room-exit costs included in `cost`
    const closed = new Uint8Array(total);
    const heap = new MinHeap(1 << 16);
    const { width, height, res } = buildingMap;

    cost[origin.node] = 0;
    heap.push(heuristic ? heuristic(origin.node) : 0, origin.node);
    let explored = 0;
    let reached = -1;
    while (heap.size) {
      const node = heap.pop();
      if (closed[node]) continue;
      closed[node] = 1;
      explored++;
      if (stop && stop(node)) { reached = node; break; }

      const floorIndex = Math.floor(node / n);
      const cell = node - floorIndex * n;
      const cells = buildingMap.cells[floorIndex];
      const rooms = buildingMap.roomCells[floorIndex];
      const blocked = this.#blocked[floorIndex];
      const room = rooms ? rooms[cell] : 0;
      const inOtherRoom = room > 0 && !(floorIndex === origin.floor && room === origin.room);
      const cx = cell % width;
      const cy = (cell - cx) / width;
      const base = cost[node];

      for (const [dx, dy, step] of OFFSETS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const neighbour = ny * width + nx;
        const value = cells[neighbour];
        if (!value || (blocked && blocked[neighbour])) continue;
        // A diagonal step needs one free side cell (narrow doorways are often
        // only diagonally open on a 25 cm grid)
        if (dx && dy && !cells[cy * width + nx] && !cells[ny * width + cx]) continue;
        const klass = value > 4 ? value - 4 : value;
        const next = floorIndex * n + neighbour;
        const exit = inOtherRoom && rooms[neighbour] !== room ? ROOM_EXIT_COST : 0;
        const candidate = base + step * res * CLEARANCE_COST[klass] + exit;
        if (candidate < cost[next]) {
          cost[next] = candidate;
          penalty[next] = penalty[node] + exit;
          parent[next] = node;
          heap.push(heuristic ? candidate + heuristic(next) : candidate, next);
        }
      }

      // Vertical edges (stairs / lifts)
      const links = this.verticalLinks.get(node);
      if (!links) continue;
      for (const link of links) {
        const price = this.#connectorPrice(link);
        if (!Number.isFinite(price)) continue;
        const candidate = base + price;
        if (candidate < cost[link.to]) {
          cost[link.to] = candidate;
          penalty[link.to] = penalty[node];
          parent[link.to] = node;
          heap.push(heuristic ? candidate + heuristic(link.to) : candidate, link.to);
        }
      }
    }
    return { cost, parent, penalty, closed, explored, reached, algorithm: heuristic ? 'A*' : 'Dijkstra' };
  }

  /**
   * #assemble
   * ---------
   * The route from a search's parents to `endNode`: per-floor legs (several
   * floors by the same stairs in one step), smoothed polylines, the steps
   * with the doors crossed in their place, and the warnings of an
   * approximate start or end.
   *
   * @returns {Object} findRoute() result.
   */
  #assemble(search, endNode, start, goal, { gap = 0, startGap = 0 } = {}) {
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    const { parent, cost, penalty, explored } = search;

    // Walk back the path and split it into per-floor legs
    const nodes = [];
    for (let node = endNode; node >= 0; node = parent[node]) nodes.push(node);
    nodes.reverse();

    let legs = [];
    let current = null;
    for (const node of nodes) {
      const floorIndex = Math.floor(node / n);
      const level = buildingMap.levels[floorIndex];
      if (!current || current.level !== level) {
        if (current) current.exit = this.#connectorAt(nodes, node, n);
        current = { level, cells: [] };
        legs.push(current);
      }
      current.cells.push(node % n);
    }

    // Climbing several floors with the same stairs is one step, not one per floor
    const merged = [];
    for (const leg of legs) {
      const previous = merged[merged.length - 1];
      if (previous && previous.exit && leg.exit && leg.cells.length <= 2 && previous.exit.id === leg.exit.id) {
        previous.exit = { ...leg.exit };
        continue;
      }
      merged.push(leg);
    }
    legs = merged;

    for (const leg of legs) {
      leg.points = this.#smooth(leg.level, leg.cells);
      leg.length = polylineLength(leg.points);
      delete leg.cells;
    }

    const walking = legs.reduce((sum, leg) => sum + leg.length, 0);
    // Doors crossed (entrances, exits): named in the steps, where they are crossed
    const doors = this.#doorsCrossed(nodes, n);
    const steps = placeDoorSteps(buildSteps(legs, start, goal, buildingMap), doors);
    if (gap > 0) {
      steps.splice(steps.length - 1, 0, {
        kind: 'warning',
        text: `Accès à confirmer : aucune porte vers ce local sur le plan (il reste ≈ ${Math.round(gap)} m).`,
        level: goal.level
      });
    }
    if (startGap > 0) {
      steps.splice(1, 0, {
        kind: 'warning',
        text: `Accès à confirmer : aucune porte de sortie sur le plan, départ du point relié le plus proche (≈ ${Math.round(startGap)} m).`,
        level: start.level
      });
    }
    return {
      found: true,
      approximate: gap > 0 || startGap > 0,
      gap: Math.max(gap, startGap),
      distance: walking,
      cost: cost[endNode] - penalty[endNode],
      legs,
      steps,
      doors: doors.map((door) => door.door.id),
      from: start,
      to: goal,
      strategy: this.strategy.label,
      algorithm: search.algorithm,
      explored
    };
  }

  /**
   * Entrances used by the grid path: each time the path goes from outside
   * to inside (or back), the door at that threshold, in order, with the
   * point of the threshold (x, y: where its step goes among the others).
   *
   * @returns {{door:Object, level:number, entering:boolean, x:number, y:number}[]}
   */
  #doorsCrossed(nodes, n) {
    const buildingMap = this.buildingMap;
    const crossed = [];
    for (let k = 1; k < nodes.length; k++) {
      const floor = Math.floor(nodes[k] / n);
      if (floor !== Math.floor(nodes[k - 1] / n)) continue;
      const level = buildingMap.levels[floor];
      const before = nodes[k - 1] % n;
      const cell = nodes[k] % n;
      const wasOutside = buildingMap.isOutdoor(level, before);
      if (wasOutside === buildingMap.isOutdoor(level, cell)) continue;
      const door = buildingMap.doorAtCell(level, wasOutside ? cell : before);
      if (!door) continue;
      const last = crossed[crossed.length - 1];
      // In and straight back out by the same door: the path only grazes the threshold
      if (last && last.door === door && last.entering !== wasOutside) crossed.pop();
      else {
        const [x, y] = buildingMap.cellCentre(wasOutside ? cell : before);
        crossed.push({ door, level, entering: wasOutside, x, y });
      }
    }
    return crossed;
  }

  /**
   * Cells connected to the main entrance through doors, stairs and lifts
   * (all strategies' connectors). Computed once, on first use.
   *
   * @returns {Uint8Array}
   */
  #mainNetwork() {
    if (this.mainMask) return this.mainMask;
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    const total = n * buildingMap.levels.length;
    const mask = new Uint8Array(total);
    const entrance = buildingMap.getPlace('ENTREE_PRINCIPALE') || buildingMap.getPlaces()[0];
    const cell = buildingMap.snap(entrance.level, entrance.x, entrance.y);
    if (cell < 0) { this.mainMask = mask.fill(1); return this.mainMask; }
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const startNode = buildingMap.levels.indexOf(entrance.level) * n + cell;
    queue[tail++] = startNode;
    mask[startNode] = 1;
    const width = buildingMap.width;
    while (head < tail) {
      const node = queue[head++];
      const floorIndex = Math.floor(node / n);
      const c = node - floorIndex * n;
      const cells = buildingMap.cells[floorIndex];
      const cx = c % width;
      const cy = (c - cx) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= buildingMap.height) continue;
          const neighbour = ny * width + nx;
          if (!cells[neighbour]) continue;
          if (dx && dy && !cells[cy * width + nx] && !cells[ny * width + cx]) continue;
          const next = floorIndex * n + neighbour;
          if (!mask[next]) { mask[next] = 1; queue[tail++] = next; }
        }
      }
      for (const link of this.verticalLinks.get(node) || []) {
        if (!mask[link.to]) { mask[link.to] = 1; queue[tail++] = link.to; }
      }
    }
    this.mainMask = mask;
    return mask;
  }

  #nearestMainCell(level, cell, maxMetres) {
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    const floorIndex = buildingMap.levels.indexOf(level);
    const mask = this.#mainNetwork();
    const [x0, y0] = buildingMap.cellCentre(cell);
    const radius = Math.round(maxMetres / buildingMap.res);
    const cx0 = cell % buildingMap.width;
    const cy0 = (cell - cx0) / buildingMap.width;
    let best = null;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = cx0 + dx;
        const cy = cy0 + dy;
        if (cx < 0 || cy < 0 || cx >= buildingMap.width || cy >= buildingMap.height) continue;
        const index = cy * buildingMap.width + cx;
        if (!mask[floorIndex * n + index]) continue;
        const [x, y] = buildingMap.cellCentre(index);
        const distance = Math.hypot(x - x0, y - y0);
        if (distance <= maxMetres && (!best || distance < best.distance)) best = { cell: index, distance };
      }
    }
    return best;
  }

  #resolve(endpoint) {
    const buildingMap = this.buildingMap;
    if (typeof endpoint === 'string') {
      const place = buildingMap.getPlace(endpoint);
      if (!place) return null;
      const cell = buildingMap.snap(place.level, place.x, place.y);
      return cell < 0 ? null : { level: place.level, cell, x: place.x, y: place.y, place };
    }
    if (endpoint && Number.isFinite(endpoint.x)) {
      const level = endpoint.level ?? 0;
      const cell = buildingMap.snap(level, endpoint.x, endpoint.y, endpoint.maxSnap ?? 25);
      return cell < 0 ? null : { level, cell, x: endpoint.x, y: endpoint.y, place: null };
    }
    return null;
  }

  #prepareConnectors() {
    const buildingMap = this.buildingMap;
    const n = buildingMap.cellsPerFloor;
    /** @type {Map<number, Array<{to:number, connector:Object, levels:number}>>} */
    this.verticalLinks = new Map();
    this.connectorNodes = new Map();
    for (const connector of buildingMap.connectors) {
      const nodes = [];
      for (const level of connector.levels) {
        const floorIndex = buildingMap.levels.indexOf(level);
        if (floorIndex < 0) continue;
        const cell = buildingMap.snap(level, connector.x, connector.y, 5);
        if (cell < 0) continue;
        nodes.push({ level, node: floorIndex * n + cell });
      }
      this.connectorNodes.set(connector.id, nodes);
      for (const a of nodes) {
        for (const b of nodes) {
          if (a === b) continue;
          const levels = Math.abs(a.level - b.level);
          // Stairs go floor by floor; a lift serves every floor directly.
          if (connector.kind === 'stairs' && levels !== 1) continue;
          if (!this.verticalLinks.has(a.node)) this.verticalLinks.set(a.node, []);
          this.verticalLinks.get(a.node).push({ to: b.node, connector, levels });
        }
      }
    }
  }

  #connectorAt(nodes, arrivalNode, n) {
    const index = nodes.indexOf(arrivalNode);
    const departure = nodes[index - 1];
    for (const link of this.verticalLinks.get(departure) || []) {
      if (link.to === arrivalNode) {
        return {
          id: link.connector.id,
          kind: link.connector.kind,
          name: link.connector.name,
          toLevel: this.buildingMap.levels[Math.floor(arrivalNode / n)]
        };
      }
    }
    return null;
  }

  /** String-pulling: keep a cell only when the straight line would leave clear space. */
  #smooth(level, cells) {
    const buildingMap = this.buildingMap;
    const points = cells.map((cell) => buildingMap.cellCentre(cell));
    if (points.length <= 2) return points;
    const out = [points[0]];
    let anchor = 0;
    for (let i = 2; i < points.length; i++) {
      if (!this.#lineClear(level, points[anchor], points[i])) {
        out.push(points[i - 1]);
        anchor = i - 1;
      }
    }
    out.push(points[points.length - 1]);
    return out;
  }

  /**
   * A shortcut is kept only with clear space all along and without cutting
   * into a room that neither end is in (routes enter rooms by their doors).
   */
  #lineClear(level, [x0, y0], [x1, y1]) {
    const buildingMap = this.buildingMap;
    const distance = Math.hypot(x1 - x0, y1 - y0);
    const samples = Math.ceil(distance / (buildingMap.res * 0.5));
    const roomA = buildingMap.roomIndex(level, buildingMap.cellIndex(x0, y0));
    const roomB = buildingMap.roomIndex(level, buildingMap.cellIndex(x1, y1));
    // Side clearance: a walker's width must fit along the shortcut, so the
    // line never slips between two wall cells that only touch at a corner
    const px = distance ? (-(y1 - y0) / distance) * SHORTCUT_CLEARANCE : 0;
    const py = distance ? ((x1 - x0) / distance) * SHORTCUT_CLEARANCE : 0;
    const avoid = this.#avoid && this.#avoid.level === level ? this.#avoid.cells : null;
    for (let s = 1; s < samples; s++) {
      const t = s / samples;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const index = buildingMap.cellIndex(x, y);
      if (buildingMap.walkClass(level, index) < 2 || (avoid && avoid[index])) return false;
      if (!buildingMap.walkClass(level, buildingMap.cellIndex(x + px, y + py))) return false;
      if (!buildingMap.walkClass(level, buildingMap.cellIndex(x - px, y - py))) return false;
      const room = buildingMap.roomIndex(level, index);
      if (room && room !== roomA && room !== roomB) return false;
    }
    return true;
  }
}
