/**
 * ==========================================================================
 * Module       : tests/evacuation.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-15
 * Version      : 5.0.0 (Sprint 11: the next QR card in walking metres; the exits are the doorways onto the open air, found in one Dijkstra; open from inside after hours; already outside)
 * Description  : Node tests, on the real SUP'COM building, of what the
 *                linked phone asks in Sprint 10 and the main page in
 *                Sprint 11:
 *                - the emergency exit (core/evacuation.mjs): the nearest
 *                  doorway onto the open air by the stairs, never the lift
 *                  (EvacuationStrategy), in one search (Router.findNearest),
 *                  the doors open from inside after hours, the evacuation
 *                  command and its undo;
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
import { exitPlaces, evacuationRoute, evacuationFacts, evacuationText, floorsChanged, isOutside, OUTSIDE_TEXT } from '../core/evacuation.mjs';
import { AccessControl as Access, DOOR_MODE } from '../core/access.mjs';
import {
  checkpointPlaces, checkpointsAlong, nextCheckpoint, checkpointFacts, nextQrText, CHECKPOINT_RADIUS, CHECKPOINT_MIN_AHEAD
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

test('findNearest: one search gives the same route as findRoute to the place it picks', () => {
  const near = router.findNearest('ACCUEIL', ['BUVETTE', 'AMPHI_IBN_KHALDOUN', 'AMPHI_IBN_ROCHD']);
  const direct = router.findRoute('ACCUEIL', near.target.id);
  assert.ok(Math.abs(near.cost - direct.cost) < 0.05, `${near.cost} vs ${direct.cost}`);
  assert.equal(near.algorithm, 'Dijkstra', 'several goals: Dijkstra (A* needs one goal)');
  assert.equal(near.to.place, near.target);
  // Already on one of the places
  const there = router.findNearest('AMPHI_IBN_KHALDOUN', ['BUVETTE', 'AMPHI_IBN_KHALDOUN']);
  assert.equal(there.target.id, 'AMPHI_IBN_KHALDOUN');
  assert.equal(there.distance, 0);
  assert.equal(router.findNearest({ level: 9, x: 0, y: 0 }, ['BUVETTE', 'AMPHI_IBN_KHALDOUN']).found, false, 'unknown start');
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

test('exits: every doorway onto the open air, else the building\'s list, else its main entrance', () => {
  const ids = exitPlaces(buildingMap);
  assert.equal(ids.length, buildingMap.exits.length);
  assert.ok(ids.length >= 40, `${ids.length} exits`);
  for (const id of ids) {
    const exit = buildingMap.getPlace(id);
    assert.equal(exit.kind, 'exit', id);
    assert.ok(isOutside(buildingMap, id), `${id} lies in the open air`);
  }
  // A door listed by the building stands for all its doorways; places too
  const listed = Object.create(buildingMap, { profile: { value: { ...buildingMap.profile, exits: ['BUVETTE', 'nowhere', 'PORTE_A_1', 'BUVETTE'] } } });
  assert.deepEqual(exitPlaces(listed), ['BUVETTE', 'PORTE_A_1', 'PORTE_A_1/2', 'PORTE_A_1/3']);
  // A plan without exits: the main entrance, else the places called « Entrée … »
  const closedIn = Object.create(buildingMap, { exits: { value: [] } });
  assert.deepEqual(exitPlaces(closedIn), ['ENTREE_PRINCIPALE']);
  const unnamed = Object.create(buildingMap, { exits: { value: [] }, profile: { value: { ...buildingMap.profile, entrance: null } } });
  assert.ok(exitPlaces(unnamed).includes('ENTREE_PRINCIPALE'));
  assert.deepEqual(exitPlaces(null), []);
});

test('evacuation from Local B2-05 (2nd floor): Bloc B door 6, 48 m down the stairs, never the lift', () => {
  const before = router.strategy;
  const route = evacuationRoute(router, 'B2-05');
  assert.equal(route.found, true);
  assert.equal(route.target.id, 'PORTE_B_6');
  assert.equal(route.target.kind, 'exit');
  assert.equal(Math.round(route.distance), 48);
  assert.equal(route.steps.some((step) => step.kind === 'lift'), false, 'no lift step');
  assert.equal(route.strategy, new EvacuationStrategy().label);
  assert.equal(router.strategy, before, 'the router goes back to its own strategy');
  assert.equal(floorsChanged(route), 2);
  assert.deepEqual(route.doors, ['PORTE_B_6']);
  // Down the stairs first, out of the door last, then outside
  const kinds = route.steps.map((step) => step.kind);
  assert.equal(kinds[0], 'start');
  assert.ok(kinds.indexOf('stairs') < kinds.indexOf('door'), kinds.join(' '));
  assert.deepEqual(kinds.slice(-2), ['door', 'arrive']);
  assert.equal(route.steps.at(-2).text, 'Sortez par : Entrée Bloc B (nord-est) 6');
  assert.equal(route.steps.at(-1).text, 'Arrivée : à l’extérieur, Entrée Bloc B (nord-est) 6');

  // Much nearer than the main entrance, which was the only exit before
  const evacuation = new Router(buildingMap, new EvacuationStrategy(), access);
  evacuation.useHeuristic = true;
  assert.ok(evacuation.findRoute('B2-05', 'ENTREE_PRINCIPALE').distance > 2 * route.distance);
  // The navigation draws the same route to the exit (findRoute by its id)
  assert.ok(Math.abs(evacuation.findRoute('B2-05', route.target.id).cost - route.cost) < 0.05);

  const facts = evacuationFacts(route, levelName);
  assert.deepEqual(facts, {
    t: 'emergency-route', exit: 'Entrée Bloc B (nord-est) 6', exitId: 'PORTE_B_6',
    levelName: 'Rez-de-chaussée', distance: 48, floors: 2
  });
  assert.equal(evacuationText(facts), '🚨 Évacuation : sortez par Entrée Bloc B (nord-est) 6 (Rez-de-chaussée), 48 m par les escaliers (2 étages). Jamais l’ascenseur.');

  // From the walker's point (the PC walk), the same way out
  const office = buildingMap.getPlace('B2-05');
  const fromPoint = evacuationRoute(router, { level: office.level, x: office.x, y: office.y, maxSnap: 4 });
  assert.equal(fromPoint.target.id, 'PORTE_B_6');
  assert.ok(Math.abs(fromPoint.distance - route.distance) < 3);
});

test('evacuation: on the ground floor no stairs; without stairs in service, the standing instructions', () => {
  const ground = evacuationFacts(evacuationRoute(router, 'ACCUEIL'), levelName);
  assert.equal(ground.floors, 0);
  assert.equal(ground.exitId, 'PORTE_B_1', 'the reception is beside the Bloc B door');
  assert.doesNotMatch(evacuationText(ground), /escaliers/);
  assert.equal(evacuationText(ground), '🚨 Évacuation : sortez par Entrée Bloc B (nord-est) (Rez-de-chaussée), 4 m. Jamais l’ascenseur.');
  // The door step where the door is: between the walk to it and the walk out
  const nearStairs = evacuationRoute(router, 'ESCALIER_A');
  assert.deepEqual(nearStairs.steps.map((step) => step.kind), ['start', 'walk', 'door', 'walk', 'arrive']);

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

test('evacuation: already outside, no route round the building', () => {
  // The main entrance place is in the forecourt, in the open air
  const outside = evacuationRoute(router, 'ENTREE_PRINCIPALE');
  assert.equal(outside.found, true);
  assert.equal(outside.outside, true);
  assert.equal(outside.target, null);
  const facts = evacuationFacts(outside, levelName);
  assert.deepEqual(facts, { t: 'emergency-route', exit: '', exitId: null, levelName: '', distance: 0, floors: 0, outside: true });
  assert.equal(evacuationText(facts), `🚨 ${OUTSIDE_TEXT}`);
  // The cafeteria has no doorway on the plan: its nearest connected point is outside
  const kiosk = evacuationFacts(evacuationRoute(router, 'BUVETTE'), levelName);
  assert.equal(kiosk.outside, true);
  assert.ok(kiosk.distance > 0 && kiosk.distance < 15, `${kiosk.distance} m`);
  assert.match(evacuationText(kiosk), /^🚨 Sortez à l’air libre \(≈ \d+ m, porte absente du plan\), puis éloignez-vous du bâtiment/);
  // Inside, an inner courtyard is not outside
  assert.equal(isOutside(buildingMap, 'ACCUEIL'), false);
  assert.equal(isOutside(buildingMap, null), false);
  assert.equal(isOutside(buildingMap, { level: 0, x: NaN, y: 0 }), false);
});

test('evacuation after hours: the doors on the opening hours open from inside, a door set closed stays shut', () => {
  const night = new Access(buildingMap, { now: () => new Date(2026, 10, 30, 22, 0) }); // a Monday, 22:00
  night.setDoorsMode(buildingMap.doors.map((door) => door.id), DOOR_MODE.AUTO);
  assert.equal(night.isBuildingOpen(), false);
  assert.equal(night.isDoorOpen('PORTE_B_1'), false);
  assert.equal(night.isDoorOpen('PORTE_B_1', { emergency: true }), true);
  assert.ok(night.blockedCells(0), 'every entrance shut at night');
  assert.equal(night.blockedCells(0, { emergency: true }), null, 'none shut for an evacuation');
  assert.equal(night.summary({ emergency: true }).closedDoors.length, 0);

  const nightRouter = new Router(buildingMap, new ShortestPathStrategy(), night);
  nightRouter.useHeuristic = true;
  const walk = nightRouter.findRoute('ACCUEIL', 'PORTE_B_1');
  assert.equal(walk.found, false, 'no way out at night for a normal route');
  assert.match(walk.reason, /Bâtiment fermé/);
  const out = evacuationRoute(nightRouter, 'ACCUEIL');
  assert.equal(out.target.id, 'PORTE_B_1', 'the evacuation still goes out by the nearest door');
  assert.equal(nightRouter.strategy.label, new ShortestPathStrategy().label, 'and leaves the strategy as it was');

  // Set closed (works): the next door
  night.setDoorMode('PORTE_B_1', DOOR_MODE.CLOSED);
  assert.ok(night.blockedCells(0, { emergency: true })[buildingMap.getDoor('PORTE_B_1').cells[0]]);
  const round = evacuationRoute(nightRouter, 'ACCUEIL');
  assert.equal(round.found, true);
  assert.notEqual(round.target.door, 'PORTE_B_1');
  assert.ok(round.distance > out.distance);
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

test('next QR card: Escalier Bloc B (2) 14 m ahead of the reception, then none once passed', () => {
  const first = nextCheckpoint(accueilToOffice, 0, cards);
  assert.equal(first.place.id, 'ESCALIER_B2');
  // Walking metres, as the route's 98 m count them: the card is at the foot
  // of the stairs, where the ground-floor leg ends (14.2 m)
  assert.ok(Math.abs(first.ahead - 14.2) < 0.5, `ahead ${first.ahead}`);
  assert.ok(first.off < 0.5, 'on the route');
  assert.ok(Math.abs(nextCheckpoint(accueilToOffice, 10, cards).ahead - 4.2) < 0.5);
  // Under the feet (closer than 2 m along the route) or behind: not « next »
  const at = checkpointsAlong(accueilToOffice, cards).find((card) => card.place.id === 'ESCALIER_B2').s;
  assert.equal(nextCheckpoint(accueilToOffice, at - CHECKPOINT_MIN_AHEAD + 0.5, cards), null);
  assert.equal(nextCheckpoint(accueilToOffice, 30, cards), null, 'no card on the upper floors');

  const facts = checkpointFacts(first);
  assert.deepEqual(facts, { name: 'Escalier Bloc B (2)', ahead: 14 });
  assert.equal(nextQrText(facts), 'Prochain QR : Escalier Bloc B (2), dans 14 m — scannez-le pour vous recaler');
  assert.equal(nextQrText(facts, { hint: false }), 'Prochain QR : Escalier Bloc B (2), dans 14 m', 'the route card keeps it short');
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
