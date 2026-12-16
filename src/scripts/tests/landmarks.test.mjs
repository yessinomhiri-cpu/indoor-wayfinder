/**
 * ==========================================================================
 * Module       : tests/landmarks.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Version      : 5.0.0
 * Description  : Node tests, on the real SUP'COM building, of the route told
 *                by its QR cards (Sprint 11):
 *                - building.json lists its 15 QR cards (`qrCodes`);
 *                - core/checkpoints.mjs: the cards along a route in the
 *                  order they are passed, the outline « Accueil → Escalier
 *                  Bloc B (2) → Local B2-05 » and its text;
 *                - CheckpointTrack: the cards of a route found once, then
 *                  the next one wherever the walker is (camera mode);
 *                - NavigationService.landmarks(): the outline and the next
 *                  card of the route card, computed once per route, and
 *                  after a reroute the cards still ahead only.
 *                A* here (same costs as Dijkstra, router-algorithms.test).
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { AccessControl } from '../core/access.mjs';
import { RoutePath } from '../guidance/route-path.mjs';
import {
  checkpointPlaces, checkpointsAlong, nextCheckpoint, routeOutline, outlineText, CheckpointTrack, CHECKPOINT_RADIUS
} from '../core/checkpoints.mjs';
import { NavigationService, STRATEGY } from '../app/navigation-service.mjs';

const buildingMap = loadTestBuilding();
const access = new AccessControl(buildingMap);
const router = new Router(buildingMap, undefined, access);
router.useHeuristic = true;
const cards = checkpointPlaces(buildingMap);

/** The 3D path of a route between two places. */
function pathOf(from, to) {
  return new RoutePath(router.findRoute(from, to), buildingMap.floorHeight);
}

/** A NavigationService with its own router (the strategy changes in a test). */
function createService() {
  const own = new Router(buildingMap, undefined, access);
  own.useHeuristic = true;
  return new NavigationService({ buildingMap, router: own, access });
}

// ===========================================================================
// The cards of the building
// ===========================================================================

