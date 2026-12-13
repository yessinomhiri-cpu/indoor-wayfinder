/**
 * ==========================================================================
 * Module       : tests/navigation-service.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of the NavigationService facade
 *                (app/navigation-service.mjs) on the real SUP'COM building:
 *                start, destination, strategy, route sentence, arrival,
 *                snapshots for undo / redo, distances cache, reroute, and
 *                the pure helpers of the route card and the plan.
 *                The router uses A* here (same costs as Dijkstra, checked in
 *                router-algorithms.test.mjs) to keep the file fast.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NavigationService, NAV_CHANGE, STRATEGY, POSITION_SOURCE, WALKING_SPEED,
  routeSummary, describeRoute, journeyState, journeyStep, comparePlaces,
  placeAt, nearbyPlaces, normalizePosition
} from '../app/navigation-service.mjs';
import { Router } from '../core/router.mjs';
import { AccessControl, DOOR_MODE } from '../core/access.mjs';
import { loadTestBuilding } from './helpers.mjs';

const buildingMap = loadTestBuilding();
const access = new AccessControl(buildingMap);
const router = new Router(buildingMap, undefined, access);
router.useHeuristic = true;

/** A service on the shared building, with every change recorded. */
function createService() {
  const navigation = new NavigationService({ buildingMap, router, access });
  const changes = [];
  navigation.subscribe((change) => changes.push(change.type));
  return { navigation, changes };
}

// ===========================================================================
// Pure helpers
// ===========================================================================

test('routeSummary: distance, minutes (walk + floor changes) and floors, as on the route card', () => {
  const walk = (distance, kinds = []) => ({ found: true, distance, steps: kinds.map((kind) => ({ kind })) });
  assert.equal(routeSummary(walk(10)).text, '10 m · ≈ 1 min', 'at least one minute');
  assert.equal(routeSummary(walk(144, ['walk', 'stairs', 'walk'])).text, '144 m · ≈ 2 min · 1 changement d’étage');
  const lifts = routeSummary(walk(100, ['lift', 'lift']));
  assert.equal(lifts.floorsChanged, 2);
  assert.equal(lifts.minutes, Math.round((100 / WALKING_SPEED + 90) / 60));
  assert.match(lifts.text, /2 changements d’étage$/);
  assert.match(routeSummary({ ...walk(50), approximate: true }).text, /· accès à confirmer$/);
  assert.equal(routeSummary({ found: false }), null);
  assert.equal(routeSummary(null), null);
});

test('describeRoute: the sentence for each state of the trip', () => {
  const position = { level: 0, x: 0, y: 0 };
  assert.match(describeRoute(null, null), /^Scannez le QR de départ/);
  assert.equal(describeRoute(position, null), 'Aucun itinéraire disponible.');
  assert.equal(describeRoute(position, { found: false, reason: 'Local B2-05 est fermé' }), 'Local B2-05 est fermé');
  assert.equal(describeRoute(position, { found: true, distance: 0, legs: [], steps: [] }), 'Vous êtes déjà sur place.');
  assert.equal(describeRoute(position, { found: true, distance: 30, legs: [{}], steps: [] }), '30 m · ≈ 1 min');
});

test('journey bar: scan, then destination, then guidance when the route is ready', () => {
  const none = journeyState({ position: null, destinationId: null, route: null });
  assert.deepEqual(none, { done: [false, false, false], current: 1, routeReady: false });
  assert.deepEqual(journeyStep(none, 1), { done: false, current: true, ariaCurrent: 'step' });
  const scanned = journeyState({ position: {}, destinationId: null, route: null });
  assert.equal(scanned.current, 2);
  assert.equal(journeyStep(scanned, 1).done, true);
  const noRoute = journeyState({ position: {}, destinationId: 'B2-05', route: { found: false } });
  assert.equal(noRoute.current, 3);
  assert.equal(journeyStep(noRoute, 3).current, false, 'step 3 lights only with a route');
  assert.equal(journeyStep(noRoute, 3).ariaCurrent, 'step');
  const ready = journeyState({ position: {}, destinationId: 'B2-05', route: { found: true } });
  assert.equal(journeyStep(ready, 3).current, true);
});

