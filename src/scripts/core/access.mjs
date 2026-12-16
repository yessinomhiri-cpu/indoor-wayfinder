/**
 * ==========================================================================
 * Module       : core/access.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (emergency: the doors on the opening hours open from inside at any time, only a door set closed stays shut; Observer base class: a failing listener no longer stops the route update)
 * Description  : Live state of the building that changes the routes:
 *                - entrances (outside doors): auto (opening hours of the
 *                  building profile), open or closed;
 *                - stairs and lifts: in service or out of service;
 *                - places: open or closed (exams, works…).
 *                The router asks for the cells blocked by closed doors and
 *                for the connectors it may use. Observer pattern: the UI and
 *                the 3D views subscribe to changes. Building-agnostic: the
 *                defaults come from the profile ("access").
 * ==========================================================================
 */

import { Observable } from './observable.mjs';

export const DOOR_MODE = Object.freeze({ AUTO: 'auto', OPEN: 'open', CLOSED: 'closed' });

/** @returns {number} Minutes since midnight of "HH:MM". */
const minutes = (text) => {
  const [h, m] = String(text || '0:0').split(':').map(Number);
  return h * 60 + (m || 0);
};

/**
 * AccessControl
 * -------------
 * Observer subject: subscribe((access) => …) after every change.
 */
export class AccessControl extends Observable {
  /**
   * @param {import('./building.mjs').BuildingMap} buildingMap
   * @param {Object} [options]
   * @param {Function} [options.now] – Clock (tests and the "simulated time").
   */
  constructor(buildingMap, { now = () => new Date() } = {}) {
    super('access');
    this.buildingMap = buildingMap;
    this.rules = (buildingMap.profile && buildingMap.profile.access) || {};
    this.now = now;
    this.version = 0;
    /** @type {Map<string, string>} door id → DOOR_MODE */
    this.doorModes = new Map();
    /** @type {Set<string>} connector ids out of service */
    this.outOfService = new Set();
    /** @type {Set<string>} closed place ids */
    this.closedPlaces = new Set();
    this.simulatedTime = null; // "HH:MM" or null = real clock
    this.reset({ silent: true });
  }

  /** @type {Map<string, {key:string, floors:Array<Uint8Array|null>}>} 'normal' / 'emergency' → blocked cells */
  #blockedCache = new Map();

  // ---------------------------------------------------------------- queries

  /** @returns {Object} Opening hours of the building ({ days, open, close }) or null. */
  get openingHours() {
    return this.rules.openingHours || null;
  }

  /** @returns {Date} Current time, or today at the simulated time. */
  currentTime() {
    const now = this.now();
    if (!this.simulatedTime) return now;
    const date = new Date(now);
    const total = minutes(this.simulatedTime);
    date.setHours(Math.floor(total / 60), total % 60, 0, 0);
    return date;
  }

  /** @returns {boolean} True when the building is open (no hours = always open). */
  isBuildingOpen(date = this.currentTime()) {
    const hours = this.openingHours;
    if (!hours) return true;
    if (hours.days && !hours.days.includes(date.getDay())) return false;
    const now = date.getHours() * 60 + date.getMinutes();
    return now >= minutes(hours.open) && now < minutes(hours.close);
  }

  /** @returns {string} Mode of a door (auto / open / closed). */
  doorMode(id) {
    return this.doorModes.get(id) || DOOR_MODE.AUTO;
  }

  /**
   * isDoorOpen
   * ----------
   * @param {string} id – Door id.
   * @param {Object} [options]
   * @param {boolean} [options.emergency=false] – Evacuation: a door on the
   *        opening hours (auto) opens from inside at any time (panic bar);
   *        only a door set closed (works, blocked) stays shut.
   * @returns {boolean} True when the door may be crossed now.
   */
  isDoorOpen(id, { emergency = false } = {}) {
    const mode = this.doorMode(id);
    if (mode === DOOR_MODE.OPEN) return true;
    if (mode === DOOR_MODE.CLOSED) return false;
    return emergency || this.isBuildingOpen();
  }

  /** @returns {boolean} True when the stairs / lift may be used. */
  isConnectorAvailable(id) {
    return !this.outOfService.has(id);
  }

  /** @returns {boolean} True when the place is closed. */
  isPlaceClosed(id) {
    return Boolean(id) && this.closedPlaces.has(id);
  }

  /** Key that changes whenever the routes may change (state or opening hours). */
  get stateKey() {
    return `${this.version}:${this.isBuildingOpen() ? 1 : 0}`;
  }

