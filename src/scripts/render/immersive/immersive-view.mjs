/**
 * ==========================================================================
 * Module       : render/immersive/immersive-view.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (relocate() at a QR card and changeDestination() for the emergency exit, the walk goes on, through the doors that open from inside; phone link: the phone's AR guidance arrow, same place and aim; start in the plan's doorway, damped pitch, start figure, phone FOV; climbs the real stair flights; route pull and way round obstacles, doors open as you come, arrival at the door; the user walks: ZQSD / mouse / joystick, collisions)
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
import { climbPath } from '../../core/stairwells.mjs';
import { StartAvatar } from './start-avatar.mjs';
import { GuideArrow } from './guide-arrow.mjs';
import { FOLLOW_RATE } from '../../guidance/phone-pose.mjs';

export const WALK_SPEED = 1.5;     // m/s
const RUN_SPEED = 3.2;
const ACCELERATION = 10;           // velocity easing (1/s)
const EYE_HEIGHT = 1.62;
const RADIUS = 0.24;               // walker's body radius for collisions (keeps the eyes off the walls)
const SQUEEZE_CLEARANCE = 0.04;    // even squeezing along the route, never closer to a wall line
const ROUTE_RADIUS = 0.17;         // on the route line (narrow doors); still clear of the wall faces
const CLIMB_SPEED = 1.1;           // m/s along the flights
const CONNECTOR_REACH = 1.8;       // stairs / lift usable within this distance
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
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.08, 1500);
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
  start(route, { router, destinationId, onUpdate = () => {}, onEnd = () => {}, onReroute = () => {}, remote = null, preview = false }) {
    // remote: a phone whose real movements drive the walker ({ current() → pose on the plan })
    this.remote = remote;
    if (this.active) this.stop();
    this.destination = this.map.buildingMap.getPlace(destinationId);
    route = this.#toDoor(route);
    const path = new RoutePath(route, this.map.buildingMap.floorHeight);
    if (!path.valid) return false;
    this.#ensureControls();
    this.router = router;
    this.destinationId = destinationId;
    this.onUpdate = onUpdate;
    this.onEnd = onEnd;
    this.onReroute = onReroute;
    this.arrived = false;
    this.unlinked = null;
    this.walked = 0;
    this.walkedMark = 0;
    this.clock = 0;
    this.escapeUntil = 0;   // timers and caches of the previous walk
    this.watch = null;
    this.wayCache = null;
    this.climb = null;
    this.lookAt = null;
    this.offRouteSince = null;
    this.notice = null;
    this.velocity = { x: 0, y: 0 };
    this.bob = 0;
    this.lastEmit = 0;

    this.group = new THREE.Group();
    this.group.name = 'walk';
    // Ceiling light over the walker: local shading on walls and furniture
    this.lamp = new THREE.PointLight(0xfff1dc, 3, 10, 1.4);
    this.group.add(this.lamp);
    // « Stand like me » figure of the phone link (hidden in ordinary walks)
    this.avatar = new StartAvatar();
    this.group.add(this.avatar.object);
    // The phone's AR guidance arrow, the same in this view (phone link)
    this.guideArrow = new GuideArrow();
    this.group.add(this.guideArrow.object);
    this.preview = false;
    this.transition = null;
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
    if (!this.remote) this.controls.enable(); // following a phone: no keyboard / mouse walking
    this.active = true;
    if (preview) this.setPreview(true);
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
    this.avatar?.dispose();
    this.avatar = null;
    // Every piece of furniture back for the map views
    for (const level of this.clearedLevels || []) {
      this.map.interior.clearFurnitureAlong(level, new Set());
      this.map.interior.doorsOf(level)?.closeAll();
    }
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
    if (!near.levels.includes(target)) return;
    if (target === null || target === undefined || target === this.player.level) return;
    const map = this.map.buildingMap;
    // Stairs with flights in the model: walk up / down them
    if (near.connector.kind === 'stairs' && this.#climbStairs(near.connector, target)) return;
    // Lift (or stairs the plans do not draw): a short ride with a fade;
    // arrive where the route goes on (the next leg's start), else at the
    // connector's walkable spot on that floor
    const next = this.route.legs.find((leg, i) => i > 0 && leg.level === target && this.route.legs[i - 1].exit && this.route.legs[i - 1].exit.id === near.connector.id);
    const spot = next ? next.points[0] : this.#anchor(near.connector, target);
    if (!spot) return;
    const [x, y] = spot;
    const floors = Math.abs(target - this.player.level);
    this.climb = { from: this.player.level * map.floorHeight + WALK_SURFACE, t: 0, duration: near.connector.kind === 'lift' ? 1.4 : 1.1 * floors };
    this.player = { x, y, level: target };
    this.s = null; // progress found again on the new floor
    this.velocity = { x: 0, y: 0 };
    this.notice = `${near.connector.kind === 'lift' ? 'Ascenseur' : 'Escalier'} → ${map.levelName(target)}`;
    this.noticeUntil = performance.now() + 2200;
    this.#showLevel(target);
    this.#unstick();
    this.#faceRouteAhead();
    this.#emit(true, { transition: true });
  }

  /**
   * Starts / stops following a phone during the walk (null: the keyboard and
   * mouse walk again, from where the phone left the walker).
   */
  setRemote(remote) {
    this.remote = remote;
    if (!this.active) return;
    if (remote) {
      this.controls.disable();
    } else {
      this.preview = false;
      this.transition = null;
      this.avatar.object.visible = false;
      this.controls.enable();
    }
  }

  /**
   * setPreview
   * ----------
   * true: the phone is linked but not calibrated yet — third-person view of
   * the figure standing where the user must stand, facing the way the route
   * goes from there. false: the phone is calibrated on that pose — the
   * camera glides into the figure's eyes and the phone drives the walk.
   */
  setPreview(on) {
    if (!this.active) return;
    if (on) {
      // Starting in a room (or at a QR card in one): stand in its doorway (a place one can find), facing out along the route
      const door = this.walkedHere < 0.5 ? this.#toRoomDoor() : null;
      this.previewBearing = door ? door.bearing : ((this.path.bearingAt(this.s ?? 0, 3) % 360) + 360) % 360;
      this.yaw = -THREE.MathUtils.degToRad(this.previewBearing);
      this.pitch = -0.05;
      this.velocity = { x: 0, y: 0 };
      this.preview = true;
      this.transition = null;
      this.avatar.object.visible = true;
      this.controls.disable();
    } else if (this.preview) {
      this.preview = false;
      this.transition = { t: 0, duration: 1.3, from: this.camera.position.clone(), fromQuat: this.camera.quaternion.clone() };
    }
    this.#emit(true);
  }

  /**
   * When the route starts inside a room: the walker stands just outside the
   * plan's doorway the route leaves by (a place anyone can find: back to the
   * room, in the door frame), facing straight out of the door — a direction
   * the body finds by itself, unlike the route's first diagonal.
   * @returns {{bearing: number}|null} Facing (degrees from north), or null.
   */
  #toRoomDoor() {
    const map = this.map.buildingMap;
    const start = this.path.at(0);
    const room = map.roomAt(start.level, map.cellIndex(start.x, start.y));
    this.doorOf = null;
    if (!room) return null;
    // Where the route line leaves the room
    let exit = null;
    for (let s = 0; s <= Math.min(this.path.length, 30); s += 0.1) {
      const p = this.path.at(s);
      if (p.level !== start.level) return null;
      if (map.roomAt(p.level, map.cellIndex(p.x, p.y)) !== room) { exit = { ...p, s }; break; }
    }
    if (!exit) return null;
    // The room's doorway nearest that point (the plan's door: centre, direction)
    let door = null;
    for (const d of map.getFloor(start.level).doorways || []) {
      if (!d.rooms || !d.rooms.includes(room)) continue;
      const distance = Math.hypot(d.x - exit.x, d.y - exit.y);
      if (distance < 2.5 && (!door || distance < door.distance)) door = { ...d, distance };
    }
    let x = exit.x;
    let y = exit.y;
    let bearing = ((this.path.bearingAt(exit.s, 1) % 360) + 360) % 360;
    if (door) {
      // Door normal, pointing out of the room (same convention as the arrival door)
      const into = door.rooms[0] === room ? 1 : -1;
      const ox = Math.sin(door.angle) * into;
      const oy = -Math.cos(door.angle) * into;
      for (const out of [0.5, 0.35, 0.2, 0]) {
        if (!this.#blocked(door.x + ox * out, door.y + oy * out)) { x = door.x + ox * out; y = door.y + oy * out; break; }
      }
      bearing = ((Math.atan2(ox, oy) * 180) / Math.PI + 360) % 360;
    }
    this.player = { x, y, level: start.level };
    this.s = this.path.project(start.level, x, y);
    const place = map.getPlace(room);
    this.doorOf = place ? place.name : room;
    return { bearing };
  }

  /** Where and which way the user must stand for the calibration (plan, degrees). */
  get anchor() {
    if (!this.active) return null;
    const facing = this.preview ? this.previewBearing : -THREE.MathUtils.radToDeg(this.yaw);
    return { x: this.player.x, y: this.player.y, level: this.player.level, bearing: ((facing % 360) + 360) % 360 };
  }

  /**
   * Metres walked since the start or since the last QR card (relocate()):
   * under 1 m the figure still stands at that start. `walked` keeps the
   * whole walk for the arrival summary.
   * @returns {number}
   */
  get walkedHere() {
    return Math.max(0, (this.walked || 0) - (this.walkedMark || 0));
  }

  /**
   * relocate
   * --------
   * A QR card read on the way (phone link, core/checkpoints.mjs): the
   * walker is put where the card is posted and the route goes on from there
   * to the same destination. The walk is not stopped: the HUD, the phone
   * link and the walk's statistics stay.
   *
   * @param {{x:number, y:number, level:number}} point – Where the card is.
   * @param {string} [notice] – Shown on the walk for 3 s.
   * @returns {boolean} True when the walk goes on from there.
   */
  relocate(point, notice = 'Position recalée sur la carte QR') {
    if (!this.active || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    if (!this.map.buildingMap.levels.includes(point.level)) return false;
    const route = this.router.findRoute({ level: point.level, x: point.x, y: point.y, maxSnap: 4 }, this.destinationId);
    if (!route || !route.found || !route.legs.length) return false;
    this.player = { x: point.x, y: point.y, level: point.level };
    this.walkedMark = this.walked || 0; // the figure's new « start »
    this.#goOn(route, notice);
    return true;
  }

  /**
   * changeDestination
   * -----------------
   * Another destination during the walk (the emergency exit asked from the
   * phone): a new route from where the walker stands, the walk goes on.
   *
   * @param {string} destinationId
   * @param {Object} [options]
   * @param {Object} [options.route] – Route already computed from the walker
   *        (e.g. by Router.findNearest), else computed here.
   * @param {string} [options.notice]
   * @returns {boolean} True when the walk now leads there.
   */
  changeDestination(destinationId, { route = null, notice = 'Nouvelle destination' } = {}) {
    if (!this.active) return false;
    const destination = this.map.buildingMap.getPlace(destinationId);
    if (!destination) return false;
    const found = route || this.router.findRoute({ level: this.player.level, x: this.player.x, y: this.player.y, maxSnap: 4 }, destination.id);
    if (!found || !found.found || !found.legs || !found.legs.length) return false;
    this.destination = destination;
    this.destinationId = destination.id;
    this.#goOn(found, notice);
    return true;
  }

  /** The walk goes on along a new route (relocation, new destination). */
  #goOn(route, notice) {
    this.velocity = { x: 0, y: 0 };
    this.climb = null;
    this.lookAt = null;
    this.watch = null;
    this.wayCache = null;
    this.offRouteSince = null;
    this.arrived = false;
    this.unlinked = null;
    this.#setRoute(this.#toDoor(route));
    this.#showLevel(this.player.level);
    this.#unstick();
    this.#faceRouteAhead();
    this.notice = notice;
    this.noticeUntil = performance.now() + 3000;
    this.onReroute(route);
    this.#emit(true, { restarted: true });
  }

  /**
   * The walker follows the phone: position eased toward the phone's (kept on
   * walkable floor), heading and pitch eased toward the phone's, floor
   * changed when the phone climbs or goes down a floor.
   */
  #followRemote(remote, delta) {
    const map = this.map.buildingMap;
    if (remote.level !== this.player.level && map.levels.includes(remote.level)) {
      this.player = { x: remote.x, y: remote.y, level: remote.level };
      this.s = null;
      this.#showLevel(remote.level);
    }
    let { x, y } = remote;
    const cell = map.cellIndex(x, y);
    if (cell < 0 || !map.walkClass(this.player.level, cell)) {
      // A little drift into a wall: show the walker on the nearest floor cell
      const snapped = map.snap(this.player.level, x, y, 2);
      if (snapped >= 0) [x, y] = map.cellCentre(snapped);
    }
    const k = Math.min(1, delta * FOLLOW_RATE); // the pose is already predicted: only smooth the 15 Hz steps
    const before = [this.player.x, this.player.y];
    this.player.x += (x - this.player.x) * k;
    this.player.y += (y - this.player.y) * k;
    const moved = Math.hypot(this.player.x - before[0], this.player.y - before[1]);
    this.walked = (this.walked || 0) + moved;
    this.bob += (moved / Math.max(delta, 1e-3)) * delta * 5.2;
    const turn = Math.atan2(Math.sin(remote.yaw - this.yaw), Math.cos(remote.yaw - this.yaw));
    this.yaw += turn * Math.min(1, delta * FOLLOW_RATE * 0.75);
    // Pitch damped and limited (±20°): a phone held toward the floor to read
    // its screen must not make the PC view stare at the floor
    const pitch = THREE.MathUtils.clamp(remote.pitch * 0.6, -0.35, 0.35);
    this.pitch += (pitch - this.pitch) * Math.min(1, delta * FOLLOW_RATE * 0.75);
  }

  /** Camera behind and above the figure, looking where it must face (kept out of the walls). */
  #thirdPerson(base) {
    const fx = -Math.sin(this.yaw);
    const fy = Math.cos(this.yaw);
    let back = 0.6;
    while (back < 3.6 && !this.#blocked(this.player.x - fx * (back + 0.3), this.player.y - fy * (back + 0.3))) back += 0.25;
    const height = Math.min(2.55, 1.25 + back * 0.4);
    // Over the right shoulder, so the arrow on the floor in front stays in sight
    const side = this.#blocked(this.player.x + fy * 0.9, this.player.y - fx * 0.9) ? 0 : 0.7;
    this.camera.position.set(this.player.x - fx * back + fy * side, base + height, -(this.player.y - fy * back - fx * side));
    this.camera.lookAt(this.player.x + fx * 1.8, base + 0.6, -(this.player.y + fy * 1.8));
  }

  /** After the calibration: from the third-person view into the walker's eyes. */
  #enterEyes(delta) {
    const transition = this.transition;
    transition.t += delta;
    const k = Math.min(1, transition.t / transition.duration);
    const eased = k * k * (3 - 2 * k);
    const eyes = this.camera.position.clone();
    const look = this.camera.quaternion.clone();
    this.camera.position.lerpVectors(transition.from, eyes, eased);
    this.camera.quaternion.slerpQuaternions(transition.fromQuat, look, eased);
    this.avatar.object.visible = k < 0.8;
    if (k >= 1) this.transition = null;
  }

  /** Face the way on: the route a few metres ahead on the walker's floor. */
  #faceRouteAhead() {
    if (!this.path) return;
    const level = this.player.level;
    const s = this.path.project(level, this.player.x, this.player.y);
    const ahead = this.path.at(Math.min(this.path.length, s + 3));
    if (ahead.level === level && Math.hypot(ahead.x - this.player.x, ahead.y - this.player.y) > 0.3) {
      this.yaw = -Math.atan2(ahead.x - this.player.x, ahead.y - this.player.y);
      this.pitch = 0;
    }
  }

  /**
   * Walk up or down the staircase's flights (one stairwell per floor) to
   * `target`: the camera follows the steps, round the landing, and steps off
   * on the other floor. @returns {boolean} false when a flight is missing.
   */
  #climbStairs(connector, target) {
    const map = this.map.buildingMap;
    const from = this.player.level;
    const dir = Math.sign(target - from);
    const points = [{ x: this.player.x, y: this.player.y, h: from * map.floorHeight + WALK_SURFACE }];
    for (let level = from; level !== target; level += dir) {
      const lower = Math.min(level, level + dir);
      const well = map.stairwells.find((w) => w.connector.id === connector.id && w.level === lower);
      if (!well) return false;
      const flight = climbPath(well, dir > 0);
      // Walk to the first step along the floor (round the stairwell's walls)
      const last = points[points.length - 1];
      const floorH = level * map.floorHeight + WALK_SURFACE;
      for (const [x, y] of this.#gridWay(level, [last.x, last.y], [flight[0].x, flight[0].y])) points.push({ x, y, h: floorH });
      for (const p of flight) points.push({ x: p.x, y: p.y, h: lower * map.floorHeight + WALK_SURFACE + p.h });
    }
    const cumulative = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      cumulative.push(cumulative[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.h - a.h));
    }
    const length = cumulative[cumulative.length - 1];
    this.climb = { path: points, cumulative, length, t: 0, duration: length / CLIMB_SPEED, target };
    this.velocity = { x: 0, y: 0 };
    // Both floors visible while on the stairs
    const levels = [];
    for (let level = Math.min(from, target); level <= Math.max(from, target); level++) levels.push(level);
    this.map.interior.show(levels);
    this.notice = `${connector.name} → ${map.levelName(target)}`;
    this.noticeUntil = performance.now() + 2500;
    this.#emit(true);
    return true;
  }

  /**
   * Walkable way on a floor from `from` to (near) `to`: breadth-first search
   * on the grid, every other cell centre; [] when they are next to each other
   * or no way is found (then the walker goes straight).
   */
  #gridWay(level, from, to) {
    const map = this.map.buildingMap;
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.6) return [];
    const width = map.width;
    const start = map.cellIndex(from[0], from[1]);
    const goal = map.cellIndex(to[0], to[1]);
    if (start < 0 || goal < 0) return [];
    const [gx, gy] = map.cellCentre(goal);
    const parent = new Map([[start, -1]]);
    const queue = [start];
    let found = -1;
    for (let head = 0; head < queue.length && queue.length < 6000; head++) {
      const cell = queue[head];
      const [cx, cy] = map.cellCentre(cell);
      if (Math.hypot(cx - gx, cy - gy) < 0.4) { found = cell; break; }
      const col = cell % width;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const next = cell + dy * width + dx;
        if (col + dx < 0 || col + dx >= width || parent.has(next)) continue;
        if (!map.walkClass(level, next) && next !== goal) continue;
        parent.set(next, cell);
        queue.push(next);
      }
    }
    if (found < 0) return [];
    const way = [];
    for (let cell = found; cell !== -1 && cell !== start; cell = parent.get(cell)) way.unshift(map.cellCentre(cell));
    return way.filter((_, i) => i % 2 === 1 || i === way.length - 1);
  }

  /** Point of the stairs climb at distance d along it. */
  #climbPoint(d) {
    const { path, cumulative } = this.climb;
    let i = 1;
    while (i < cumulative.length - 1 && cumulative[i] < d) i++;
    const span = cumulative[i] - cumulative[i - 1] || 1;
    const t = Math.max(0, Math.min(1, (d - cumulative[i - 1]) / span));
    const a = path[i - 1];
    const b = path[i];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, h: a.h + (b.h - a.h) * t };
  }

  /** End of the stairs climb: on the new floor, one step off the flight. */
  #endClimb(climb) {
    const end = climb.path[climb.path.length - 1];
    this.player = { x: end.x, y: end.y, level: climb.target };
    this.s = null;
    this.shownLevel = undefined; // re-apply furniture, doors and ribbon of the new floor
    this.#showLevel(climb.target);
    if (this.#blocked(this.player.x, this.player.y)) {
      const next = this.route.legs.find((leg) => leg.level === climb.target);
      const start = next && next.points[0];
      // (some plans leave the stair hall of the upper floor solid)
      if (start && !this.#blocked(start[0], start[1])) {
        this.player.x = start[0];
        this.player.y = start[1];
      } else {
        this.#unstick();
      }
    }
    this.#emit(true);
  }

  // ------------------------------------------------- animation loop (hooks)

  update({ delta }) {
    if (!this.active) return;
    const map = this.map.buildingMap;

    this.clock = (this.clock || 0) + delta; // walk time (s), for timers
    // Look
    const look = this.controls.consumeLook();
    this.yaw -= look.x;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y, -1.2, 1.1);
    // Arrival: the view turns smoothly toward the room (until the user looks)
    if (this.lookAt) {
      this.lookAt.left -= delta;
      if (look.x || look.y || this.lookAt.left <= 0) {
        this.lookAt = null;
      } else {
        const diff = Math.atan2(Math.sin(this.lookAt.yaw - this.yaw), Math.cos(this.lookAt.yaw - this.yaw));
        this.yaw += diff * Math.min(1, delta * 3);
        this.pitch += (-0.08 - this.pitch) * Math.min(1, delta * 3);
      }
    }
    // Stairs / lift: a short climb to the new floor, no walking meanwhile
    if (this.climb) this.climb.t += delta;
    let climbing = Boolean(this.climb && this.climb.t < this.climb.duration);
    if (this.climb && !climbing) {
      const done = this.climb;
      this.climb = null;
      if (done.path) this.#endClimb(done);
    }
    if (climbing && this.climb.path) {
      // On the stairs: follow the flights, looking where the steps go
      const p = this.#climbPoint(this.climb.t * CLIMB_SPEED);
      const q = this.#climbPoint(this.climb.t * CLIMB_SPEED + 0.8);
      this.player.x = p.x;
      this.player.y = p.y;
      if (Math.hypot(q.x - p.x, q.y - p.y) > 0.05) {
        const want = -Math.atan2(q.x - p.x, q.y - p.y);
        const diff = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
        this.yaw += diff * Math.min(1, delta * 4);
      }
      const slope = Math.atan2(q.h - p.h, Math.hypot(q.x - p.x, q.y - p.y) || 1);
      this.pitch += (slope * 0.6 - this.pitch) * Math.min(1, delta * 3);
    }

    // Following a phone: its real position and heading drive the walker
    const remote = this.remote && !this.preview ? this.remote.current() : null;
    if (remote) this.#followRemote(remote, delta);

    // Move (relative to where the walker looks), eased, with collisions
    const { forward, strafe, run } = climbing || this.remote ? { forward: 0, strafe: 0, run: false } : this.controls.move;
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
    const before = [this.player.x, this.player.y];
    this.#moveBy(this.velocity.x * delta, this.velocity.y * delta);
    this.walked = (this.walked || 0) + Math.hypot(this.player.x - before[0], this.player.y - before[1]);
    // Progress watch: walking but not moving for 0.6 s → escape mode for 1 s
    if (forward || strafe) {
      const watch = (this.watch ||= { x: this.player.x, y: this.player.y, t: this.clock });
      if (Math.hypot(this.player.x - watch.x, this.player.y - watch.y) > 0.25) {
        this.watch = { x: this.player.x, y: this.player.y, t: this.clock };
      } else if (this.clock - watch.t > 0.6) {
        this.escapeUntil = this.clock + 1;
        this.watch = { x: this.player.x, y: this.player.y, t: this.clock };
      }
    } else {
      this.watch = null;
    }
    const moving = Math.hypot(this.velocity.x, this.velocity.y);
    this.bob += moving * delta * 5.2;

    this.#followRoute();
    this.#findConnector();
    // Doors near the walker open, the others close behind
    this.map.interior.doorsOf(this.player.level)?.update(delta, this.player);

    // Camera at the eyes
    let base = this.player.level * map.floorHeight + WALK_SURFACE;
    if (climbing && this.climb.path) {
      base = this.#climbPoint(this.climb.t * CLIMB_SPEED).h;
    } else if (climbing) {
      const t = this.climb.t / this.climb.duration;
      const eased = t * t * (3 - 2 * t);
      base = this.climb.from + (base - this.climb.from) * eased;
    }
    const bob = Math.sin(this.bob) * 0.025 * Math.min(1, moving / WALK_SPEED);
    this.camera.position.set(this.player.x, base + EYE_HEIGHT + bob, -this.player.y);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    // Phone link: third person on the figure, then the glide into its eyes
    this.avatar.place(this.player.x, this.player.y, base, this.yaw);
    this.guideArrow.update({
      visible: Boolean(this.remote && this.remote.following) && !this.preview && !this.transition && !this.arrived,
      player: this.player,
      eyeHeight: base + EYE_HEIGHT,
      yaw: this.yaw,
      path: this.path,
      s: this.s ?? 0
    });
    if (this.preview) this.#thirdPerson(base);
    else if (this.transition) this.#enterEyes(delta);
    this.lamp.position.set(this.player.x - Math.sin(this.yaw) * 1.2, base + 2.2, -this.player.y - Math.cos(this.yaw) * 1.2);
    const canvas = this.map.renderer.domElement;
    const aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
    // Portrait screens: a wider vertical angle so the corridor fits across.
    // Following a phone: the phone camera's own vertical angle, so a metre
    // walked looks the same size on the PC as through the phone.
    const fov = this.remote && this.remote.fov && !this.preview
      ? THREE.MathUtils.clamp(this.remote.fov, 40, 85)
      : (aspect < 1 ? 84 : 72);
    if (Math.abs(this.camera.aspect - aspect) > 1e-3 || Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.aspect = aspect;
      // Eased only when entering the phone's view; ordinary walks take it at once
      this.camera.fov = this.remote ? this.camera.fov + (fov - this.camera.fov) * Math.min(1, delta * 3) : fov;
      if (Math.abs(this.camera.fov - fov) < 0.1) this.camera.fov = fov;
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
    const doors = this.map.access ? this.map.access.blockedCells(floorIndex, { emergency: Boolean(this.map.emergency) }) : null;
    if (doors && doors[cell]) return true;
    return Boolean(this.footprints && this.footprints[cell]);
  }

  /**
   * True when the walker's body overlaps something solid. The body is
   * RADIUS wide, a little narrower on the route line (doorways). `squeeze`:
   * only the centre, on the route line — the last resort where the grid
   * route turns tightly round a wall end, so the route is always passable.
   */
  #blocked(x, y, squeeze = false) {
    const map = this.map.buildingMap;
    const core = this.routeCore && this.routeCore.get(this.player.level);
    const onRoute = core && core.has(map.cellIndex(x, y));
    if (squeeze) return !onRoute || this.#solid(x, y) || this.#nearWall(x, y, SQUEEZE_CLEARANCE);
    const r = onRoute ? ROUTE_RADIUS : RADIUS;
    // The plan's wall lines themselves (wall ends and thin partitions the grid misses)
    if (this.#nearWall(x, y, onRoute ? 0.09 : 0.16)) return true;
    const d = r * Math.SQRT1_2;
    for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [d, -d], [-d, d], [-d, -d]]) {
      if (this.#solid(x + dx, y + dy)) return true;
    }
    return false;
  }

  /**
   * Wall lines of a floor (walls and columns of the plan) in a 2 m spatial
   * hash. Partitions drawn across a doorway are left out (they are doors).
   */
  #wallSegments(level) {
    this.segments ||= new Map();
    if (this.segments.has(level)) return this.segments.get(level);
    const map = this.map.buildingMap;
    const floor = map.getFloor(level);
    // Openings: interior doorways and the outside entrances of this floor
    const openings = [
      ...((floor && floor.doorways) || []),
      ...map.doors.filter((door) => door.level === level).flatMap((door) => door.openings || [])
    ];
    const hash = new Map();
    const key = (ix, iy) => ix * 65536 + iy;
    const segments = [];
    for (const part of [...((floor && floor.walls) || []), ...((floor && floor.columns) || [])]) {
      for (let i = 0; i + 3 < part.length; i += 2) {
        const segment = [part[i], part[i + 1], part[i + 2], part[i + 3]];
        if (Math.hypot(segment[2] - segment[0], segment[3] - segment[1]) < 1e-3) continue;
        if (openings.some((d) => distanceToSegment(d.x, d.y, segment) < d.width / 2 - 0.1)) continue;
        segments.push(...this.#solidParts(level, segment));
      }
    }
    // Loose wall ends (door posts, wall tips) are trimmed by 15 cm: the grid
    // routes may pass right round them; the faces still block
    const ends = new Map();
    const endKey = (x, y) => `${Math.round(x * 50)},${Math.round(y * 50)}`;
    for (const [x0, y0, x1, y1] of segments) {
      for (const k of [endKey(x0, y0), endKey(x1, y1)]) ends.set(k, (ends.get(k) || 0) + 1);
    }
    for (const segment of segments) {
      const [x0, y0, x1, y1] = segment;
      const length = Math.hypot(x1 - x0, y1 - y0);
      const cut = Math.min(0.15, length / 2 - 0.01);
      const ux = (x1 - x0) / length;
      const uy = (y1 - y0) / length;
      if (ends.get(endKey(x0, y0)) === 1) { segment[0] += ux * cut; segment[1] += uy * cut; }
      if (ends.get(endKey(x1, y1)) === 1) { segment[2] -= ux * cut; segment[3] -= uy * cut; }
    }
    for (const segment of segments) {
      {
        const [x0, y0, x1, y1] = segment;
        for (let ix = Math.floor(Math.min(x0, x1) / 2) - 1; ix <= Math.floor(Math.max(x0, x1) / 2) + 1; ix++) {
          for (let iy = Math.floor(Math.min(y0, y1) / 2) - 1; iy <= Math.floor(Math.max(y0, y1) / 2) + 1; iy++) {
            const k = key(ix, iy);
            if (!hash.has(k)) hash.set(k, []);
            hash.get(k).push(segment);
          }
        }
      }
    }
    const lookup = (x, y) => hash.get(key(Math.floor(x / 2), Math.floor(y / 2))) || [];
    this.segments.set(level, lookup);
    return lookup;
  }

  /**
   * The parts of a wall line that lie along the grid's walls: a line drawn
   * across an opening the plan import carved (door symbol) is a door there,
   * not a wall — collisions then agree with the routes.
   */
  #solidParts(level, [x0, y0, x1, y1]) {
    const map = this.map.buildingMap;
    const cells = map.cells[map.levels.indexOf(level)];
    const solidNear = (x, y) => {
      const cell = map.cellIndex(x, y);
      return cell < 0 || !cells[cell];
    };
    const length = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(length / 0.05));
    const parts = [];
    let start = null;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const solid = solidNear(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      if (solid && start === null) start = t;
      if ((!solid || k === steps) && start !== null) {
        const end = solid ? t : (k - 1) / steps;
        if (end > start) parts.push([x0 + (x1 - x0) * start, y0 + (y1 - y0) * start, x0 + (x1 - x0) * end, y0 + (y1 - y0) * end]);
        start = null;
      }
    }
    return parts;
  }

  /** True when a wall line of the plan is closer than r to (x, y). */
  #nearWall(x, y, r) {
    for (const segment of this.#wallSegments(this.player.level)(x, y)) {
      if (distanceToSegment(x, y, segment) < r) return true;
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
    const s = this.path.project(this.player.level, x, y, this.s ?? null);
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

  /**
   * Breadth-first search on the grid from the walker's cell to the route
   * (cells with room for the body, no furniture), at most ~4 m away; returns
   * one step toward the third cell of that way. Cached for a short while.
   */
  #wayAround(x, y, step) {
    const map = this.map.buildingMap;
    const level = this.player.level;
    const core = this.routeCore && this.routeCore.get(level);
    if (!core) return null;
    const start = map.cellIndex(x, y);
    if (start < 0) return null;
    let way = this.wayCache && this.wayCache.start === start && this.clock - this.wayCache.at < 0.5 ? this.wayCache.way : null;
    if (!way) {
      const width = map.width;
      const parent = new Map([[start, -1]]);
      const queue = [start];
      let goal = -1;
      for (let head = 0; head < queue.length && queue.length < 2500; head++) {
        const cell = queue[head];
        if (cell !== start && core.has(cell)) { goal = cell; break; }
        const cx = cell % width;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const next = cell + dy * width + dx;
          if (cx + dx < 0 || cx + dx >= width || parent.has(next)) continue;
          if (map.walkClass(level, next) < 2 && !core.has(next)) continue;
          if (this.footprints && this.footprints[next]) continue;
          parent.set(next, cell);
          queue.push(next);
        }
      }
      if (goal < 0) return null;
      way = [];
      for (let cell = goal; cell !== -1; cell = parent.get(cell)) way.unshift(cell);
      this.wayCache = { start, at: this.clock, way };
    }
    const target = map.cellCentre(way[Math.min(3, way.length - 1)]);
    const dx = target[0] - x;
    const dy = target[1] - y;
    const length = Math.hypot(dx, dy);
    return length > 1e-3 ? [x + (dx / length) * step, y + (dy / length) * step] : null;
  }

  /** Collision probe (tests and ?debug): would the walker's body fit at (x, y)? */
  fits(x, y, squeeze = false) {
    return !this.#blocked(x, y, squeeze);
  }

  /** Distance from (x, y) to the route on the walker's floor (Infinity on another floor). */
  #offRoute(x, y) {
    if (!this.path) return Infinity;
    const near = this.path.at(this.path.project(this.player.level, x, y, this.s ?? null));
    return near.level === this.player.level ? Math.hypot(near.x - x, near.y - y) : Infinity;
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
      const step = Math.hypot(sx, sy);
      // Blocked. Candidates, in order:
      //  - slide along the wall (keep the part of the step along it);
      //  - route pull: a step toward the route line, a little ahead or straight
      //    across (the route line is always wide enough for the walker);
      //  - wedged on the route itself: squeeze along it;
      //  - the step turned a little more each time (corners).
      // Near the route (2 m), the route pull comes first, so a wall or a door
      // frame near the route funnels the walker back onto it; far from it,
      // plain wall sliding.
      const slideAlong = () => {
        const normal = this.#wallNormal(px, py);
        if (!normal) return null;
        const into = sx * normal[0] + sy * normal[1];
        if (into >= 0) return null;
        const tx = sx - into * normal[0];
        const ty = sy - into * normal[1];
        // only a real glance off the wall (not walking straight into it)
        return Math.hypot(tx, ty) > 0.35 * step ? [px + tx, py + ty] : null;
      };
      // Forward pulls only for a step that already heads that way (walking
      // back into a wall must not carry the walker on along the route)
      const heading = (point) => (point && (point[0] - px) * sx + (point[1] - py) * sy > 0 ? point : null);
      const pullAhead = () => heading(this.#towardRoute(px, py, step, 0.6));
      const pullAcross = () => this.#towardRoute(px, py, step, 0);
      const turned = () => this.#slide(px, py, sx, sy);
      const off = this.#offRoute(px, py);
      // squeeze: on the route line itself, along it, centre only (thin wall ends)
      const squeeze = Object.assign(() => {
        if (off > 0.35) return null;
        const p = this.path.at(Math.min(this.path.length, this.path.project(this.player.level, px, py, this.s ?? null) + step));
        return p.level === this.player.level ? heading([p.x, p.y]) : null;
      }, { squeeze: true });
      const order = off > 0.15 && off < 2 ? [pullAhead, pullAcross, squeeze, slideAlong, turned]
        : off < 2 ? [pullAhead, squeeze, slideAlong, pullAcross, turned]
          : [slideAlong, turned];
      let moved = null;
      // Pushing forward without getting anywhere: go round the obstacle first
      if (this.clock < (this.escapeUntil || 0) && off < 4) {
        const around = this.#wayAround(px, py, step);
        if (around && !this.#blocked(around[0], around[1])) { moved = around; this.lastMove = 'around'; }
      }
      for (const candidate of moved ? [] : order) {
        const point = candidate();
        if (point && !this.#blocked(point[0], point[1], Boolean(candidate.squeeze))) { moved = point; this.lastMove = candidate.name || 'squeeze'; break; }
      }
      // Still wedged near the route (a nook beside it): a short way round the obstacle
      if (!moved && off < 4) {
        const around = this.#wayAround(px, py, step);
        if (around && !this.#blocked(around[0], around[1])) { moved = around; this.lastMove = 'around'; }
      }
      if (moved) { [px, py] = moved; continue; }
      break;
    }
    this.player.x = px;
    this.player.y = py;
  }

  // -------------------------------------------------------------- route

  #setRoute(route, path = new RoutePath(route, this.map.buildingMap.floorHeight)) {
    this.route = route;
    this.path = path;
    this.s = null; // progress on the new path (projection hint)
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
    const s = path.project(player.level, player.x, player.y, this.s ?? null);
    const pose = path.at(s);
    this.s = s;
    const sameFloor = pose.level === player.level;
    this.distanceToRoute = sameFloor ? Math.hypot(pose.x - player.x, pose.y - player.y) : Infinity;

    // Arrival
    const goal = this.destination;
    const inGoalRoom = goal && goal.level === player.level && this.map.buildingMap.roomAt(player.level, this.map.buildingMap.cellIndex(player.x, player.y)) === goal.id;
    const door = this.goalDoor;
    let reached = false;
    if (door && door.level === player.level && door.nx !== undefined) {
      // Through the door: 30 cm past its plane, within its width (or anywhere in the room)
      const rx = player.x - door.x;
      const ry = player.y - door.y;
      const depth = (rx * door.nx + ry * door.ny) * door.into;
      const along = Math.abs(rx * door.ny - ry * door.nx);
      reached = depth > 0.3 && (along < door.half + 0.3 || inGoalRoom);
    } else if (door) {
      reached = inGoalRoom; // opening without a door symbol: once inside the room
    } else {
      reached = inGoalRoom || Boolean(goal && goal.level === player.level && Math.hypot(goal.x - player.x, goal.y - player.y) < ARRIVAL);
    }
    // End of a route that cannot reach the room (no doorway to it on the plan)
    const unlinked = this.route.steps && this.route.steps.find((step) => step.kind === 'warning' && /aucune porte vers ce local/.test(step.text));
    const atEnd = sameFloor && s > path.length - 0.6 && this.distanceToRoute < 1;
    if (goal && !this.arrived && (reached || (atEnd && (unlinked || !door)))) {
      this.unlinked = unlinked && !reached ? unlinked.text : null;
      this.arrived = true;
      if (!this.unlinked) this.#faceRoom(goal);
      if (this.ribbon && this.ribbon.beacon) this.ribbon.beacon.visible = false; // the walker stands in it
      this.notice = this.unlinked ? 'Fin de l’itinéraire : accès non relié sur le plan' : `Vous êtes arrivé : ${goal.name}`;
      this.noticeUntil = performance.now() + 6000;
      this.#emit(true);
    }

    // Off the route for a while: a new route from here
    const atRouteConnector = this.climb || (this.nearConnector && this.nearConnector.suggested !== null);
    if (!this.arrived && !atRouteConnector && this.distanceToRoute > OFF_ROUTE) {
      this.offRouteSince = this.offRouteSince ?? this.clock;
      if (this.clock - this.offRouteSince > 1.2) this.#reroute();
    } else {
      this.offRouteSince = null;
    }
  }

  /**
   * The walk ends at the destination's door, not in the middle of the room:
   * the last leg is cut where it enters the room, through the doorway of the
   * plan (one step inside). Also sets `goalDoor`.
   */
  #toDoor(route) {
    this.goalDoor = null;
    const goal = this.destination;
    const map = this.map.buildingMap;
    if (!goal || !route || !route.found || !route.legs.length) return route;
    const last = route.legs[route.legs.length - 1];
    if (last.level !== goal.level || last.points.length < 2) return route;
    // First point of the last leg inside the room
    let entry = null;
    let segment = -1;
    for (let i = 0; i + 1 < last.points.length && !entry; i++) {
      const [x0, y0] = last.points[i];
      const [x1, y1] = last.points[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1));
      for (let k = 0; k <= steps; k++) {
        const x = x0 + ((x1 - x0) * k) / steps;
        const y = y0 + ((y1 - y0) * k) / steps;
        if (map.roomAt(goal.level, map.cellIndex(x, y)) === goal.id) { entry = [x, y]; segment = i; break; }
      }
    }
    if (!entry || segment < 0) return route;
    // The plan's doorway of that room nearest to where the route goes in
    const doorways = (map.getFloor(goal.level).doorways || []).filter((d) => d.rooms && d.rooms.includes(goal.id));
    let door = null;
    for (const d of doorways) {
      const distance = Math.hypot(d.x - entry[0], d.y - entry[1]);
      if (distance < 2.5 && (!door || distance < door.distance)) door = { ...d, distance };
    }
    const points = last.points.slice(0, segment + 1);
    let end;
    if (door) {
      const nx = -Math.sin(door.angle);
      const ny = Math.cos(door.angle);
      const into = door.rooms[0] === goal.id ? 1 : -1;
      points.push([door.x - nx * into * 0.6, door.y - ny * into * 0.6], [door.x, door.y]);
      end = [door.x + nx * into * 0.7, door.y + ny * into * 0.7];
      this.goalDoor = { x: door.x, y: door.y, level: goal.level, nx, ny, into, half: door.width / 2 };
    } else {
      end = entry;
      this.goalDoor = { x: entry[0], y: entry[1], level: goal.level };
    }
    points.push(end);
    const length = (pts) => pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    const saved = length(last.points) - length(points);
    return {
      ...route,
      distance: Math.max(0, (route.distance || 0) - saved),
      legs: [...route.legs.slice(0, -1), { ...last, points }]
    };
  }

  /** Nearest walkable spot of a connector on a floor (cached). */
  #anchor(connector, level) {
    const key = `${connector.id}:${level}`;
    this.anchors ||= new Map();
    if (!this.anchors.has(key)) {
      const map = this.map.buildingMap;
      const cell = map.snap(level, connector.x, connector.y, 24);
      this.anchors.set(key, cell >= 0 ? map.cellCentre(cell) : null);
    }
    return this.anchors.get(key);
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
    this.lookAt = { yaw: -Math.atan2(tx - this.player.x, ty - this.player.y), left: 2.5 };
  }

  #reroute() {
    this.offRouteSince = null;
    const route = this.router.findRoute({ level: this.player.level, x: this.player.x, y: this.player.y, maxSnap: 4 }, this.destinationId);
    if (!route || !route.found || !route.legs.length) return;
    this.#setRoute(this.#toDoor(route));
    this.notice = 'Nouvel itinéraire depuis votre position';
    this.noticeUntil = performance.now() + 2500;
    this.onReroute(route);
  }

  /** Stairs / lift within reach: offer the floors; suggest the route's next floor. */
  #findConnector() {
    const map = this.map.buildingMap;
    const { player } = this;
    let near = null;
    for (const connector of this.climb || this.remote ? [] : map.connectors) { // no prompt on the stairs or when a phone walks them for real
      if (!connector.levels.includes(player.level) || connector.levels.length < 2) continue;
      if (this.map.access && !this.map.access.isConnectorAvailable(connector.id)) continue;
      // Some connector points lie inside the stair block or the lift shaft:
      // measure also to its nearest walkable spot and to where the route's
      // leg ends at it
      const spots = [[connector.x, connector.y], this.#anchor(connector, player.level)];
      const leg = this.route.legs.find((l) => l.level === player.level && l.exit && l.exit.id === connector.id);
      if (leg) spots.push(leg.points[leg.points.length - 1]);
      const distance = Math.min(...spots.filter(Boolean).map(([x, y]) => Math.hypot(x - player.x, y - player.y)));
      if (distance < CONNECTOR_REACH && (!near || distance < near.distance)) near = { connector, distance };
    }
    if (near) {
      const legIndex = this.route.legs.findIndex((leg) => leg.level === player.level && leg.exit && leg.exit.id === near.connector.id);
      const routeNext = legIndex >= 0 ? this.route.legs[legIndex + 1]?.level : null;
      // Stairs and lifts serve every floor they reach (several flights at once)
      near.levels = near.connector.levels.filter((l) => l !== player.level);
      // Highlighted floor: only when the route leaves this floor by this connector
      near.suggested = routeNext ?? null;
    }
    const changed = (near && near.connector.id) !== (this.nearConnector && this.nearConnector.connector.id);
    this.nearConnector = near;
    if (changed) this.#emit(true);
  }

  #showLevel(level, initial = false) {
    if (this.shownLevel === level && !initial) return;
    if (this.shownLevel !== undefined) this.map.interior.doorsOf(this.shownLevel)?.closeAll();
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
      offRoute: !this.climb && this.distanceToRoute > OFF_ROUTE * 0.6,
      arrived: this.arrived,
      preview: Boolean(this.preview),
      connector: this.nearConnector ? { ...this.nearConnector.connector, levels: this.nearConnector.levels, suggested: this.nearConnector.suggested } : null,
      notice: this.notice && now < (this.noticeUntil || 0) ? this.notice : null,
      locked: this.controls.locked,
      route: this.route,
      stats: this.map.loop.stats
    });
  }
}

/** Distance from (x, y) to the segment [x0, y0, x1, y1]. */
function distanceToSegment(x, y, [x0, y0, x1, y1]) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const span = dx * dx + dy * dy;
  const t = span ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / span)) : 0;
  return Math.hypot(x0 + dx * t - x, y0 + dy * t - y);
}
