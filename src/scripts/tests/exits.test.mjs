/**
 * ==========================================================================
 * Module       : tests/exits.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of the ways out of a building (Sprint 11):
 *                - the open air around it (BuildingMap.openAir, openAirOf):
 *                  an inner courtyard closed by the building is not;
 *                - its exits (BuildingMap.exits, doorwayExits): one per
 *                  doorway joining the inside to the open air, routable by
 *                  id like a place (getPlace / getExit);
 *                - the door steps of a route in their place (placeDoorSteps).
 *                On a small drawn grid, then on the real SUP'COM building.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { openAirOf, doorwayExits, OPEN_AIR_SHARE, EXIT_DEPTH } from '../core/building.mjs';
import { placeDoorSteps } from '../core/route-steps.mjs';

// ===========================================================================
// A small drawn grid (1 m cells): building, door to the street, courtyard
// ===========================================================================

/*
 * ':' open air (8), '~' outdoor cells of the courtyard (8), '.' inside (4),
 * 'D' / 'C' / 'G' door cells (inside cells, 3), '#' wall (0). Row 0 is the
 * bottom of the plan (y grows upwards).
 */
const DRAWING = [
  '##############', // y = 0
  '#............#',
  '#..####......#',
  '#..#~~C......#', // C: a door onto the courtyard
  '#..#~~#......#',
  '#..####......#',
  '#............#',
  '#####DD#######', // D: the door to the street
  '::::::::::#:::',
  '::::::::::G:::'  // G: a gate between two outdoor areas
];
const WIDTH = DRAWING[0].length;
const HEIGHT = DRAWING.length;
const VALUE = { ':': 8, '~': 8, '.': 4, D: 3, C: 3, G: 3, '#': 0 };
const cells = new Uint8Array(WIDTH * HEIGHT);
const marks = new Map();
DRAWING.forEach((row, y) => [...row].forEach((mark, x) => {
  cells[y * WIDTH + x] = VALUE[mark];
  if (!marks.has(mark)) marks.set(mark, new Set());
  marks.get(mark).add(y * WIDTH + x);
}));
const tiny = {
  width: WIDTH,
  height: HEIGHT,
  res: 1,
  cellCentre(index) {
    const cx = index % WIDTH;
    return [cx + 0.5, (index - cx) / WIDTH + 0.5];
  },
  cellIndex(x, y) {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    return cx < 0 || cy < 0 || cx >= WIDTH || cy >= HEIGHT ? -1 : cy * WIDTH + cx;
  }
};
const cellAt = (x, y) => y * WIDTH + x;

test('open air: the large outdoor areas, not the courtyard closed by the building', () => {
  const open = openAirOf(cells, WIDTH, HEIGHT);
  assert.equal(open[cellAt(0, 8)], 1, 'the street');
  assert.equal(open[cellAt(12, 9)], 1, 'past the gate: 6 cells, at least a quarter of the street (19)');
  assert.equal(open[cellAt(4, 3)], 0, 'the courtyard: 4 cells');
  assert.equal(open[cellAt(1, 1)], 0, 'inside');
  assert.equal(open[cellAt(10, 8)], 0, 'a wall');
  assert.ok(OPEN_AIR_SHARE > 0 && OPEN_AIR_SHARE < 1);
  assert.equal(openAirOf(new Uint8Array(12).fill(4), 4, 3), null, 'no outdoor cell, no open air');
});

test('exits: the street door is one, the courtyard door and the gate are not', () => {
  const open = openAirOf(cells, WIDTH, HEIGHT);
  const street = doorwayExits(tiny, cells, open, marks.get('D'));
  assert.equal(street.length, 1);
  const [exit] = street;
  assert.equal(exit.y, 9.5, `EXIT_DEPTH (${EXIT_DEPTH} m) past the doorway, as far as the open air goes`);
  assert.ok(exit.x === 5.5 || exit.x === 6.5, `in front of the door: ${exit.x}`);
  assert.equal(open[tiny.cellIndex(exit.x, exit.y)], 1);
  assert.deepEqual(doorwayExits(tiny, cells, open, marks.get('C')), [], 'onto the courtyard');
  assert.deepEqual(doorwayExits(tiny, cells, open, marks.get('G')), [], 'outdoor areas on both sides');
  assert.deepEqual(doorwayExits(tiny, cells, open, new Set()), []);
});

test('exits: a door with two doorways has two ways out', () => {
  const two = new Set([...marks.get('D')]);
  const wide = cells.slice();
  // A second doorway further along the same wall
  wide[cellAt(10, 7)] = 3;
  two.add(cellAt(10, 7));
  const exits = doorwayExits(tiny, wide, openAirOf(wide, WIDTH, HEIGHT), two);
  assert.equal(exits.length, 2);
  assert.ok(exits[0].x < exits[1].x, 'in the order of their first cell');
});