test('places: start-picker order, place under a point, places around a point', () => {
  const places = [
    { id: 'R2', code: 'A0-10', kind: 'room', level: 0, x: 0, y: 0 },
    { id: 'R1', code: 'A0-9', kind: 'room', level: 0, x: 0, y: 0 },
    { id: 'AMPHI', kind: 'amphi', level: 1, x: 0, y: 0 },
    { id: 'HALL', kind: 'place', level: 0, x: 0, y: 0, official: true }
  ];
  assert.deepEqual([...places].sort(comparePlaces).map((p) => p.id), ['HALL', 'AMPHI', 'R1', 'R2'], 'named first, then kind, numeric codes');

  const rooms = [
    { id: 'BIG', level: 0, x: 5, y: 5, bbox: [0, 0, 10, 10] },
    { id: 'SMALL', level: 0, x: 2, y: 2, bbox: [1, 1, 3, 3] },
    { id: 'UP', level: 1, x: 2, y: 2, bbox: [0, 0, 10, 10] },
    { id: 'KIOSK', level: 0, x: 20, y: 20 }
  ];
  assert.equal(placeAt(rooms, 0, 2, 2).id, 'SMALL', 'smallest room holding the point');
  assert.equal(placeAt(rooms, 0, 8, 8).id, 'BIG');
  assert.equal(placeAt(rooms, 0, 23, 22).id, 'KIOSK', 'outside every room: nearest place within 6 m');
  assert.equal(placeAt(rooms, 0, 40, 40), null);
  assert.equal(placeAt(rooms, 1, 2, 2).id, 'UP', 'only the floor asked');

  const around = nearbyPlaces(rooms, { level: 0, x: 3, y: 3 }, { radius: 25, limit: 2 });
  assert.deepEqual(around.map(({ place }) => place.id), ['SMALL', 'BIG']);
  assert.ok(around[0].distance < around[1].distance);
});

test('positions are checked and frozen', () => {
  const position = normalizePosition({ level: 0, x: 1, y: 2, name: 'Accueil', placeId: 'ACCUEIL', source: 'qr' });
  assert.equal(Object.isFrozen(position), true);
  assert.deepEqual(normalizePosition({ level: 1, x: 0, y: 0 }), { level: 1, x: 0, y: 0, name: '', placeId: null, source: 'manual' });
  assert.throws(() => normalizePosition({ level: 0, x: NaN, y: 0 }), TypeError);
  assert.throws(() => normalizePosition(null), TypeError);
});

// ===========================================================================
// The service on the SUP'COM building
// ===========================================================================

test('before the building is loaded: nothing to route, no error', () => {
  const navigation = new NavigationService();
  assert.equal(navigation.ready, false);
  assert.equal(navigation.setPlace('ACCUEIL'), null);
  assert.equal(navigation.selectDestination('B2-05'), null);
  assert.equal(navigation.levelName(2), 'Niveau 2');
  assert.deepEqual(navigation.sortedPlaces(), []);
  assert.equal(navigation.distances().size, 0);
  assert.throws(() => navigation.attach({}), TypeError);
});

test('QR start then destination: the route of the smoke test, the trip for the phone', () => {
  const { navigation, changes } = createService();
  const place = navigation.setPlace('ACCUEIL', POSITION_SOURCE.QR);
  assert.equal(place.name, 'Accueil');
  assert.deepEqual(changes, [NAV_CHANGE.POSITION]);
  assert.equal(navigation.route, null, 'no destination yet');
  assert.equal(navigation.journey().current, 2);
  assert.equal(navigation.endpoint(), 'ACCUEIL');

  navigation.selectDestination('B2-05');
  assert.deepEqual(changes, [NAV_CHANGE.POSITION, NAV_CHANGE.DESTINATION]);
  assert.equal(navigation.destination.name, 'Local B2-05');
  assert.equal(navigation.hasRoute, true);
  assert.equal(navigation.describe(), '98 m · ≈ 2 min · 2 changements d’étage');
  assert.equal(navigation.summary().floorsChanged, 2);
  const trip = navigation.trip();
  assert.equal(trip.start.name, 'Accueil');
  assert.equal(trip.destination.id, 'B2-05');
  assert.equal(trip.route, navigation.route);
  assert.equal(journeyStep(navigation.journey(), 3).current, true);
});

test('no stairs: the route takes the lift; the same strategy twice changes nothing', () => {
  const { navigation, changes } = createService();
  navigation.setPlace('ACCUEIL', POSITION_SOURCE.QR);
  navigation.selectDestination('B2-05');
  assert.equal(navigation.setStrategy(STRATEGY.AVOID_STAIRS), true);
  assert.equal(changes.at(-1), NAV_CHANGE.STRATEGY);
  const kinds = navigation.route.steps.map((step) => step.kind);
  assert.ok(kinds.includes('lift'), 'lift used');
  assert.ok(!kinds.includes('stairs'), 'no stairs');
  assert.equal(navigation.strategyLabel, 'Sans escaliers (ascenseurs)');
  const count = changes.length;
  assert.equal(navigation.setStrategy(STRATEGY.AVOID_STAIRS), false);
  assert.equal(changes.length, count, 'no notification');
  assert.throws(() => navigation.setStrategy('teleport'), RangeError);
  navigation.setStrategy(STRATEGY.SHORTEST);
  assert.equal(router.strategy.label, 'Plus court chemin', 'the router follows');
});

