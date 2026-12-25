/**
 * ==========================================================================
 * Module       : tests/figure-view.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of guidance/figure-view.mjs, the figure that
 *                walks on the PC with the phone:
 *                - standOnStairs(): on every staircase of SUP'COM, up and
 *                  down, the feet are at the phone's height (15 cm) and
 *                  never jump, whatever the drift of the phone's position;
 *                - FigureCamera: always behind the figure at the same
 *                  distance, over its shoulder when there is room; a wall
 *                  between them is cut away and comes back smoothly; it
 *                  never turns faster than the eye can follow.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { climbPath, flightsOf } from '../core/stairwells.mjs';
import { standOnStairs, stepsAt, FigureCamera } from '../guidance/figure-view.mjs';

const map = loadTestBuilding();
const FRAME = 1 / 30;
const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} instead of ${expected}`);

/** The points of a polyline {x, y, h}, every 5 cm. */
function* along(points) {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.h - a.h) / 0.05));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      yield { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, h: a.h + (b.h - a.h) * t };
    }
  }
}

test('on every staircase, up and down: the feet at the phone\'s height, without a jump', () => {
  assert.ok(map.stairwells.length >= 6, `${map.stairwells.length} staircases`);
  for (const well of map.stairwells) {
    for (const up of [true, false]) {
      for (const drift of [0, 0.6]) { // metres between the phone's place and the real one
        const name = `${well.connector.id} level ${well.level} ${up ? 'up' : 'down'}, drift ${drift} m`;
        const floor = up ? well.level : well.level + 1;
        let climbing = false;
        let last = null;
        let steps = 0;
        for (const p of along(climbPath(well, up))) {
          const pose = { x: p.x + drift, y: p.y - drift, level: floor, height: well.level * map.floorHeight + p.h, climbing };
          const stand = standOnStairs(map.stairwells, pose, map.floorHeight);
          climbing = Boolean(stand);
          if (!stand) { last = null; continue; }
          steps++;
          assert.equal(stand.well, well, name);
          const above = stand.rise + (floor - well.level) * map.floorHeight;
          near(above, p.h, 0.15, `${name}: feet`);
          if (last) {
            near(above, last.above, 0.21, `${name}: at most one step at once (17 cm)`);
            // On the landing its place is the phone's, drift included; the view glides there
            assert.ok(Math.hypot(stand.x - last.x, stand.y - last.y) < 0.4 + drift, `${name}: ${Math.hypot(stand.x - last.x, stand.y - last.y)} m at once`);
          }
          last = { x: stand.x, y: stand.y, above };
        }
        assert.ok(steps > 60, `${name}: seen on ${steps} points only`);
        assert.equal(climbing, false, `${name}: off the stairs at the end`);
      }
    }
  }
});

test('on a floor: not on the stairs, even beside them, until the phone really climbs', () => {
  const [well] = map.stairwells;
  const [foot] = climbPath(well, true);
  const at = (rise, options = {}) => standOnStairs(map.stairwells, { x: foot.x, y: foot.y, level: well.level, height: well.level * map.floorHeight + rise, ...options }, map.floorHeight);
  assert.equal(at(0), null);
  assert.equal(at(0.2), null, 'a phone raised, a step of the tracking');
  assert.ok(at(0.3), 'the second step');
  assert.ok(at(0.2, { climbing: true }), 'still on it on the way down');
  assert.equal(at(0.05, { climbing: true }), null);
  assert.equal(standOnStairs(map.stairwells, { x: foot.x, y: foot.y, level: well.level, height: NaN }, map.floorHeight), null, 'a pose without a height');
  // Far from any staircase: a height between two floors shows nothing more than the floor
  assert.equal(at(1.8, { x: foot.x + 400 }), null);
  // Clearly between two floors a few metres beside the plan's staircase: that one
  const aside = { x: foot.x - well.axis[0] * 2, y: foot.y - well.axis[1] * 2 };
  assert.equal(at(1.2, aside).well, well);
  assert.equal(at(0.4, aside), null, 'near the floor, it is a floor');
});

test('steps under a point: the flights and the landing, nothing beside them', () => {
  const well = map.stairwells.find((candidate) => candidate.u);
  const { flights, landing } = flightsOf(well);
  for (const { from, to, h0, h1 } of flights) {
    const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    near(stepsAt(well, ...middle)[0], (h0 + h1) / 2, 0.1, 'half-way up a flight');
  }
  const centre = [(landing.from[0] + landing.to[0]) / 2, (landing.from[1] + landing.to[1]) / 2];
  assert.ok(stepsAt(well, ...centre).includes(landing.h));
  assert.deepEqual(stepsAt(well, well.centre[0] + 50, well.centre[1]), []);
});

// ===========================================================================
// The camera
// ===========================================================================

const FIGURE = Object.freeze({ x: 0, y: 0, yaw: 0, base: 0.15, level: 0, delta: FRAME });
const settle = (camera, figure, frames = 90) => { let view; for (let i = 0; i < frames; i++) view = camera.update(figure); return view; };
const plain = ({ eye, yaw, near: cut }) => [eye.x, eye.y, eye.h, yaw, cut].map((value) => Math.round(value * 100) / 100 + 0);