// ===========================================================================
// The door steps in their place
// ===========================================================================

const door = (id) => ({ id, name: `Porte ${id}` });

/** Steps of a route: out along y = 0, up x = 10, stairs, then along y = 10 upstairs. */
function stepsOfRoute() {
  return [
    { kind: 'start', text: 'Départ', level: 0 },
    { kind: 'walk', text: 'w1', level: 0, start: [0, 0], end: [10, 0] },
    { kind: 'walk', text: 'w2', level: 0, start: [10, 0], end: [10, 10] },
    { kind: 'stairs', text: 'escalier', level: 0, toLevel: 1 },
    { kind: 'walk', text: 'w3', level: 1, start: [10, 10], end: [0, 10] },
    { kind: 'arrive', text: 'Arrivée', level: 1 }
  ];
}

test('door steps: where the door is crossed along the walking steps', () => {
  const steps = placeDoorSteps(stepsOfRoute(), [
    { door: door('A'), level: 0, entering: true, x: 1, y: 0 },   // start of w1: before it
    { door: door('B'), level: 0, entering: false, x: 10, y: 9 }  // end of w2: after it
  ]);
  assert.deepEqual(steps.map((step) => step.text), ['Départ', 'Entrez par : Porte A', 'w1', 'w2', 'Sortez par : Porte B', 'escalier', 'w3', 'Arrivée']);
  assert.deepEqual(steps[1], { kind: 'door', text: 'Entrez par : Porte A', level: 0, door: 'A' });
});

test('door steps: two doors at one place keep the route order; no walk on their floor: after the start or before the arrival', () => {
  const together = placeDoorSteps(stepsOfRoute(), [
    { door: door('A'), level: 0, entering: false, x: 9.8, y: 0 },
    { door: door('B'), level: 0, entering: true, x: 9.9, y: 0 }
  ]);
  assert.deepEqual(together.map((step) => step.text).slice(1, 5), ['w1', 'Sortez par : Porte A', 'Entrez par : Porte B', 'w2']);
  const elsewhere = placeDoorSteps(stepsOfRoute(), [
    { door: door('A'), level: 3, entering: true, x: 0, y: 0 },
    { door: door('B'), level: 3, entering: false, x: 0, y: 0 }
  ]);
  assert.equal(elsewhere[1].text, 'Entrez par : Porte A');
  assert.equal(elsewhere.at(-2).text, 'Sortez par : Porte B');
  assert.deepEqual(placeDoorSteps([], []), []);
});

// ===========================================================================
// The real building
// ===========================================================================

const buildingMap = loadTestBuilding();

test('SUP\'COM: the open air around the building, the inner courtyards apart', () => {
  assert.equal(buildingMap.groundLevel, 0);
  const open = buildingMap.openAir(0);
  assert.ok(open);
  assert.equal(buildingMap.openAir(1), null, 'no way out upstairs');
  assert.equal(buildingMap.openAir(0), open, 'found once');
  assert.equal(buildingMap.isOpenAir(0, 0.13, 0.38), true, 'the forecourt of the main entrance');
  assert.equal(buildingMap.isOpenAir(0, 16.13, -1.12), false, 'the reception');
  assert.equal(buildingMap.isOpenAir(2, 0.13, 0.38), false);
});

test('SUP\'COM: the exits, routable like places', () => {
  const exits = buildingMap.exits;
  assert.ok(exits.length >= 40, `${exits.length} exits`);
  assert.equal(buildingMap.exits, exits, 'found once');
  const doors = new Set(exits.map((exit) => exit.door));
  assert.ok(doors.size >= 30 && doors.size < buildingMap.doors.length, `${doors.size} doors lead outside`);
  for (const id of ['PORTE_A_16', 'PORTE_B_13', 'PORTE_A_12']) assert.ok(!doors.has(id), `${id} opens onto an inner courtyard`);
  for (const exit of exits) {
    assert.equal(exit.kind, 'exit');
    assert.equal(exit.level, 0);
    assert.equal(exit.name, buildingMap.getDoor(exit.door).name);
    assert.ok(buildingMap.isOpenAir(0, exit.x, exit.y), exit.id);
    assert.equal(buildingMap.getPlace(exit.id), exit, `getPlace(${exit.id})`);
  }
  assert.equal(buildingMap.getPlace('porte_b_6'), buildingMap.getExit('PORTE_B_6'), 'any case');
  assert.equal(buildingMap.getExit('PORTE_B_6/9'), null);
  assert.equal(buildingMap.getExit('NOT_A_DOOR'), null);
  assert.equal(buildingMap.getExit(''), null);
  assert.notEqual(buildingMap.getPlace('ACCUEIL').kind, 'exit', 'places first');
  assert.ok(!buildingMap.getPlaces().some((place) => place.kind === 'exit'), 'exits are not in the place lists');
});
