/**
 * ==========================================================================
 * Module       : app/navigation-service.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-15
 * Version      : 5.0.0 (the route told by its QR cards; evacuation strategy: stairs only)
 * Description  : NavigationService, the Facade of the specification. One
 *                object stands between the screens and the navigation core:
 *                - the building (BuildingMap: places, floors),
 *                - the router (Dijkstra / optional A*) and its Strategy
 *                  (shortest path / no stairs / evacuation: no lift),
 *                - the live building state (AccessControl).
 *                It owns where the user is, where they go, the route and
 *                the distances of the destination list, and tells its
 *                observers (Observer pattern) after every change. Snapshots
 *                of that state are what the Command pattern
 *                (core/commands.mjs) restores on « Annuler » / « Rétablir ».
 *                No DOM: the whole service is tested in Node with the real
 *                SUP'COM building (tests/navigation-service.test.mjs).
 * ==========================================================================
 */

import { Observable } from '../core/observable.mjs';
import { ShortestPathStrategy, AvoidStairsStrategy, EvacuationStrategy } from '../core/strategies.mjs';
import {
  checkpointPlaces, nextCheckpoint, checkpointFacts, routeOutline, outlineText, CHECKPOINT_MIN_AHEAD
} from '../core/checkpoints.mjs';
import { RoutePath } from '../guidance/route-path.mjs';

/** Walking speed used for the times shown (m/s). */
export const WALKING_SPEED = 1.2;

/** Extra time of a floor change (s): climbing the stairs, waiting for the lift. */
export const CONNECTOR_SECONDS = Object.freeze({ stairs: 20, lift: 45 });

/**
 * Route strategies: the two the user chooses on the route card, and the
 * evacuation (stairs only), set by « Sortie de secours » on the linked phone.
 */
export const STRATEGY = Object.freeze({ SHORTEST: 'shortest', AVOID_STAIRS: 'avoid-stairs', EVACUATION: 'evacuation' });

const STRATEGY_FACTORIES = Object.freeze({
  [STRATEGY.SHORTEST]: () => new ShortestPathStrategy(),
  [STRATEGY.AVOID_STAIRS]: () => new AvoidStairsStrategy(),
  [STRATEGY.EVACUATION]: () => new EvacuationStrategy()
});

/**
 * strategyLabel
 * -------------
 * @param {string} strategyId – STRATEGY value.
 * @returns {string} Name shown to the user (« Sans escaliers (ascenseurs) »).
 */
export function strategyLabel(strategyId) {
  const create = STRATEGY_FACTORIES[strategyId];
  if (!create) throw new RangeError(`unknown strategy: ${strategyId}`);
  return create().label;
}

/** Type of the change sent to the observers. */
export const NAV_CHANGE = Object.freeze({
  POSITION: 'position',       // the start / current position changed
  DESTINATION: 'destination', // a destination was chosen or cleared
  STRATEGY: 'strategy',       // shortest path ↔ no stairs ↔ evacuation
  ROUTE: 'route',             // route recomputed (building state, reroute)
  RESTORE: 'restore',         // a snapshot came back (undo / redo)
  ARRIVED: 'arrived'          // the new position is the destination
});

/** Parts of the state a snapshot holds (a command restores only its own). */
export const SNAPSHOT_FIELDS = Object.freeze(['position', 'destinationId', 'strategyId']);

/** Where the position comes from (SAVED: the last one kept on the device, core/session-store.mjs). */
export const POSITION_SOURCE = Object.freeze({
  QR: 'qr', PLAQUE: 'plaque', MANUAL: 'manual', MAP: 'map', GPS: 'gps', AR: 'ar', CAMERA: 'camera', SAVED: 'saved'
});

// ===========================================================================
// Pure helpers (exported for the UI and the tests)
// ===========================================================================

const KIND_ORDER = Object.freeze({ amphi: 0, place: 1, stairs: 2, lift: 3, room: 4 });

/**
 * comparePlaces
 * -------------
 * Order of the start picker: named places first (official or surveyed),
 * then amphitheatres, places, stairs, lifts, rooms; then floor and code.
 */
