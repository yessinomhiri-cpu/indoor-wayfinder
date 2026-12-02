/**
 * ==========================================================================
 * Module       : tests/access.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Node tests of the building access states (core/access.mjs)
 *                and their effect on the routes: entrances open / closed /
 *                following the opening hours, lifts and stairs out of
 *                service, closed places, persistence.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { AccessControl, DOOR_MODE } from '../core/access.mjs';
import { ShortestPathStrategy, AvoidStairsStrategy } from '../core/strategies.mjs';

const buildingMap = loadTestBuilding();
const mondayAt = (hours, minutes = 0) => () => new Date(2026, 10, 30, hours, minutes); // 30 Nov 2026 = Monday

/** Access state; `auto` puts every entrance on the opening hours (the profile opens them by default). */
function setup(clock = mondayAt(10), { auto = false } = {}) {
  const access = new AccessControl(buildingMap, { now: clock });
  if (auto) access.setDoorsMode(buildingMap.doors.map((door) => door.id), DOOR_MODE.AUTO);
  return { access, router: new Router(buildingMap, new ShortestPathStrategy(), access) };
}

test('entrances come from the plans: a main entrance and named entrances per wing', () => {
  const main = buildingMap.doors.find((door) => door.main);
  assert.ok(main, 'main entrance');
  assert.equal(main.id, 'PORTE_PRINCIPALE');
  assert.ok(buildingMap.doors.length > 10);
  for (const door of buildingMap.doors) {
    assert.ok(door.cells.length > 0 && door.openings.length > 0, door.id);
    assert.match(door.name, /^Entrée /);
  }
});

test('entrances are open by default (profile), whatever the time', () => {
  assert.equal(setup(mondayAt(23)).access.isDoorOpen('PORTE_PRINCIPALE'), true);
});

test('opening hours: auto doors are open in the day, closed at night and on Sunday', () => {
  assert.equal(setup(mondayAt(10)).access.isBuildingOpen(), true);
  assert.equal(setup(mondayAt(22)).access.isBuildingOpen(), false);
  assert.equal(setup(() => new Date(2026, 10, 29, 10)).access.isBuildingOpen(), false); // Sunday
  const { access } = setup(mondayAt(22), { auto: true });
  assert.equal(access.isDoorOpen('PORTE_PRINCIPALE'), false);
  access.setDoorMode('PORTE_PRINCIPALE', DOOR_MODE.OPEN);
  assert.equal(access.isDoorOpen('PORTE_PRINCIPALE'), true);
});

test('main entrance open: the route enters by it and says so', () => {
  const { router } = setup();
  const route = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN');
  assert.ok(route.found);
  assert.deepEqual(route.doors, ['PORTE_PRINCIPALE']);
  assert.ok(route.steps.some((step) => step.kind === 'door' && /Entrez par : Entrée principale/.test(step.text)));
});

test('main entrance closed: the route goes round to another entrance', () => {
  const { access, router } = setup();
  const open = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN');
  access.setDoorMode('PORTE_PRINCIPALE', DOOR_MODE.CLOSED);
  const route = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN');
  assert.ok(route.found);
  assert.ok(!route.doors.includes('PORTE_PRINCIPALE'));
  assert.ok(route.distance >= open.distance);
});

test('at night every entrance follows the hours: no way in, unless one is forced open', () => {
  const { access, router } = setup(mondayAt(22), { auto: true });
  const closed = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN');
  assert.equal(closed.found, false);
  assert.match(closed.reason, /fermé/i);
  // Inside the building, routes still work
  assert.ok(router.findRoute('ACCUEIL', 'AMPHI_IBN_KHALDOUN').found);
  access.setDoorMode('PORTE_PRINCIPALE', DOOR_MODE.OPEN);
  assert.ok(router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN').found);
});

test('simulated time of day drives the auto doors', () => {
  const { access, router } = setup(mondayAt(10), { auto: true });
  access.setSimulatedTime('21:30');
  assert.equal(router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN').found, false);
  access.setSimulatedTime(null);
  assert.ok(router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN').found);
});

test('lifts out of service: the step-free route has no way up; stairs still work', () => {
  const { access, router } = setup();
  const lifts = buildingMap.connectors.filter((c) => c.kind === 'lift');
  for (const lift of lifts) access.setConnectorAvailable(lift.id, false);
  router.setStrategy(new AvoidStairsStrategy());
  const none = router.findRoute('ACCUEIL', 'B2-05');
  assert.equal(none.found, false);
  assert.match(none.reason, /ascenseur/i);
  router.setStrategy(new ShortestPathStrategy());
  const route = router.findRoute('ACCUEIL', 'B2-05');
  assert.ok(route.found);
  assert.ok(route.steps.every((step) => step.kind !== 'lift'));
});

test('stairs out of service are avoided', () => {
  const { access, router } = setup();
  const first = router.findRoute('ACCUEIL', 'B2-05');
  const used = first.steps.filter((step) => step.kind === 'stairs').map((step) => step.connector);
  assert.ok(used.length > 0);
  for (const id of used) access.setConnectorAvailable(id, false);
  const route = router.findRoute('ACCUEIL', 'B2-05');
  assert.ok(route.found);
  for (const id of used) assert.ok(route.steps.every((step) => step.connector !== id), `${id} avoided`);
});

test('a closed place cannot be a destination', () => {
  const { access, router } = setup();
  access.setPlaceClosed('AMPHI_IBN_KHALDOUN', true);
  const route = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN');
  assert.equal(route.found, false);
  assert.match(route.reason, /fermé/);
});

test('state is saved and restored; listeners are told of every change', () => {
  const { access } = setup();
  let calls = 0;
  access.subscribe(() => { calls++; });
  access.setDoorMode('PORTE_PRINCIPALE', DOOR_MODE.CLOSED);
  access.setConnectorAvailable('ASCENSEUR_A', false);
  const saved = JSON.parse(JSON.stringify(access.toJSON()));
  const other = setup().access;
  other.restore(saved);
  assert.equal(other.isDoorOpen('PORTE_PRINCIPALE'), false);
  assert.equal(other.isConnectorAvailable('ASCENSEUR_A'), false);
  assert.equal(calls, 2);
  other.reset();
  assert.equal(other.isDoorOpen('PORTE_PRINCIPALE'), true);
});
