/**
 * ==========================================================================
 * Module       : render/immersive/immersive-view.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.1.0 (the user walks: ZQSD / mouse / joystick, collisions)
 * Description  : First-person walk through the building, driven by the user
 *                like a game: the same WebGPU scene as the map (building,
 *                furnished rooms, doors with name plates, ceilings, sky)
 *                seen from eye height. A view of the animation loop:
 *                  update()  reads the controls (player-controls.mjs), moves
 *                            the walker with collisions against the walls,
 *                            closed doors and furniture, handles the stairs
 *                            and lifts, follows the route (instruction,
 *                            waypoint, off-route → new route, arrival);
 *                  render()  draws the scene from the walker's eyes.
 *                The route is drawn on the floor (route-ribbon.mjs).
 * ==========================================================================
 */

import * as THREE from 'three';
import { RoutePath, WALK_SURFACE } from '../../guidance/route-path.mjs';
import { RouteFollower } from '../../guidance/route-follower.mjs';
import { RouteRibbon } from './route-ribbon.mjs';
import { PlayerControls } from './player-controls.mjs';

export const WALK_SPEED = 1.5;     // m/s
const RUN_SPEED = 3.2;
const ACCELERATION = 10;           // velocity easing (1/s)
const EYE_HEIGHT = 1.62;
const RADIUS = 0.24;               // walker's body radius for collisions (keeps the eyes off the walls)
const ROUTE_RADIUS = 0;            // on the route line itself: the grid route may slip diagonally between two wall cells
const CONNECTOR_REACH = 1.6;       // stairs / lift usable within this distance
const OFF_ROUTE = 3.5;             // metres from the route before rerouting
const ARRIVAL = 2.2;
const UPDATE_EVERY_MS = 100;