export function comparePlaces(a, b) {
  return (b.official || b.surveyed ? 1 : 0) - (a.official || a.surveyed ? 1 : 0) ||
    (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) ||
    a.level - b.level ||
    String(a.code || a.id).localeCompare(String(b.code || b.id), 'fr', { numeric: true });
}

/**
 * placeAt
 * -------
 * Room or place under a point of the plan: the smallest room whose box
 * holds the point, else the nearest place of that floor within 6 m.
 *
 * @param {Iterable<Object>} places
 * @param {number} level
 * @param {number} x
 * @param {number} y
 * @returns {Object|null}
 */
export function placeAt(places, level, x, y) {
  let best = null;
  let nearest = null;
  for (const place of places) {
    if (place.level !== level) continue;
    if (place.bbox) {
      const [x0, y0, x1, y1] = place.bbox;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        const area = (x1 - x0) * (y1 - y0);
        if (!best || area < best.area) best = { place, area };
      }
    }
    const distance = Math.hypot(place.x - x, place.y - y);
    if (distance < 6 && (!nearest || distance < nearest.distance)) nearest = { place, distance };
  }
  if (best) return best.place;
  return nearest ? nearest.place : null;
}

/**
 * nearbyPlaces
 * ------------
 * Places of the same floor around a point, nearest first (« Je suis à… »).
 *
 * @param {Iterable<Object>} places
 * @param {{level:number, x:number, y:number}} position
 * @param {Object} [options]
 * @param {number} [options.radius=25] – Metres.
 * @param {number} [options.limit=12]
 * @returns {{place:Object, distance:number}[]}
 */
export function nearbyPlaces(places, position, { radius = 25, limit = 12 } = {}) {
  const found = [];
  for (const place of places) {
    if (place.level !== position.level) continue;
    const distance = Math.hypot(place.x - position.x, place.y - position.y);
    if (distance < radius) found.push({ place, distance });
  }
  return found.sort((a, b) => a.distance - b.distance).slice(0, limit);
}

/**
 * routeSummary
 * ------------
 * Distance, time and floor changes of a found route.
 *
 * @param {Object} route – Router result.
 * @param {Object} [options]
 * @param {number} [options.walkingSpeed=WALKING_SPEED]
 * @returns {{distance:number, minutes:number, floorsChanged:number, approximate:boolean, text:string}|null}
 */
export function routeSummary(route, { walkingSpeed = WALKING_SPEED } = {}) {
  if (!route || !route.found) return null;
  const steps = route.steps || [];
  const floorsChanged = steps.filter((step) => step.kind === 'stairs' || step.kind === 'lift').length;
  const connectorSeconds = steps.reduce((sum, step) => sum + (CONNECTOR_SECONDS[step.kind] || 0), 0);
  const minutes = Math.max(1, Math.round((route.distance / walkingSpeed + connectorSeconds) / 60));
  const distance = Math.round(route.distance);
  const approximate = Boolean(route.approximate);
  const text = `${distance} m · ≈ ${minutes} min` +
    (floorsChanged ? ` · ${floorsChanged} changement${floorsChanged > 1 ? 's' : ''} d’étage` : '') +
    (approximate ? ' · accès à confirmer' : '');
  return { distance, minutes, floorsChanged, approximate, text };
}

/**
 * describeRoute
 * -------------
 * The sentence under the destination name in the route card.
 *
 * @param {Object|null} position
 * @param {Object|null} route
 * @returns {string}
 */
export function describeRoute(position, route) {
  if (!position) return 'Scannez le QR de départ ou choisissez un départ sur le plan pour calculer l’itinéraire.';
  if (!route || !route.found) return route && route.reason ? route.reason : 'Aucun itinéraire disponible.';
  if (route.distance === 0 && !(route.legs && route.legs.length)) return 'Vous êtes déjà sur place.';
  return routeSummary(route).text;
}

/**
 * journeyState
 * ------------
 * The 3-step bar: ① Scanner (position known) ② Destination ③ Guidage.
 *
 * @returns {{done:boolean[], current:number, routeReady:boolean}}
 */