test('snapshot / restore: the previous trip comes back with its route and strategy', () => {
  const { navigation, changes } = createService();
  navigation.setPlace('ACCUEIL', POSITION_SOURCE.QR);
  navigation.selectDestination('B2-05');
  const before = navigation.snapshot();
  assert.equal(Object.isFrozen(before), true);
  navigation.setStrategy(STRATEGY.AVOID_STAIRS);
  navigation.clearDestination();
  assert.equal(navigation.route, null);
  navigation.restore(before);
  assert.equal(changes.at(-1), NAV_CHANGE.RESTORE);
  assert.equal(navigation.destinationId, 'B2-05');
  assert.equal(navigation.strategyId, STRATEGY.SHORTEST);
  assert.equal(navigation.describe(), '98 m · ≈ 2 min · 2 changements d’étage');
  navigation.restore({ position: null, destinationId: null, strategyId: 'avoid-stairs' }, { fields: ['destinationId'] });
  assert.equal(navigation.destinationId, null, 'only the destination came back');
  assert.equal(navigation.position.placeId, 'ACCUEIL');
  assert.equal(navigation.strategyId, STRATEGY.SHORTEST);
  navigation.restore({ position: null, destinationId: null, strategyId: 'unknown' });
  assert.equal(navigation.position, null);
  assert.equal(navigation.strategyId, STRATEGY.SHORTEST, 'unknown strategy → shortest');
});

test('arrival: reaching the destination place is told once, after the position', () => {
  const { navigation, changes } = createService();
  navigation.selectDestination('B2-05');
  assert.equal(navigation.route, null, 'no start yet');
  assert.match(navigation.describe(), /^Scannez le QR de départ/);
  navigation.setPlace('B2-05', POSITION_SOURCE.QR);
  assert.deepEqual(changes, [NAV_CHANGE.DESTINATION, NAV_CHANGE.POSITION, NAV_CHANGE.ARRIVED]);
  assert.equal(navigation.isAtDestination, true);
  assert.equal(navigation.describe(), 'Vous êtes déjà sur place.');
});

test('unknown places are refused without a notification', () => {
  const { navigation, changes } = createService();
  assert.equal(navigation.setPlace('NOWHERE'), null);
  assert.equal(navigation.selectDestination('NOWHERE'), null);
  assert.equal(navigation.clearDestination(), false);
  assert.deepEqual(changes, []);
});

test('a point of the plan is a start too (map tap, GPS); clearing the destination keeps it', () => {
  const { navigation, changes } = createService();
  const accueil = buildingMap.getPlace('ACCUEIL');
  navigation.setPosition({ level: 0, x: accueil.x, y: accueil.y, name: 'Point du plan (RDC)', source: POSITION_SOURCE.MAP });
  assert.deepEqual(navigation.endpoint(), { level: 0, x: accueil.x, y: accueil.y });
  assert.equal(navigation.placeAt(0, accueil.x, accueil.y).id, 'ACCUEIL');
  navigation.selectDestination('ACCUEIL');
  assert.equal(navigation.isAtDestination, false, 'a point is not the place itself');
  assert.equal(navigation.clearDestination(), true);
  assert.equal(navigation.route, null);
  assert.equal(navigation.position.name, 'Point du plan (RDC)');
  assert.deepEqual(changes, [NAV_CHANGE.POSITION, NAV_CHANGE.DESTINATION, NAV_CHANGE.DESTINATION]);
});

test('distances of the destination list: computed once, out of date after a move or a closed door', () => {
  const { navigation } = createService();
  assert.equal(navigation.cachedDistances(), null, 'no position');
  navigation.setPlace('ACCUEIL', POSITION_SOURCE.QR);
  assert.equal(navigation.distancesStale, true);
  assert.equal(navigation.cachedDistances(), null, 'not computed yet');
  const distances = navigation.distances();
  assert.ok(distances.get('B2-05') > 90, 'B2-05 is about 100 m away');
  assert.equal(distances.get('ACCUEIL'), 0);
  assert.equal(navigation.distances(), distances, 'cached');
  assert.equal(navigation.cachedDistances(), distances);

  const door = buildingMap.doors[0];
  access.setDoorMode(door.id, DOOR_MODE.CLOSED);
  try {
    assert.equal(navigation.distancesStale, true, 'the building state changed');
    assert.equal(navigation.cachedDistances(), null);
  } finally {
    access.reset();
  }
});

test('reroute from a tracked point; the position stays the start', () => {
  const { navigation, changes } = createService();
  assert.equal(navigation.rerouteFrom({ level: 0, x: 0, y: 0 }), null, 'no destination');
  navigation.setPlace('ACCUEIL', POSITION_SOURCE.QR);
  navigation.selectDestination('B2-05');
  const accueil = buildingMap.getPlace('ACCUEIL');
  const route = navigation.rerouteFrom({ level: 0, x: accueil.x, y: accueil.y + 3 });
  assert.ok(route && route.found);
  assert.equal(navigation.route, route);
  assert.equal(changes.at(-1), NAV_CHANGE.ROUTE);
  assert.equal(navigation.position.placeId, 'ACCUEIL');
});

test('floor and wing names', () => {
  const { navigation } = createService();
  assert.equal(navigation.levelName(0), 'Rez-de-chaussée');
  assert.equal(navigation.levelShort(2), 'E2');
  assert.equal(navigation.blockName('nope'), 'Hall');
  const sorted = navigation.sortedPlaces();
  assert.equal(sorted.length, buildingMap.getPlaces().length);
  assert.ok(sorted[0].official || sorted[0].surveyed, 'named places first');
});