export class ImmersiveView {
  /**
   * @param {import('../map-view.mjs').MapView} mapView – Owner of the renderer,
   *        the animation loop and the scene.
   */
  constructor(mapView) {
    this.map = mapView;
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 1500);
    this.camera.rotation.order = 'YXZ';
    this.active = false;
    this.onUpdate = () => {};
    this.onEnd = () => {};
    this.onReroute = () => {};
    this.controls = null;
  }

  /** Controls are created once the canvas exists (after MapView.init). */
  #ensureControls() {
    if (this.controls) return;
    this.controls = new PlayerControls(this.map.renderer.domElement, {
      joystick: document.getElementById('walk-joystick'),
      onUse: () => this.useConnector(),
      onLockChange: (locked) => this.#emit(true, { locked })
    });
  }

  // ---------------------------------------------------------------- control

  /**
   * start
   * -----
   * @param {Object} route – Router result (the walker starts at its start).
   * @param {Object} options
   * @param {import('../../core/router.mjs').Router} options.router – For new routes.
   * @param {string} options.destinationId
   * @param {Function} [options.onUpdate] – (state) for the HUD.
   * @param {Function} [options.onEnd]
   * @param {Function} [options.onReroute] – (route) new route after leaving it.
   * @returns {boolean}
   */
  start(route, { router, destinationId, onUpdate = () => {}, onEnd = () => {}, onReroute = () => {} }) {
    if (this.active) this.stop();
    const path = new RoutePath(route, this.map.buildingMap.floorHeight);
    if (!path.valid) return false;
    this.#ensureControls();
    this.router = router;
    this.destinationId = destinationId;
    this.destination = this.map.buildingMap.getPlace(destinationId);
    this.onUpdate = onUpdate;
    this.onEnd = onEnd;
    this.onReroute = onReroute;
    this.arrived = false;
    this.offRouteSince = null;
    this.notice = null;
    this.velocity = { x: 0, y: 0 };
    this.bob = 0;
    this.lastEmit = 0;

    this.group = new THREE.Group();
    this.group.name = 'walk';
    // Ceiling light over the walker: local shading on walls and furniture
    this.lamp = new THREE.PointLight(0xfff1dc, 7, 11, 1.4);
    this.group.add(this.lamp);
    this.map.scene.add(this.group);
    this.map.enterImmersive();

    const start = path.at(0);
    this.player = { x: start.x, y: start.y, level: start.level };
    this.yaw = -THREE.MathUtils.degToRad(path.bearingAt(0, 3));
    this.pitch = -0.05;
    this.#setRoute(route, path);
    this.#showLevel(start.level, true);
    this.#unstick();

    const loop = this.map.loop;
    loop.add(this);
    loop.setView(this);
    this.controls.enable();
    this.active = true;
    this.#emit(true);
    return true;
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.controls.disable();
    const loop = this.map.loop;
    loop.remove(this);
    if (this.ribbon) loop.remove(this.ribbon);
    loop.setView(this.map);
    this.map.scene.remove(this.group);
    this.ribbon?.dispose();
    this.ribbon = null;
    // Every piece of furniture back for the map views
    for (const level of this.clearedLevels || []) this.map.interior.clearFurnitureAlong(level, new Set());
    this.clearedLevels = new Set();
    this.shownLevel = undefined;
    this.map.exitImmersive();
    this.onEnd();
  }

  /** E / button: take the stairs or the lift in front of the walker. */
  useConnector(level = null) {
    const near = this.nearConnector;
    if (!this.active || !near) return;
    const target = level ?? near.suggested ?? (near.levels.length === 1 ? near.levels[0] : null);
    if (target === null || target === undefined || target === this.player.level) return;
    const map = this.map.buildingMap;
    const cell = map.snap(target, near.connector.x, near.connector.y, 6);
    if (cell < 0) return;
    const [x, y] = map.cellCentre(cell);
    this.climb = { from: this.player.level * map.floorHeight + WALK_SURFACE, start: performance.now(), duration: 1100 };
    this.player = { x, y, level: target };
    this.velocity = { x: 0, y: 0 };
    this.notice = `${near.connector.kind === 'lift' ? 'Ascenseur' : 'Escalier'} → ${map.levelName(target)}`;
    this.noticeUntil = performance.now() + 2200;
    this.#showLevel(target);
    this.#unstick();
    // Face the way on: the route a few metres ahead on the new floor
    if (this.path) {
      const s = this.path.project(target, this.player.x, this.player.y);
      const ahead = this.path.at(Math.min(this.path.length, s + 3));
      if (ahead.level === target && Math.hypot(ahead.x - this.player.x, ahead.y - this.player.y) > 0.3) {
        this.yaw = -Math.atan2(ahead.x - this.player.x, ahead.y - this.player.y);
        this.pitch = 0;
      }
    }
    this.#emit(true, { transition: true });
  }

  // ------------------------------------------------- animation loop (hooks)

  update({ delta }) {
    if (!this.active) return;
    const map = this.map.buildingMap;

    // Look
    const look = this.controls.consumeLook();
    this.yaw -= look.x;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y, -1.2, 1.1);
    // Arrival: the view turns smoothly toward the room (until the user looks)
    if (this.lookAt) {
      if (look.x || look.y || performance.now() > this.lookAt.until) {
        this.lookAt = null;
      } else {
        const diff = Math.atan2(Math.sin(this.lookAt.yaw - this.yaw), Math.cos(this.lookAt.yaw - this.yaw));
        this.yaw += diff * Math.min(1, delta * 3);
        this.pitch += (-0.08 - this.pitch) * Math.min(1, delta * 3);
      }
    }
    // Stairs / lift: a short climb to the new floor, no walking meanwhile
    const climbing = this.climb && performance.now() < this.climb.start + this.climb.duration;
    if (this.climb && !climbing) this.climb = null;

    // Move (relative to where the walker looks), eased, with collisions
    const { forward, strafe, run } = climbing ? { forward: 0, strafe: 0, run: false } : this.controls.move;
    const speed = run ? RUN_SPEED : WALK_SPEED;
    const length = Math.hypot(forward, strafe) || 1;
    // Plan frame: x east, y north; yaw 0 looks north (−Z)
    const fx = -Math.sin(this.yaw);
    const fy = Math.cos(this.yaw);
    const rx = fy;
    const ry = -fx;
    const targetX = ((fx * forward + rx * strafe) / length) * speed * Math.min(1, length);
    const targetY = ((fy * forward + ry * strafe) / length) * speed * Math.min(1, length);
    const k = Math.min(1, delta * ACCELERATION);
    this.velocity.x += (targetX - this.velocity.x) * k;
    this.velocity.y += (targetY - this.velocity.y) * k;
    this.#moveBy(this.velocity.x * delta, this.velocity.y * delta);
    const moving = Math.hypot(this.velocity.x, this.velocity.y);
    this.bob += moving * delta * 5.2;

    this.#followRoute();
    this.#findConnector();

    // Camera at the eyes
    let base = this.player.level * map.floorHeight + WALK_SURFACE;
    if (climbing) {
      const t = (performance.now() - this.climb.start) / this.climb.duration;
      const eased = t * t * (3 - 2 * t);
      base = this.climb.from + (base - this.climb.from) * eased;
    }
    const bob = Math.sin(this.bob) * 0.025 * Math.min(1, moving / WALK_SPEED);
    this.camera.position.set(this.player.x, base + EYE_HEIGHT + bob, -this.player.y);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    this.lamp.position.set(this.player.x - Math.sin(this.yaw) * 1.2, base + 2.9, -this.player.y - Math.cos(this.yaw) * 1.2);
    const canvas = this.map.renderer.domElement;
    const aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
    if (Math.abs(this.camera.aspect - aspect) > 1e-3) {
      this.camera.aspect = aspect;
      // Portrait phones: a wider vertical angle so the corridor fits across
      this.camera.fov = aspect < 1 ? 84 : 72;
      this.camera.updateProjectionMatrix();
    }
    this.#emit(false);
  }

  frameInterval() {
    return 0;
  }

  render(renderer) {
    renderer.render(this.map.scene, this.camera);
  }

  // ------------------------------------------------------------- movement

  /** True when a point of the plan is solid: wall, closed door or furniture. */
  #solid(x, y) {
    const map = this.map.buildingMap;
    const floorIndex = map.levels.indexOf(this.player.level);
    const cell = map.cellIndex(x, y);
    if (cell < 0 || !map.cells[floorIndex][cell]) return true;
    const doors = this.map.access ? this.map.access.blockedCells(floorIndex) : null;
    if (doors && doors[cell]) return true;
    return Boolean(this.footprints && this.footprints[cell]);
  }

  /**
   * True when the walker's body overlaps something solid. The body is
   * RADIUS wide, narrower on the route line so the route always fits.
   */
  #blocked(x, y) {
    const map = this.map.buildingMap;
    const core = this.routeCore && this.routeCore.get(this.player.level);
    const r = core && core.has(map.cellIndex(x, y)) ? ROUTE_RADIUS : RADIUS;
    if (!r) return this.#solid(x, y);
    const d = r * Math.SQRT1_2;
    for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [d, -d], [-d, d], [-d, -d]]) {
      if (this.#solid(x + dx, y + dy)) return true;
    }
    return false;
  }

  /** Unit normal of the walls around (x, y), pointing away from them (null in the open). */
  #wallNormal(x, y) {
    let nx = 0;
    let ny = 0;
    const reach = RADIUS + 0.12;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      if (this.#solid(x + cx * reach, y + cy * reach)) { nx -= cx; ny -= cy; }
    }
    const length = Math.hypot(nx, ny);
    return length > 1e-6 ? [nx / length, ny / length] : null;
  }

  /** The step (sx, sy) rotated by ±20…80°, shortened with the angle; first free one. */
  #slide(x, y, sx, sy) {
    // ≤ 80°: always some progress forward (no back-and-forth along a wall)
    for (const degrees of [20, 40, 60, 80]) {
      const a = THREE.MathUtils.degToRad(degrees);
      const k = Math.max(0.3, Math.cos(a));
      for (const sign of [1, -1]) {
        const c = Math.cos(a * sign);
        const sn = Math.sin(a * sign);
        const nx = x + (sx * c - sy * sn) * k;
        const ny = y + (sx * sn + sy * c) * k;
        if (!this.#blocked(nx, ny)) return [nx, ny];
      }
    }
    return null;
  }

  /**
   * One step from (x, y) toward the route (its nearest point a little ahead),
   * when the walker is within 2 m of it; null otherwise.
   */
  #towardRoute(x, y, step, ahead = 0.6) {
    if (!this.path) return null;
    const s = this.path.project(this.player.level, x, y);
    const near = this.path.at(s);
    const off = Math.hypot(near.x - x, near.y - y);
    if (near.level !== this.player.level || off > 2 || (!ahead && off < 0.02)) return null;
    const target = this.path.at(Math.min(this.path.length, s + ahead));
    const tx = target.x - x;
    const ty = target.y - y;
    const length = Math.hypot(tx, ty);
    if (length < 1e-3) return null;
    return [x + (tx / length) * step, y + (ty / length) * step];
  }

  /** Spawned inside furniture or a wall: move to the nearest free spot. */
  #unstick() {
    if (!this.#blocked(this.player.x, this.player.y)) return;
    for (let r = 0.25; r <= 4; r += 0.25) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const x = this.player.x + Math.cos(a) * r;
        const y = this.player.y + Math.sin(a) * r;
        if (!this.#blocked(x, y)) { this.player.x = x; this.player.y = y; return; }
      }
    }
  }

  /** Moves with sliding along walls (x then y when the diagonal is blocked). */
  #moveBy(dx, dy) {
    if (!dx && !dy) return;
    const { x, y } = this.player;
    // Sub-steps: never jump through a thin wall when running
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.08));
    let px = x;
    let py = y;
    for (let i = 0; i < steps; i++) {
      const sx = dx / steps;
      const sy = dy / steps;
      if (!this.#blocked(px + sx, py + sy)) { px += sx; py += sy; continue; }
      // Wall sliding: keep the part of the step along the wall (no jitter)
      const normal = this.#wallNormal(px, py);
      if (normal) {
        const into = sx * normal[0] + sy * normal[1];
        if (into < 0) {
          const tx = sx - into * normal[0];
          const ty = sy - into * normal[1];
          // (only a real glance off the wall: walking straight into it is left to the route pull)
          if (Math.hypot(tx, ty) > 0.35 * Math.hypot(sx, sy) && !this.#blocked(px + tx, py + ty)) { px += tx; py += ty; continue; }
        }
      }
      // Door magnetism: blocked near the route → step toward the route line
      // (a little ahead, else straight across to it, e.g. off a wall corner);
      // the route line is always wide enough for the walker
      const step = Math.hypot(sx, sy);
      const assist = [this.#towardRoute(px, py, step, 0.6), this.#towardRoute(px, py, step, 0)]
        .find((point) => point && !this.#blocked(point[0], point[1]));
      if (assist) { [px, py] = assist; continue; }
      // Corners: the same step turned a little more each time
      const slid = this.#slide(px, py, sx, sy);
      if (slid) { [px, py] = slid; continue; }
      break;
    }
    this.player.x = px;
    this.player.y = py;
  }

  // -------------------------------------------------------------- route

  #setRoute(route, path = new RoutePath(route, this.map.buildingMap.floorHeight)) {
    this.route = route;
    this.path = path;
    this.follower = new RouteFollower(route);
    this.#clearRouteCells();
    if (this.shownLevel !== undefined) this.#applyFurniture(this.shownLevel);
    this.#buildRibbon();
  }

  /**
   * Cells within ~0.5 m of the route, per floor: furniture standing there is
   * hidden for the walk, so the route is always passable (some plans route
   * through furnished rooms).
   */
  #clearRouteCells() {
    const map = this.map.buildingMap;
    this.routeCells = new Map();
    this.routeCore = new Map();
    const reach = Math.ceil(0.5 / map.res);
    for (let s = 0; s <= this.path.length; s += map.res / 2) {
      const p = this.path.at(s);
      let cells = this.routeCells.get(p.level);
      if (!cells) this.routeCells.set(p.level, (cells = new Set()));
      let core = this.routeCore.get(p.level);
      if (!core) this.routeCore.set(p.level, (core = new Set()));
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const cell = map.cellIndex(p.x + dx * map.res, p.y + dy * map.res);
        if (cell >= 0) core.add(cell);
      }
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const cell = map.cellIndex(p.x + dx * map.res, p.y + dy * map.res);
          if (cell >= 0) cells.add(cell);
        }
      }
    }
  }

  /** Furniture of a floor, minus the pieces on the route; their footprints for collisions. */
  #applyFurniture(level) {
    (this.clearedLevels ||= new Set()).add(level);
    this.footprints = this.map.interior.clearFurnitureAlong(level, (this.routeCells && this.routeCells.get(level)) || new Set());
  }

  #buildRibbon() {
    if (this.ribbon) {
      this.map.loop.remove(this.ribbon);
      this.group.remove(this.ribbon.object);
      this.ribbon.dispose();
    }
    this.ribbon = new RouteRibbon(this.path, { level: this.player.level });
    this.group.add(this.ribbon.object);
    this.map.loop.add(this.ribbon);
  }

  /** Instruction, distance left, off-route detection and arrival. */
  #followRoute() {
    const { player } = this;
    const path = this.path;
    const s = path.project(player.level, player.x, player.y);
    const pose = path.at(s);
    this.s = s;
    const sameFloor = pose.level === player.level;
    this.distanceToRoute = sameFloor ? Math.hypot(pose.x - player.x, pose.y - player.y) : Infinity;

    // Arrival
    const goal = this.destination;
    const inGoalRoom = goal && goal.level === player.level && this.map.buildingMap.roomAt(player.level, this.map.buildingMap.cellIndex(player.x, player.y)) === goal.id;
    if (goal && !this.arrived && goal.level === player.level && (inGoalRoom || Math.hypot(goal.x - player.x, goal.y - player.y) < ARRIVAL)) {
      this.arrived = true;
      this.#faceRoom(goal);
      this.notice = `Vous êtes arrivé : ${goal.name}`;
      this.noticeUntil = performance.now() + 6000;
      this.#emit(true);
    }

    // Off the route for a while: a new route from here
    if (!this.arrived && this.distanceToRoute > OFF_ROUTE) {
      this.offRouteSince = this.offRouteSince ?? performance.now();
      if (performance.now() - this.offRouteSince > 1200) this.#reroute();
    } else {
      this.offRouteSince = null;
    }
  }

  /** Turns the view toward the middle of the destination room. */
  #faceRoom(goal) {
    const map = this.map.buildingMap;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let i = 0; i < map.cellsPerFloor; i++) {
      if (map.roomAt(goal.level, i) !== goal.id) continue;
      const [x, y] = map.cellCentre(i);
      sx += x; sy += y; n++;
    }
    const [tx, ty] = n ? [sx / n, sy / n] : [goal.x, goal.y];
    if (Math.hypot(tx - this.player.x, ty - this.player.y) < 0.5) return;
    this.lookAt = { yaw: -Math.atan2(tx - this.player.x, ty - this.player.y), until: performance.now() + 2500 };
  }

  #reroute() {
    this.offRouteSince = null;
    const route = this.router.findRoute({ level: this.player.level, x: this.player.x, y: this.player.y, maxSnap: 4 }, this.destinationId);
    if (!route || !route.found || !route.legs.length) return;
    this.#setRoute(route);
    this.notice = 'Nouvel itinéraire depuis votre position';
    this.noticeUntil = performance.now() + 2500;
    this.onReroute(route);
  }

  /** Stairs / lift within reach: offer the floors; suggest the route's next floor. */
  #findConnector() {
    const map = this.map.buildingMap;
    const { player } = this;
    let near = null;
    for (const connector of map.connectors) {
      if (!connector.levels.includes(player.level) || connector.levels.length < 2) continue;
      if (this.map.access && !this.map.access.isConnectorAvailable(connector.id)) continue;
      const distance = Math.hypot(connector.x - player.x, connector.y - player.y);
      if (distance < CONNECTOR_REACH && (!near || distance < near.distance)) near = { connector, distance };
    }
    if (near) {
      const legIndex = this.route.legs.findIndex((leg) => leg.level === player.level && leg.exit && leg.exit.id === near.connector.id);
      const routeNext = legIndex >= 0 ? this.route.legs[legIndex + 1]?.level : null;
      const reachable = near.connector.kind === 'stairs'
        ? near.connector.levels.filter((l) => Math.abs(l - player.level) === 1)
        : near.connector.levels.filter((l) => l !== player.level);
      near.levels = reachable;
      // Highlighted floor: only when the route leaves this floor by this connector
      near.suggested = routeNext ?? null;
    }
    const changed = (near && near.connector.id) !== (this.nearConnector && this.nearConnector.connector.id);
    this.nearConnector = near;
    if (changed) this.#emit(true);
  }

  #showLevel(level, initial = false) {
    if (this.shownLevel === level && !initial) return;
    this.shownLevel = level;
    this.map.showImmersiveLevel(level);
    this.#applyFurniture(level);
    if (!initial) this.#buildRibbon();
  }

  // ------------------------------------------------------------------ HUD

  #emit(force, extra = {}) {
    const now = performance.now();
    if (!force && now - this.lastEmit < UPDATE_EVERY_MS) return;
    this.lastEmit = now;
    const path = this.path;
    const s = this.s ?? 0;
    const pose = path.at(s);
    const follower = this.follower;
    follower.legIndex = pose.leg;
    follower.s = pose.legS;
    follower.arrived = this.arrived;
    const state = follower.state(null);
    // Waypoint: a point a few metres ahead on the route (this floor)
    const ahead = path.at(Math.min(path.length, s + 4));
    const target = ahead.level === this.player.level ? ahead : (this.nearConnector ? this.nearConnector.connector : ahead);
    const bearing = Math.atan2(target.x - this.player.x, target.y - this.player.y);
    const facing = Math.atan2(-Math.sin(this.yaw), Math.cos(this.yaw));
    this.onUpdate({
      ...state,
      ...extra,
      level: this.player.level,
      player: { ...this.player, heading: THREE.MathUtils.radToDeg(facing) },
      // Walking distance as the route card counts it (the path also has the stairs' height)
      remaining: Math.max(0, (this.route.distance ?? path.length) * (1 - s / (path.length || 1))),
      progress: path.length ? s / path.length : 0,
      waypoint: THREE.MathUtils.radToDeg(bearing - facing),
      offRoute: this.distanceToRoute > OFF_ROUTE * 0.6,
      arrived: this.arrived,
      connector: this.nearConnector ? { ...this.nearConnector.connector, levels: this.nearConnector.levels, suggested: this.nearConnector.suggested } : null,
      notice: this.notice && now < (this.noticeUntil || 0) ? this.notice : null,
      locked: this.controls.locked,
      route: this.route,
      stats: this.map.loop.stats
    });
  }
}
