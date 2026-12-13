/**
 * ==========================================================================
 * Module       : tests/evacuation.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests, on the real SUP'COM building, of what the
 *                linked phone asks in Sprint 10:
 *                - the emergency exit (core/evacuation.mjs): the nearest
 *                  exit by the stairs, never the lift (EvacuationStrategy),
 *                  Router.findNearest, the evacuation command and its undo;
 *                - the QR cards of the route (core/checkpoints.mjs): the
 *                  next card ahead, shown on the phone.
 *                A* here (same costs as Dijkstra, router-algorithms.test).
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { AccessControl } from '../core/access.mjs';
import { RoutePath } from '../guidance/route-path.mjs';
import { EvacuationStrategy, ShortestPathStrategy, AvoidStairsStrategy } from '../core/strategies.mjs';
import { exitPlaces, evacuationRoute, evacuationFacts, evacuationText, floorsChanged } from '../core/evacuation.mjs';
import {
  checkpointPlaces, nextCheckpoint, checkpointFacts, nextQrText, CHECKPOINT_RADIUS, CHECKPOINT_MIN_AHEAD
} from '../core/checkpoints.mjs';
import { NavigationService, NAV_CHANGE, STRATEGY, strategyLabel } from '../app/navigation-service.mjs';
import { CommandHistory, EvacuateCommand, SetStartCommand, SelectDestinationCommand } from '../core/commands.mjs';

const buildingMap = loadTestBuilding();
const access = new AccessControl(buildingMap);
const router = new Router(buildingMap, undefined, access);
router.useHeuristic = true;
const levelName = (level) => buildingMap.levelName(level);

/** A NavigationService with its own router (its strategy changes in the test). */
function serviceWithOwnRouter() {
  const own = new Router(buildingMap, undefined, access);
  own.useHeuristic = true;
  return new NavigationService({ buildingMap, router: own, access });
}

// ===========================================================================
// Strategy and nearest place
// ===========================================================================

test('evacuation strategy: stairs only, the lift is never a way out', () => {
  const strategy = new EvacuationStrategy();
  assert.equal(strategy.connectorCost({ kind: 'lift' }, 1), Infinity);
  assert.equal(strategy.connectorCost({ kind: 'lift' }, 3), Infinity);
  assert.equal(strategy.connectorCost({ kind: 'stairs' }, 2), 14, 'same stairs cost as the shortest path');
  assert.equal(strategy.connectorCost({ kind: 'stairs' }, 2), new ShortestPathStrategy().connectorCost({ kind: 'stairs' }, 2));
  assert.match(strategy.label, /jamais l’ascenseur/);
  assert.equal(strategyLabel(STRATEGY.EVACUATION), strategy.label);
});

test('findNearest: the nearest by walking, unknown and closed places skipped, the router strategy kept', () => {
  const before = router.strategy;
  const near = router.findNearest('ACCUEIL', ['BUVETTE', 'AMPHI_IBN_KHALDOUN', 'NOWHERE', 'BUVETTE']);
  assert.equal(near.found, true);
  assert.equal(near.target.id, 'AMPHI_IBN_KHALDOUN', 'the amphitheatre (70 m) before the cafeteria (177 m)');
  assert.equal(Math.round(near.distance), 70);
  assert.equal(router.strategy, before, 'the strategy given for the search only');

  access.setPlaceClosed('AMPHI_IBN_KHALDOUN', true);
  try {
    assert.equal(router.findNearest('ACCUEIL', ['BUVETTE', 'AMPHI_IBN_KHALDOUN']).target.id, 'BUVETTE', 'a closed place is skipped');
    const none = router.findNearest('ACCUEIL', ['AMPHI_IBN_KHALDOUN', 'NOWHERE']);
    assert.equal(none.found, false);
    assert.match(none.reason, /Aucun lieu accessible/);
  } finally {
    access.setPlaceClosed('AMPHI_IBN_KHALDOUN', false);
  }
  assert.equal(router.findNearest('ACCUEIL', []).found, false);
});

// ===========================================================================
// Emergency exit
// ===========================================================================

test('exits: the building\'s list, else its main entrance', () => {
  assert.deepEqual(exitPlaces(buildingMap), ['ENTREE_PRINCIPALE']);
  // A building that lists its exits (unknown ids ignored, once each)
  const listed = Object.create(buildingMap, { profile: { value: { ...buildingMap.profile, exits: ['BUVETTE', 'nowhere', 'ENTREE_PRINCIPALE', 'BUVETTE'] } } });
  assert.deepEqual(exitPlaces(listed), ['BUVETTE', 'ENTREE_PRINCIPALE']);
  // No entrance named: the places called « Entrée … »
  const unnamed = Object.create(buildingMap, { profile: { value: { ...buildingMap.profile, entrance: null } } });
  assert.ok(exitPlaces(unnamed).includes('ENTREE_PRINCIPALE'));
  assert.deepEqual(exitPlaces(null), []);
});