  /**
   * blockedCells
   * ------------
   * @param {number} floorIndex – Index in buildingMap.levels.
   * @param {Object} [options]
   * @param {boolean} [options.emergency=false] – See isDoorOpen().
   * @returns {Uint8Array|null} 1 for the cells of closed doors on that floor.
   */
  blockedCells(floorIndex, { emergency = false } = {}) {
    const mode = emergency ? 'emergency' : 'normal';
    const key = this.stateKey;
    let cached = this.#blockedCache.get(mode);
    if (!cached || cached.key !== key) {
      const map = this.buildingMap;
      const floors = map.levels.map(() => null);
      for (const door of map.doors) {
        if (this.isDoorOpen(door.id, { emergency })) continue;
        const f = map.levels.indexOf(door.level);
        if (f < 0) continue;
        if (!floors[f]) floors[f] = new Uint8Array(map.cellsPerFloor);
        for (const cell of door.cells || []) floors[f][cell] = 1;
      }
      cached = { key, floors };
      this.#blockedCache.set(mode, cached);
    }
    return cached.floors[floorIndex] || null;
  }

  /**
   * @param {Object} [options]
   * @param {boolean} [options.emergency=false] – See isDoorOpen().
   * @returns {{closedDoors: Object[], outOfService: Object[], closedPlaces: string[], open: boolean}}
   */
  summary({ emergency = false } = {}) {
    const map = this.buildingMap;
    return {
      open: this.isBuildingOpen(),
      closedDoors: map.doors.filter((door) => !this.isDoorOpen(door.id, { emergency })),
      outOfService: map.connectors.filter((c) => !this.isConnectorAvailable(c.id)),
      closedPlaces: [...this.closedPlaces]
    };
  }

  // ---------------------------------------------------------------- changes

  setDoorMode(id, mode) {
    this.doorModes.set(id, mode);
    this.#changed();
  }

  /** Same mode for several doors (e.g. every entrance of a wing). */
  setDoorsMode(ids, mode) {
    for (const id of ids) this.doorModes.set(id, mode);
    this.#changed();
  }

  setConnectorAvailable(id, available) {
    if (available) this.outOfService.delete(id); else this.outOfService.add(id);
    this.#changed();
  }

  setPlaceClosed(id, closed) {
    if (closed) this.closedPlaces.add(id); else this.closedPlaces.delete(id);
    this.#changed();
  }

  /** @param {string|null} time – "HH:MM" to simulate a time of day, null = real clock. */
  setSimulatedTime(time) {
    this.simulatedTime = time || null;
    this.#changed();
  }

  /** Back to the defaults of the building profile. */
  reset({ silent = false } = {}) {
    const doors = this.rules.doors || {};
    this.doorModes.clear();
    for (const door of this.buildingMap.doors) this.doorModes.set(door.id, doors[door.id] || doors.default || DOOR_MODE.AUTO);
    this.outOfService.clear();
    for (const [id, status] of Object.entries(this.rules.connectors || {})) {
      if (status === 'out-of-service') this.outOfService.add(id);
    }
    this.closedPlaces = new Set(this.rules.closedPlaces || []);
    this.simulatedTime = null;
    if (!silent) this.#changed();
  }

  /**
   * watchClock
   * ----------
   * Re-checks the opening hours every minute and notifies the listeners when
   * the building opens or closes (doors in "auto" mode change state).
   */
  watchClock(intervalMs = 60000) {
    clearInterval(this.clockTimer);
    let open = this.isBuildingOpen();
    this.clockTimer = setInterval(() => {
      const now = this.isBuildingOpen();
      if (now === open) return;
      open = now;
      this.#changed();
    }, intervalMs);
  }

  // ------------------------------------------------------------ persistence

  toJSON() {
    return {
      doors: Object.fromEntries(this.doorModes),
      outOfService: [...this.outOfService],
      closedPlaces: [...this.closedPlaces],
      simulatedTime: this.simulatedTime
    };
  }

  /** Restores a saved state (unknown ids are ignored). */
  restore(saved) {
    if (!saved) return;
    const known = new Set(this.buildingMap.doors.map((door) => door.id));
    for (const [id, mode] of Object.entries(saved.doors || {})) {
      if (known.has(id) && Object.values(DOOR_MODE).includes(mode)) this.doorModes.set(id, mode);
    }
    const connectors = new Set(this.buildingMap.connectors.map((c) => c.id));
    this.outOfService = new Set((saved.outOfService || []).filter((id) => connectors.has(id)));
    this.closedPlaces = new Set((saved.closedPlaces || []).filter((id) => this.buildingMap.getPlace(id)));
    this.simulatedTime = saved.simulatedTime || null;
    this.#changed();
  }

  #changed() {
    this.version++;
    this.notify(this);
  }
}