export function journeyState({ position, destinationId, route }) {
  const done = [Boolean(position), Boolean(destinationId), false];
  const routeReady = Boolean(route && route.found && position);
  const current = !done[0] ? 1 : !done[1] ? 2 : 3;
  return { done, current, routeReady };
}

/**
 * journeyStep
 * -----------
 * @param {{done:boolean[], current:number, routeReady:boolean}} journey
 * @param {number} step – 1, 2 or 3.
 * @returns {{done:boolean, current:boolean, ariaCurrent:string}} Look of one step.
 */
export function journeyStep(journey, step) {
  return {
    done: Boolean(journey.done[step - 1]),
    current: step === journey.current && (step !== 3 || journey.routeReady),
    ariaCurrent: step === journey.current ? 'step' : 'false'
  };
}

/**
 * normalizePosition
 * -----------------
 * @param {Object} position – {level, x, y, name, placeId?, source?}
 * @returns {Readonly<Object>} A frozen copy, safe to keep in a snapshot.
 * @throws {TypeError} When the level or the coordinates are not numbers.
 */
export function normalizePosition(position) {
  if (!position || !Number.isFinite(position.level) || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    throw new TypeError('position: level, x and y must be finite numbers');
  }
  return Object.freeze({
    level: position.level,
    x: position.x,
    y: position.y,
    name: String(position.name || ''),
    placeId: position.placeId || null,
    source: position.source || POSITION_SOURCE.MANUAL
  });
}

// ===========================================================================
// NavigationService (Facade + Observer subject)
// ===========================================================================

export class NavigationService extends Observable {
  /**
   * @param {Object} [core] – May be given later with attach().
   * @param {import('../core/building.mjs').BuildingMap} [core.buildingMap]
   * @param {import('../core/router.mjs').Router} [core.router]
   * @param {import('../core/access.mjs').AccessControl|null} [core.access]
   * @param {number} [core.walkingSpeed=WALKING_SPEED]
   */
  constructor({ buildingMap = null, router = null, access = null, walkingSpeed = WALKING_SPEED } = {}) {
    super('navigation');
    this.walkingSpeed = walkingSpeed;
    this.buildingMap = null;
    this.router = null;
    this.access = null;
    if (buildingMap && router) this.attach({ buildingMap, router, access });
  }

  /** @type {Readonly<Object>|null} */
  #position = null;
  /** @type {string|null} */
  #destinationId = null;
  /** @type {Object|null} last router result */
  #route = null;
  /** @type {string} */
  #strategyId = STRATEGY.SHORTEST;
  /** @type {{key:string, distances:Map<string, number>}} */
  #distanceCache = { key: '', distances: new Map() };
  /** @type {boolean} the route starts where the user was tracked, not at the position */
  #rerouted = false;
  /** @type {Object[]|null} places with a QR card (core/checkpoints.mjs) */
  #qrCards = null;
  /** @type {{route:Object|null, value:Object|null}} landmarks of the last route */
  #landmarks = { route: null, value: null };