test('evacuation from Local B2-05 (2nd floor): the entrance, 142 m down the stairs, never the lift', () => {
  const before = router.strategy;
  const route = evacuationRoute(router, 'B2-05');
  assert.equal(route.found, true);
  assert.equal(route.target.id, 'ENTREE_PRINCIPALE');
  assert.equal(Math.round(route.distance), 142);
  assert.equal(route.steps.some((step) => step.kind === 'lift'), false, 'no lift step');
  assert.ok(route.steps.some((step) => step.kind === 'stairs'));
  assert.equal(route.strategy, new EvacuationStrategy().label);
  assert.equal(router.strategy, before, 'the router goes back to its own strategy');
  assert.equal(floorsChanged(route), 2);

  const facts = evacuationFacts(route, levelName);
  assert.deepEqual(facts, {
    t: 'emergency-route', exit: 'Entrée principale', exitId: 'ENTREE_PRINCIPALE',
    levelName: 'Rez-de-chaussée', distance: 142, floors: 2
  });
  assert.equal(evacuationText(facts), '🚨 Évacuation : Entrée principale (Rez-de-chaussée), 142 m par les escaliers (2 étages). Jamais l’ascenseur.');

  // From the walker's point (the PC walk), the same way out
  const office = buildingMap.getPlace('B2-05');
  const fromPoint = evacuationRoute(router, { level: office.level, x: office.x, y: office.y, maxSnap: 4 });
  assert.equal(fromPoint.target.id, 'ENTREE_PRINCIPALE');
  assert.ok(Math.abs(fromPoint.distance - route.distance) < 3);
});

test('evacuation: on the ground floor no stairs; without stairs in service, the standing instructions', () => {
  const ground = evacuationFacts(evacuationRoute(router, 'ACCUEIL'), levelName);
  assert.equal(ground.floors, 0);
  assert.doesNotMatch(evacuationText(ground), /escaliers/);
  assert.match(evacuationText(ground), /^🚨 Évacuation : Entrée principale \(Rez-de-chaussée\), \d+ m\. Jamais l’ascenseur\.$/);

  const stairs = buildingMap.connectors.filter((connector) => connector.kind === 'stairs').map((connector) => connector.id);
  for (const id of stairs) access.setConnectorAvailable(id, false);
  try {
    const route = evacuationRoute(router, 'B2-05');
    assert.equal(route.found, false, 'the lifts are in service, but never for an evacuation');
    const facts = evacuationFacts(route, levelName);
    assert.equal(facts.t, 'emergency-none');
    assert.match(evacuationText(facts), /^🚨 Aucune sortie trouvée d’ici \(.+\) : suivez les panneaux « Sortie » et les consignes du personnel\.$/);
  } finally {
    for (const id of stairs) access.setConnectorAvailable(id, true);
  }
  assert.deepEqual(evacuationRoute(router, null), { found: false, reason: 'position inconnue' });
  assert.equal(evacuationFacts(null, levelName).t, 'emergency-none');
});

test('navigation service: the evacuation strategy routes by the stairs where the shortest path would', () => {
  const navigation = serviceWithOwnRouter();
  navigation.setPlace('B2-05');
  navigation.selectDestination('ENTREE_PRINCIPALE');
  const changes = [];
  navigation.subscribe((change) => changes.push(change.type));
  assert.equal(navigation.setStrategy(STRATEGY.EVACUATION), true);
  assert.deepEqual(changes, [NAV_CHANGE.STRATEGY]);
  assert.equal(navigation.strategyLabel, new EvacuationStrategy().label);
  assert.equal(navigation.route.steps.some((step) => step.kind === 'lift'), false);
  // The lift-only strategy would take the lift: evacuation never does
  const lifts = new Router(buildingMap, new AvoidStairsStrategy());
  lifts.useHeuristic = true;
  assert.ok(lifts.findRoute('B2-05', 'ENTREE_PRINCIPALE').steps.some((step) => step.kind === 'lift'));
});

test('evacuate command: exit, strategy and walker position in one step, undone in one RESTORE', () => {
  const navigation = serviceWithOwnRouter();
  const history = new CommandHistory();
  history.execute(new SetStartCommand(navigation, 'ACCUEIL', 'qr'));
  history.execute(new SelectDestinationCommand(navigation, 'B2-05'));
  const trip = navigation.snapshot();
  const changes = [];
  navigation.subscribe((change) => changes.push(change.type));

  const office = buildingMap.getPlace('B2-05');
  const here = { level: office.level, x: office.x, y: office.y, name: 'Local B2-05', placeId: null };
  const exit = buildingMap.getPlace('ENTREE_PRINCIPALE');
  assert.equal(history.execute(new EvacuateCommand(navigation, { exit, strategyId: STRATEGY.EVACUATION, from: here })), true);
  assert.deepEqual(changes, [NAV_CHANGE.RESTORE], 'one notification, one route');
  assert.equal(history.undoLabel, 'Évacuation : Entrée principale');
  assert.equal(navigation.destinationId, 'ENTREE_PRINCIPALE');
  assert.equal(navigation.strategyId, STRATEGY.EVACUATION);
  assert.equal(navigation.position.source, 'ar', 'the walker\'s point, tracked by the phone');
  assert.equal(navigation.position.level, 2);
  assert.equal(Math.round(navigation.route.distance), 142);

  history.undo();
  assert.deepEqual(changes, [NAV_CHANGE.RESTORE, NAV_CHANGE.RESTORE]);
  assert.equal(navigation.destinationId, trip.destinationId);
  assert.equal(navigation.strategyId, STRATEGY.SHORTEST);
  assert.equal(navigation.position.placeId, 'ACCUEIL');
  history.redo();
  assert.equal(navigation.destinationId, 'ENTREE_PRINCIPALE');

  // Without a walker point the start stays
  const keep = new EvacuateCommand(navigation, { exit, strategyId: STRATEGY.EVACUATION });
  assert.deepEqual(keep.fields, ['destinationId', 'strategyId']);
});

