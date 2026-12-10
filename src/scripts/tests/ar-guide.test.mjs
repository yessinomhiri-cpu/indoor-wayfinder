/**
 * ==========================================================================
 * Module       : tests/ar-guide.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.6.0
 * Description  : Node tests of the guidance arrow shared by the phone and
 *                the PC (guidance/ar-guide.mjs): steps reached, the point
 *                the arrow aims at, the plan → phone AR conversion and the
 *                phone's drawing for one frame.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { RoutePath } from '../guidance/route-path.mjs';
import { PhoneCalibration } from '../guidance/phone-pose.mjs';
import {
  GUIDE, guideSteps, stepsOf, stepProgress, routeAhead, lookAhead, arrowPose,
  phoneGuide, guideInstances, ARROW_MESH, CHEVRON_MESH
} from '../guidance/ar-guide.mjs';

// 10 m north, then 8 m east: one right turn, then the arrival
const L_ROUTE = { found: true, distance: 18, legs: [{ level: 2, points: [[0, 0], [0, 10], [8, 10]] }] };
const close = (a, b, tolerance = 1e-6) => Math.abs(a - b) < tolerance;

test('steps: the bend is a right turn, then the arrival; reached as the walker passes', () => {
  const path = new RoutePath(L_ROUTE, 4);
  const steps = guideSteps(path);
  assert.deepEqual(steps.map((step) => step.kind), ['right', 'arrive']);
  assert.ok(close(steps[0].s, 10));
  assert.equal(stepsOf(path), stepsOf(path));  // computed once per path
  assert.deepEqual([stepProgress(steps, 5).done, stepProgress(steps, 5).next.kind, stepProgress(steps, 5).toNext], [0, 'right', 5]);
  assert.equal(stepProgress(steps, 9.5).done, 1);           // 0.8 m before the corner
  assert.equal(stepProgress(steps, 18).done, 1);            // at the end, not yet « arrived »
  assert.equal(stepProgress(steps, 18, true).done, 2);
});

test('route ahead and the point the arrow aims at', () => {
  const path = new RoutePath(L_ROUTE, 4);
  const ahead = routeAhead(path, 4);
  assert.equal(ahead.length, GUIDE.AHEAD + 1);
  assert.deepEqual(ahead[0], [0, 4]);
  assert.deepEqual(ahead[ahead.length - 1], [6, 10]);       // round the corner
  const target = lookAhead([[0, 0], [0, 10], [8, 10]], [0.3, 9], 2.5);
  assert.ok(close(target[0], 1.5) && close(target[1], 10)); // past the corner, along the next corridor
  assert.deepEqual(lookAhead([[0, 0], [0, 2]], [0, 1.5], 5), [0, 2]);
});

test('arrow: in front of the eyes, toward the route; behind means turn round', () => {
  const ahead = arrowPose([0, 0], 0, [0, 5]);
  assert.ok(close(ahead.at[0], 0) && close(ahead.at[1], GUIDE.ARROW_AHEAD));
  assert.ok(close(ahead.bearing, 0) && close(ahead.turn, 0));
  const right = arrowPose([0, 0], 0, [5, 1.4]);
  assert.ok(close(right.turn, 90));
  assert.ok(Math.abs(arrowPose([0, 0], 0, [0, -5]).turn) > GUIDE.BACK_TURN);
  // The destination 1 m ahead, slightly left: still « ahead », not « behind »
  assert.ok(Math.abs(arrowPose([0, 0], 0, [-0.3, 1]).turn) < 30);
});

test('plan → phone AR ground: the inverse of the phone → plan calibration', () => {
  const calibration = new PhoneCalibration({ x: 12, y: -4, level: 2 }, 4);
  const q = [0, Math.sin(0.35), 0, Math.cos(0.35)];
  calibration.calibrate({ p: [0.4, 1.4, -0.2], q }, null, 130);
  for (const p of [[0.4, 1.4, -0.2], [3, 1.3, -5], [-2.5, 1.5, 4]]) {
    const plan = calibration.toBuilding({ p, q });
    const [gx, gy] = calibration.toArGround(plan.x, plan.y);
    assert.ok(close(gx, p[0]) && close(gy, -p[2]), `${gx},${gy} for ${p}`);
  }
});

test('phone frame: route chevrons on the floor, arrow ahead, pin at the destination', () => {
  const path = new RoutePath(L_ROUTE, 4);
  // Phone calibrated at the start, facing the route (north = ahead = −z)
  const calibration = new PhoneCalibration({ x: 0, y: 0, level: 2 }, 4);
  calibration.calibrate({ p: [0, 1.4, 0], q: [0, 0, 0, 1] }, null, 0);
  const guide = phoneGuide(calibration, path, 3, false);
  assert.deepEqual(guide.path[0], [0, 3]);
  assert.deepEqual(guide.goal, [8, 10]);
  assert.deepEqual(guide.step, { done: 0, total: 2, next: 'right', toNext: 7 });
  // Started right at the bend (a doorway): that turn is not a step to reach
  assert.deepEqual(phoneGuide(calibration, path, 9.6, false, 9.4).step, { done: 0, total: 1, next: 'arrive', toNext: 8 });
  const frame = guideInstances({ eye: [0, 1.4, -3], heading: 0, floorY: 0, guide });
  const arrow = frame.find((item) => item.mesh === 'arrow' && item.pitch === 0);
  assert.ok(close(arrow.x, 0) && close(arrow.z, -3 - GUIDE.ARROW_AHEAD) && close(arrow.y, 1.4 - GUIDE.ARROW_DROP));
  assert.ok(close(arrow.yaw, 0, 1e-9));
  assert.ok(frame.filter((item) => item.mesh === 'chevron').every((item) => item.y === 0.02));
  assert.ok(frame.some((item) => item.mesh === 'arrow' && item.pitch < 0));   // the pin
  // Facing back: the arrow turns orange (« faites demi-tour »)
  const back = guideInstances({ eye: [0, 1.4, -3], heading: 180, floorY: 0, guide }).find((item) => item.mesh === 'arrow' && item.pitch === 0);
  assert.ok(back.color[0] > 0.9 && back.color[2] < 0.3);
  // Arrived: no arrow ahead, a bigger pin
  const done = guideInstances({ eye: [8, 1.4, -10], heading: 90, floorY: 0, guide: { ...guide, arrived: true } });
  assert.ok(!done.some((item) => item.mesh === 'arrow' && item.pitch === 0));
});

test('real route A2-05 → A2-20: ordered steps ending with the arrival; sound meshes', () => {
  const buildingMap = loadTestBuilding();
  const route = new Router(buildingMap).findRoute('A2-05', 'A2-20');
  const path = new RoutePath(route, buildingMap.floorHeight);
  const steps = guideSteps(path);
  assert.equal(steps[steps.length - 1].kind, 'arrive');
  assert.ok(steps.length >= 2 && steps.length < 12, `${steps.length} steps`);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].s >= steps[i - 1].s);
  for (const mesh of [ARROW_MESH, CHEVRON_MESH]) {
    assert.equal(mesh.vertices.length % 4, 0);
    assert.ok(Math.max(...mesh.indices) < mesh.vertices.length / 4);
  }
});