test('the camera: behind the figure, above it, over its right shoulder when there is room', () => {
  const camera = new FigureCamera({ floorHeight: 3.6 });
  assert.deepEqual(plain(camera.update({ ...FIGURE, snap: true })), [0.7, -3.4, 2.45, 0, 0.08], 'facing north, seen from the south');
  assert.deepEqual(plain(camera.update({ ...FIGURE, yaw: -Math.PI / 2, snap: true })), [-3.4, -0.7, 2.45, -1.57, 0.08], 'facing east, seen from the west');
  // A corridor: a wall 60 cm to the right — straight behind, and nothing cut
  const corridor = new FigureCamera({ floorHeight: 3.6 });
  assert.deepEqual(plain(corridor.update({ ...FIGURE, snap: true, blocked: (x) => Math.abs(x) > 0.6 })), [0, -3.4, 2.45, 0, 0.08]);
});

test('a wall behind the figure: cut at once, back smoothly; the figure itself never cut', () => {
  const camera = new FigureCamera({ floorHeight: 3.6 });
  settle(camera, FIGURE);
  const wall = (behind) => ({ ...FIGURE, blocked: (x, y) => y < -behind && y > -behind - 0.2 });
  const cut = camera.update(wall(1.2)).near;
  assert.ok(cut > 3.4 - 1.35 && cut < 3.4 - 1, `the wall 1.2 m behind is cut: ${cut}`);
  const tight = camera.update(wall(0.1)).near;
  assert.ok(tight <= 3.4 - 0.25 && tight > cut, `against a wall, the figure stays whole: ${tight}`);
  // The wall is gone (the figure walked on): the view opens over a few frames
  const after = camera.update(FIGURE).near;
  assert.ok(after < tight && after > 1, `not all at once: ${after}`);
  near(settle(camera, FIGURE).near, 0.08, 0.02, 'then nothing is cut');
});

test('between two floors: the slab above, the ceiling and the steps are cut, not the figure', () => {
  const well = map.stairwells.find((candidate) => candidate.u);
  const camera = new FigureCamera(map);
  let climbing = false;
  let seen = 0;
  for (const p of along(climbPath(well, true))) {
    const stand = standOnStairs(map.stairwells, { x: p.x, y: p.y, level: well.level, height: well.level * map.floorHeight + p.h, climbing }, map.floorHeight);
    climbing = Boolean(stand);
    const { x, y } = stand || p;
    const { eye, near: cut } = camera.update({ x, y, yaw: 0, base: well.level * map.floorHeight + 0.15 + p.h, level: well.level, stairs: stand, delta: FRAME });
    assert.ok(cut <= 3.4 - 0.25 + 1e-9, `the figure is cut: ${cut}`);
    const flat = Math.hypot(eye.x - x, eye.y - y);
    assert.ok(flat > 3 && flat < 3.8, `always as far behind: ${flat}`);
    seen++;
  }
  assert.ok(seen > 100);
});

test('it turns with the figure, never faster than the eye follows; the shortest way round', () => {
  const camera = new FigureCamera({ floorHeight: 3.6 });
  camera.update({ ...FIGURE, yaw: 3, snap: true });
  let yaw = 3;
  for (let i = 0; i < 90; i++) {
    const view = camera.update({ ...FIGURE, yaw: -3 }); // half a turn away the long way, 0.28 rad the short one
    assert.ok(view.yaw >= yaw - 1e-9 && view.yaw - yaw <= 2.4 * FRAME + 1e-9, `from ${yaw} to ${view.yaw}`);
    yaw = view.yaw;
  }
  near(yaw, 2 * Math.PI - 3, 0.02, 'facing the same way');
});

test('on a flight, it looks along it, up or down as the user does; reset() draws back from the eyes', () => {
  const well = map.stairwells.find((candidate) => candidate.u);
  const { flights } = flightsOf(well);
  const middle = { x: (flights[0].from[0] + flights[0].to[0]) / 2, y: (flights[0].from[1] + flights[0].to[1]) / 2 };
  const uphill = -Math.atan2(well.axis[0], well.axis[1]);
  const stairs = { ...middle, rise: 0.9, well };
  const facing = (yaw) => new FigureCamera(map).update({ ...FIGURE, ...middle, yaw, stairs, level: well.level, snap: true }).yaw;
  const same = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-9;
  assert.ok(same(facing(uphill + 0.6), uphill), 'looking a little aside on the way up');
  assert.ok(same(facing(uphill + Math.PI - 0.6), uphill + Math.PI), 'on the way down');

  const camera = new FigureCamera({ floorHeight: 3.6 });
  camera.reset({ back: 0.6 });
  const first = -camera.update(FIGURE).eye.y;
  assert.ok(first > 0.6 && first < 1, `starts near the eyes: ${first}`);
  near(-settle(camera, FIGURE).eye.y, 3.4, 0.05, 'and draws back');
});