  /**
   * attach
   * ------
   * Plugs the navigation core in once the building is loaded.
   */
  attach({ buildingMap, router, access = null }) {
    if (!buildingMap || !router) throw new TypeError('NavigationService.attach: buildingMap and router are required');
    this.buildingMap = buildingMap;
    this.router = router;
    this.access = access;
    router.setStrategy(STRATEGY_FACTORIES[this.#strategyId]());
    this.#distanceCache = { key: '', distances: new Map() };
    this.#qrCards = null;
    this.#landmarks = { route: null, value: null };
  }

  /** @returns {boolean} True once the building and the router are there. */
  get ready() {
    return Boolean(this.buildingMap && this.router);
  }

  // ------------------------------------------------------------------ state

  /** @returns {Readonly<Object>|null} Where the user is. */
  get position() { return this.#position; }

  /** @returns {string|null} Id of the destination place. */
  get destinationId() { return this.#destinationId; }

  /** @returns {Object|null} The destination place. */
  get destination() {
    return this.#destinationId && this.buildingMap ? this.buildingMap.getPlace(this.#destinationId) || null : null;
  }

  /** @returns {Object|null} The route from the position to the destination. */
  get route() { return this.#route; }

  /** @returns {string} A STRATEGY value. */
  get strategyId() { return this.#strategyId; }

  /** @returns {string} Name of the strategy (« Plus court chemin »…). */
  get strategyLabel() {
    return this.router ? this.router.strategy.label : strategyLabel(this.#strategyId);
  }

  /** @returns {boolean} True when guidance can start (position + route found). */
  get hasRoute() {
    return Boolean(this.#position && this.#route && this.#route.found);
  }

  /** @returns {boolean} True when the position is the destination place. */
  get isAtDestination() {
    return Boolean(this.#destinationId && this.#position && this.#position.placeId === this.#destinationId);
  }

  /**
   * endpoint
   * --------
   * @returns {string|{level:number,x:number,y:number}|null} What the router
   *          starts from: the place id, or the point.
   */
  endpoint() {
    const position = this.#position;
    if (!position) return null;
    return position.placeId || { level: position.level, x: position.x, y: position.y };
  }

  // ---------------------------------------------------------------- changes

  /**
   * setPosition
   * -----------
   * @param {Object} position – {level, x, y, name, placeId?, source?}
   * @returns {Readonly<Object>} The position kept.
   */
  setPosition(position) {
    this.#position = normalizePosition(position);
    this.#computeRoute();
    this.notify({ type: NAV_CHANGE.POSITION, service: this });
    if (this.isAtDestination) this.notify({ type: NAV_CHANGE.ARRIVED, service: this });
    return this.#position;
  }

  /**
   * setPlace
   * --------
   * The user is at a place of the building (QR code, plaque, start picker).
   *
   * @param {string} placeId – Place id, room code or alias.
   * @param {string} [source='manual'] – POSITION_SOURCE value.
   * @returns {Object|null} The place, or null when it does not exist.
   */
  setPlace(placeId, source = POSITION_SOURCE.MANUAL) {
    const place = this.buildingMap && placeId ? this.buildingMap.getPlace(placeId) : null;
    if (!place) return null;
    this.setPosition({ level: place.level, x: place.x, y: place.y, name: place.name, placeId: place.id, source });
    return place;
  }

  /**
   * selectDestination
   * -----------------
   * @param {string} placeId
   * @returns {Object|null} The destination place, or null when unknown.
   */
  selectDestination(placeId) {
    const place = this.buildingMap && placeId ? this.buildingMap.getPlace(placeId) : null;
    if (!place) return null;
    this.#destinationId = place.id;
    this.#computeRoute();
    this.notify({ type: NAV_CHANGE.DESTINATION, service: this });
    return place;
  }

  /**
   * clearDestination
   * ----------------
   * @returns {boolean} True when there was a destination.
   */
  clearDestination() {
    if (!this.#destinationId) return false;
    this.#destinationId = null;
    this.#computeRoute();
    this.notify({ type: NAV_CHANGE.DESTINATION, service: this });
    return true;
  }

  /**
   * setStrategy
   * -----------
   * @param {string} strategyId – STRATEGY value.
   * @returns {boolean} True when the strategy changed.
   */
  setStrategy(strategyId) {
    if (!STRATEGY_FACTORIES[strategyId]) throw new RangeError(`unknown strategy: ${strategyId}`);
    if (strategyId === this.#strategyId) return false;
    this.#strategyId = strategyId;
    if (this.router) this.router.setStrategy(STRATEGY_FACTORIES[strategyId]());
    this.#computeRoute();
    this.notify({ type: NAV_CHANGE.STRATEGY, service: this });
    return true;
  }

  /**
   * recalculate
   * -----------
   * Recomputes the route (doors, lifts or opening hours changed).
   *
   * @returns {Object|null} The new route.
   */
  recalculate() {
    this.#computeRoute();
    this.notify({ type: NAV_CHANGE.ROUTE, service: this });
    return this.#route;
  }

  /**
   * rerouteFrom
   * -----------
   * Off route during the guidance: a new route from the tracked point
   * (snapped to a walkable cell within 6 m). The position is not changed.
   *
   * @param {{level:number, x:number, y:number}} point
   * @returns {Object|null} The new route, or null when none was found.
   */
  rerouteFrom(point) {
    if (!this.ready || !this.#destinationId || !point) return null;
    const route = this.router.findRoute({ level: point.level, x: point.x, y: point.y, maxSnap: 6 }, this.#destinationId);
    if (!route.found) return null;
    this.#route = route;
    this.#rerouted = true;
    this.notify({ type: NAV_CHANGE.ROUTE, service: this, reroute: true });
    return route;
  }

  // -------------------------------------------------------- undo / redo

  /**
   * snapshot
   * --------
   * @returns {Readonly<{position:Object|null, destinationId:string|null, strategyId:string}>}
   */
  snapshot() {
    return Object.freeze({ position: this.#position, destinationId: this.#destinationId, strategyId: this.#strategyId });
  }

  /**
   * restore
   * -------
   * Puts a snapshot back (one route computation, one notification). Only
   * the given fields are restored: undoing a destination must not move the
   * user back to where they stood before an AR session.
   *
   * @param {Object} snapshot – From snapshot().
   * @param {Object} [options]
   * @param {string[]} [options.fields=SNAPSHOT_FIELDS] – Parts to restore.
   */
  restore(snapshot, { fields = SNAPSHOT_FIELDS } = {}) {
    if (!snapshot) return;
    const parts = new Set(fields);
    if (parts.has('position')) this.#position = snapshot.position ? normalizePosition(snapshot.position) : null;
    if (parts.has('destinationId')) this.#destinationId = snapshot.destinationId || null;
    if (parts.has('strategyId')) {
      const strategyId = STRATEGY_FACTORIES[snapshot.strategyId] ? snapshot.strategyId : STRATEGY.SHORTEST;
      if (strategyId !== this.#strategyId) {
        this.#strategyId = strategyId;
        if (this.router) this.router.setStrategy(STRATEGY_FACTORIES[strategyId]());
      }
    }
    this.#computeRoute();
    this.notify({ type: NAV_CHANGE.RESTORE, service: this, fields: [...parts] });
  }

  // ------------------------------------------------------------- queries

  /**
   * distances
   * ---------
   * Walking distance from the position to every place (one Dijkstra pass),
   * cached until the position, the strategy or the building state changes.
   *
   * @returns {Map<string, number>}
   */
  distances() {
    const endpoint = this.endpoint();
    if (!this.ready || !endpoint) return new Map();
    const key = this.distanceKey();
    if (key !== this.#distanceCache.key) {
      this.#distanceCache = { key, distances: this.router.distancesFrom(endpoint) };
    }
    return this.#distanceCache.distances;
  }

  /** @returns {string} What the distances depend on ('' without a position). */
  distanceKey() {
    const endpoint = this.endpoint();
    if (!endpoint || !this.router) return '';
    return `${JSON.stringify(endpoint)}|${this.router.strategy.label}|${this.access ? this.access.stateKey : ''}`;
  }

  /** @returns {boolean} True when distances() would compute (deferred by the UI). */
  get distancesStale() {
    const key = this.distanceKey();
    return key !== '' && key !== this.#distanceCache.key;
  }

  /**
   * cachedDistances
   * ---------------
   * The distances already computed for the current position, without
   * computing anything (the list shows no distance until they are ready).
   *
   * @returns {Map<string, number>|null} null when there is no position or
   *          the distances are out of date.
   */
  cachedDistances() {
    if (!this.#position || this.distancesStale) return null;
    return this.#distanceCache.distances;
  }

  /** @returns {Object[]} Every place, in the order of the start picker. */
  sortedPlaces() {
    return this.buildingMap ? this.buildingMap.getPlaces().sort(comparePlaces) : [];
  }

  /** @returns {Object|null} Place under a point of the plan. */
  placeAt(level, x, y) {
    return this.buildingMap ? placeAt(this.buildingMap.getPlaces(), level, x, y) : null;
  }

  /** @returns {{place:Object, distance:number}[]} Places around a point. */
  nearbyPlaces(position, options) {
    return this.buildingMap ? nearbyPlaces(this.buildingMap.getPlaces(), position, options) : [];
  }

  /** @returns {string} Full name of a floor (« Rez-de-chaussée »). */
  levelName(level) {
    return this.buildingMap ? this.buildingMap.levelName(level) : `Niveau ${level}`;
  }

  /** @returns {string} Short name of a floor (« RDC », « E2 »). */
  levelShort(level) {
    return this.buildingMap ? this.buildingMap.levelShort(level) : String(level);
  }

  /** @returns {string} Name of a wing of the building. */
  blockName(block) {
    const found = this.buildingMap && this.buildingMap.blocks.find((b) => b.id === block);
    return (found && found.name) || 'Hall';
  }

  /** @returns {{distance:number, minutes:number, floorsChanged:number, approximate:boolean, text:string}|null} */
  summary() {
    return routeSummary(this.#route, { walkingSpeed: this.walkingSpeed });
  }

  /** @returns {string} Sentence of the route card. */
  describe() {
    return describeRoute(this.#position, this.#route);
  }

  /** @returns {{done:boolean[], current:number, routeReady:boolean}} The 3-step bar. */
  journey() {
    return journeyState({ position: this.#position, destinationId: this.#destinationId, route: this.#route });
  }

  /**
   * checkpoints
   * -----------
   * @returns {Object[]} The places where a QR card is posted (the
   *          `qrCodes` of building.json), listed once per building.
   */
  checkpoints() {
    if (!this.buildingMap) return [];
    if (!this.#qrCards) this.#qrCards = checkpointPlaces(this.buildingMap);
    return this.#qrCards;
  }

  /**
   * landmarks
   * ---------
   * The route told by its QR cards, for the route card: the outline
   * « Accueil → Escalier Bloc B (2) → Local B2-05 » and the first card on
   * the way (« Prochain QR : Escalier Bloc B (2), dans 17 m »). Computed
   * once per route (a new route is a new object).
   * After a reroute the route starts where the user was tracked: the
   * outline then starts at the first card ahead (the one under the feet
   * is behind), and every card counts.
   *
   * @returns {{outline:string[], text:string, nextQr:{name:string, ahead:number}|null}|null}
   *          null without a route to walk.
   */
  landmarks() {
    const route = this.#route;
    const destination = this.destination;
    if (!this.hasRoute || !destination || !(route.legs && route.legs.length)) return null;
    if (this.#landmarks.route === route) return this.#landmarks.value;
    const path = new RoutePath(route, this.buildingMap.floorHeight);
    let value = null;
    if (path.valid) {
      const cards = this.checkpoints();
      const here = this.#rerouted ? null : this.#position.placeId;
      const outline = routeOutline(path, cards, {
        start: this.#rerouted ? '' : this.#position.name,
        destination: destination.name,
        exclude: [here, destination.id].filter(Boolean),
        from: this.#rerouted ? CHECKPOINT_MIN_AHEAD : 0
      });
      // The destination's own card stays « next »: scanning it confirms the arrival
      const nextQr = checkpointFacts(nextCheckpoint(path, 0, cards, { exclude: here ? [here] : [] }));
      value = Object.freeze({ outline: Object.freeze(outline), text: outlineText(outline), nextQr });
    }
    this.#landmarks = { route, value };
    return value;
  }

  /**
   * trip
   * ----
   * What a linked phone needs (start, destination, route), or null.
   */
  trip() {
    const destination = this.destination;
    if (!this.hasRoute || !destination) return null;
    const p = this.#position;
    return { route: this.#route, start: { x: p.x, y: p.y, level: p.level, name: p.name }, destination };
  }

  // ------------------------------------------------------------- private

  #computeRoute() {
    this.#route = null;
    this.#rerouted = false;
    if (!this.ready || !this.#position || !this.#destinationId) return;
    if (!this.buildingMap.getPlace(this.#destinationId)) return;
    this.#route = this.router.findRoute(this.endpoint(), this.#destinationId);
  }
}