test('building.json lists its 15 QR cards: known places, the official ones, once each', () => {
  const json = JSON.parse(readFileSync(new URL('../../assets/buildings/supcom/building.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(json.qrCodes), 'qrCodes in building.json');
  assert.equal(json.qrCodes.length, 15, 'the 15 cards of the design notebook');
  assert.equal(new Set(json.qrCodes).size, 15, 'each card once');
  for (const id of json.qrCodes) assert.ok(buildingMap.getPlace(id), `${id} is a place of the building`);
  assert.deepEqual(cards.map((place) => place.id), json.qrCodes, 'the cards in the order of the list');
  const official = buildingMap.getPlaces().filter((place) => place.official).map((place) => place.id).sort();
  assert.deepEqual([...json.qrCodes].sort(), official, 'the official places of the test plan');
});

// ===========================================================================
// Cards along a route, outline
// ===========================================================================

test('cards along a route: in the order they are passed, near enough, on a floor the route goes to', () => {
  const along = checkpointsAlong(pathOf('ENTREE_PRINCIPALE', 'B3-10'), cards);
  assert.deepEqual(along.map((card) => card.place.id), ['ENTREE_PRINCIPALE', 'ESCALIER_B', 'ASCENSEUR_B']);
  assert.ok(along[0].s < 0.1, 'the start card at the start');
  for (let i = 1; i < along.length; i++) assert.ok(along[i].s >= along[i - 1].s, 'sorted along the route');
  assert.ok(along.every((card) => card.off <= CHECKPOINT_RADIUS));
  assert.ok(along[2].off > 1, 'the lift card beside the stairs counts');

  const without = checkpointsAlong(pathOf('ENTREE_PRINCIPALE', 'B3-10'), cards, { exclude: ['ENTREE_PRINCIPALE', 'ASCENSEUR_B'] });
  assert.deepEqual(without.map((card) => card.place.id), ['ESCALIER_B']);
  assert.deepEqual(checkpointsAlong(pathOf('ENTREE_PRINCIPALE', 'B3-10'), cards, { radius: 1 }).map((card) => card.place.id),
    ['ENTREE_PRINCIPALE', 'ESCALIER_B'], 'a narrower radius: the lift card is off the route');

  // A corridor right above a card: not on the way (another floor)
  const stairs = buildingMap.getPlace('ESCALIER_B2');
  const over = (level) => new RoutePath({
    found: true,
    legs: [{ level, points: [[stairs.x - 3, stairs.y], [stairs.x + 3, stairs.y]] }]
  }, buildingMap.floorHeight);
  assert.deepEqual(checkpointsAlong(over(stairs.level), cards, { radius: 1 }).map((card) => card.place.id), ['ESCALIER_B2']);
  assert.deepEqual(checkpointsAlong(over(stairs.level + 2), cards, { radius: 1 }), [], 'two floors up: not passed');
  assert.deepEqual(checkpointsAlong(null, cards), []);
  assert.deepEqual(checkpointsAlong(new RoutePath(null, buildingMap.floorHeight), cards), []);
});

test('outline: the start, the cards passed, the destination — « Accueil → Escalier Bloc B (2) → Local B2-05 »', () => {
  const path = pathOf('ACCUEIL', 'B2-05');
  const names = routeOutline(path, cards, { start: 'Accueil', destination: 'Local B2-05', exclude: ['ACCUEIL', 'B2-05'] });
  assert.deepEqual(names, ['Accueil', 'Escalier Bloc B (2)', 'Local B2-05']);
  assert.equal(outlineText(names), 'Accueil → Escalier Bloc B (2) → Local B2-05');

  // The start card not excluded: its name is not repeated
  assert.deepEqual(routeOutline(path, cards, { start: 'Accueil', destination: 'Local B2-05' }), names);
  // Cards behind a point along the route are left out
  assert.deepEqual(routeOutline(path, cards, { start: '', destination: 'Local B2-05', from: 20 }), ['Local B2-05']);

  const office = routeOutline(pathOf('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN'), cards, {
    start: 'Entrée principale', destination: 'Amphithéâtre IBN KHALDOUN', exclude: ['ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN']
  });
  assert.equal(outlineText(office), 'Entrée principale → Bureau d\'ordre → Amphithéâtre IBN KHALDOUN', 'a card 5 m beside the corridor');

  assert.equal(outlineText(['Local B2-05']), '', 'one name tells no route');
  assert.equal(outlineText([]), '');
  assert.equal(outlineText(null), '');
});

test('CheckpointTrack: the cards found once, then the next one wherever the walker is', () => {
  const path = pathOf('ACCUEIL', 'B2-05');
  const track = new CheckpointTrack(path, cards, { exclude: ['ACCUEIL'] });
  assert.deepEqual(track.cards.map((card) => card.place.id), ['ESCALIER_B2']);
  assert.equal(track.next().place.id, 'ESCALIER_B2', 'at the start');
  assert.ok(Math.abs(track.next().ahead - 14.2) < 0.5);

  // The walker goes on, metre by metre (the camera mode's 5 states a second)
  for (let s = 0; s <= 10; s += 1) track.locate(path.at(s));
  assert.ok(Math.abs(track.s - 10) < 0.05, `located at ${track.s}`);
  assert.ok(Math.abs(track.next().ahead - 4.2) < 0.5, 'the card 4 m on');
  for (let s = 11; s <= 30; s += 1) track.locate(path.at(s));
  assert.ok(Math.abs(track.s - 30) < 0.5, `upstairs at ${track.s}`);
  assert.equal(track.next(), null, 'past the last card');

  // The same answers as nextCheckpoint, which builds a track each time
  for (const s of [0, 5, 12, 40]) assert.deepEqual(track.next(s), nextCheckpoint(path, s, cards, { exclude: ['ACCUEIL'] }));

  // No point, no route: nothing moves, nothing is found
  const at = track.s;
  assert.equal(track.locate(null), at);
  assert.equal(track.locate({ level: 0, x: NaN, y: 0 }), at);
  const none = new CheckpointTrack(null, cards);
  assert.deepEqual(none.cards, []);
  assert.equal(none.next(), null);
  assert.equal(none.locate(path.at(3)), 0);
  assert.equal(track.next(NaN), null);
});

// ===========================================================================
// NavigationService.landmarks()
// ===========================================================================

test('landmarks: the outline and the next card of the route card, computed once per route', () => {
  const navigation = createService();
  assert.equal(navigation.landmarks(), null, 'no start, no destination');
  navigation.setPlace('ACCUEIL', 'qr');
  assert.equal(navigation.landmarks(), null, 'no destination');
  navigation.selectDestination('B2-05');

  const landmarks = navigation.landmarks();
  assert.deepEqual(landmarks.outline, ['Accueil', 'Escalier Bloc B (2)', 'Local B2-05']);
  assert.equal(landmarks.text, 'Accueil → Escalier Bloc B (2) → Local B2-05');
  assert.deepEqual(landmarks.nextQr, { name: 'Escalier Bloc B (2)', ahead: 14 });
  assert.ok(Object.isFrozen(landmarks) && Object.isFrozen(landmarks.outline), 'shared: read-only');
  assert.equal(navigation.landmarks(), landmarks, 'the same route: not computed again');

  // Another route (no stairs): other landmarks
  navigation.setStrategy(STRATEGY.AVOID_STAIRS);
  const lift = navigation.landmarks();
  assert.notEqual(lift, landmarks);
  assert.equal(lift.outline[0], 'Accueil');
  assert.ok(lift.outline.includes('Ascenseur Bloc B'), lift.text);
  assert.equal(lift.outline.at(-1), 'Local B2-05');

  // At the destination already: nothing to tell
  navigation.setPlace('B2-05');
  assert.equal(navigation.landmarks(), null);
});

test('landmarks: the destination\'s own card stays « next » (scanning it confirms the arrival)', () => {
  const navigation = createService();
  navigation.setPlace('B2-05');
  navigation.selectDestination('ESCALIER_B2');
  const landmarks = navigation.landmarks();
  assert.equal(landmarks.text, 'Local B2-05 → Escalier Bloc B (2)');
  assert.equal(landmarks.nextQr.name, 'Escalier Bloc B (2)');
  assert.equal(landmarks.nextQr.ahead, Math.round(navigation.route.distance), 'the same metres as the route card: stairs not counted');
});

test('landmarks: the way out has no card on the way; the cards list is shared', () => {
  const navigation = createService();
  navigation.setPlace('ENTREE_PRINCIPALE');
  navigation.selectDestination('PORTE_B_6');
  const landmarks = navigation.landmarks();
  assert.equal(landmarks.text, 'Entrée principale → Entrée Bloc B (nord-est) 6');
  assert.equal(landmarks.nextQr, null);
  assert.equal(navigation.checkpoints(), navigation.checkpoints(), 'listed once per building');
  assert.equal(navigation.checkpoints().length, 15);
  assert.deepEqual(new NavigationService().checkpoints(), [], 'no building: no card');
  assert.equal(new NavigationService().landmarks(), null);
});

test('landmarks after a reroute: the cards still ahead, from where the user was tracked', () => {
  const navigation = createService();
  navigation.setPlace('ACCUEIL', 'qr');
  navigation.selectDestination('B2-05');
  const path = new RoutePath(navigation.route, buildingMap.floorHeight);

  // 3 m on, off the route a little: rerouted from there
  const near = path.at(3);
  assert.ok(navigation.rerouteFrom({ level: near.level, x: near.x, y: near.y }));
  const ahead = navigation.landmarks();
  assert.equal(ahead.text, 'Escalier Bloc B (2) → Local B2-05', 'no « Accueil »: it is behind');
  assert.equal(ahead.nextQr.name, 'Escalier Bloc B (2)');
  assert.ok(Math.abs(ahead.nextQr.ahead - 11) <= 1, `ahead ${ahead.nextQr.ahead}`);

  // Upstairs: no card ahead any more, the outline line is empty
  const up = path.at(20);
  assert.equal(up.level, 1);
  navigation.rerouteFrom({ level: up.level, x: up.x, y: up.y });
  const last = navigation.landmarks();
  assert.equal(last.text, '');
  assert.equal(last.nextQr, null);

  // A new start (a QR card scanned): the outline starts there again
  navigation.setPlace('ACCUEIL', 'qr');
  assert.equal(navigation.landmarks().text, 'Accueil → Escalier Bloc B (2) → Local B2-05');
});