// ===========================================================================
// QR cards of the route
// ===========================================================================

const accueilToOffice = new RoutePath(router.findRoute('ACCUEIL', 'B2-05'), buildingMap.floorHeight);
const cards = checkpointPlaces(buildingMap);

test('QR cards: the 15 official places of the design notebook, or the building\'s own list', () => {
  assert.equal(cards.length, 15);
  assert.ok(cards.every((place) => place.official));
  assert.ok(cards.some((place) => place.id === 'ESCALIER_B2'));
  const listed = Object.create(buildingMap, { profile: { value: { ...buildingMap.profile, qrCodes: ['BUVETTE', 'nowhere', 'BUVETTE', 'B2-05'] } } });
  assert.deepEqual(checkpointPlaces(listed).map((place) => place.id), ['BUVETTE', 'B2-05']);
  assert.deepEqual(checkpointPlaces(null), []);
});

test('next QR card: Escalier Bloc B (2) 17 m ahead of the reception, then none once passed', () => {
  const first = nextCheckpoint(accueilToOffice, 0, cards);
  assert.equal(first.place.id, 'ESCALIER_B2');
  assert.ok(Math.abs(first.ahead - 16.7) < 0.5, `ahead ${first.ahead}`);
  assert.ok(first.off < 0.5, 'on the route');
  assert.ok(Math.abs(nextCheckpoint(accueilToOffice, 10, cards).ahead - 6.7) < 0.5);
  // Under the feet (closer than 2 m) or behind: not « next »
  assert.equal(nextCheckpoint(accueilToOffice, first.ahead - CHECKPOINT_MIN_AHEAD + 0.5, cards), null);
  assert.equal(nextCheckpoint(accueilToOffice, 30, cards), null, 'no card on the upper floors');

  const facts = checkpointFacts(first);
  assert.deepEqual(facts, { name: 'Escalier Bloc B (2)', ahead: 17 });
  assert.equal(nextQrText(facts), 'Prochain QR : Escalier Bloc B (2), dans 17 m — scannez-le pour vous recaler');
  assert.equal(nextQrText(null), '');
  assert.equal(nextQrText({ name: 'X', ahead: NaN }), '');
  assert.equal(checkpointFacts(null), null);
});

test('next QR card: a card beside the route counts within 5 m, the destination\'s own card last', () => {
  const path = new RoutePath(router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN'), buildingMap.floorHeight);
  const office = nextCheckpoint(path, 0, cards);
  assert.equal(office.place.id, 'BUREAU_D_ORDRE');
  assert.ok(office.off > 4 && office.off <= CHECKPOINT_RADIUS, `off ${office.off}`);
  assert.equal(nextCheckpoint(path, 0, cards, { radius: 4 }).place.id, 'AMPHI_IBN_KHALDOUN', 'a narrower radius skips it');
  assert.equal(nextCheckpoint(path, 15, cards).place.id, 'AMPHI_IBN_KHALDOUN');
  assert.equal(nextCheckpoint(null, 0, cards), null);
  assert.equal(nextCheckpoint(path, NaN, cards), null);
});

test('next QR card: never the card the user stands at, though the route passes it again 2 m on', () => {
  const path = new RoutePath(router.findRoute('ESCALIER_B2', 'ENTREE_PRINCIPALE'), buildingMap.floorHeight);
  const fromStairs = new RoutePath(router.findRoute('ESCALIER_B2', 'B2-05'), buildingMap.floorHeight);
  const again = nextCheckpoint(fromStairs, 0, cards);
  assert.equal(again.place.id, 'ESCALIER_B2', 'without the rule: the card just scanned');
  assert.ok(again.ahead < 3);
  assert.equal(nextCheckpoint(fromStairs, 0, cards, { exclude: ['ESCALIER_B2'] }), null, 'no other card on the way up');
  const out = nextCheckpoint(path, 0, cards, { exclude: ['ESCALIER_B2'] });
  assert.equal(out.place.id, 'ACCUEIL', 'on the way out, the reception');
  assert.ok(Math.abs(out.ahead - 12.1) < 0.5, `ahead ${out.ahead}`);
});
