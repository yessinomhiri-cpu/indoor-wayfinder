/**
 * ==========================================================================
 * Module       : tests/xr-features.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.3.2
 * Description  : Node tests of xr/xr-features.mjs (WebXR feature lab):
 *                session requests (WebGPU required, the rest optional, with
 *                fallbacks), verdicts from granted features and live
 *                evidence, the text report, and the heading of a pose.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  XR_FEATURES, OPTIONAL_FEATURES, buildSessionInits, verdictOf, summarizeLab, formatLabReport, headingOf, VERDICT
} from '../xr/xr-features.mjs';

test('every request needs WebGPU; the complete one asks for every other WebXR feature', () => {
  const overlay = { id: 'overlay' };
  const image = { image: {}, widthInMeters: 0.15 };
  const inits = buildSessionInits({ overlay, trackedImage: image });
  assert.equal(inits.length, 3);
  for (const { init } of inits) {
    assert.deepEqual(init.requiredFeatures, ['webgpu']);
    assert.equal(init.domOverlay.root, overlay);
  }
  const full = inits[0].init;
  for (const id of ['hit-test', 'anchors', 'depth-sensing', 'plane-detection', 'image-tracking', 'light-estimation', 'mesh-detection', 'camera-access', 'local-floor', 'unbounded', 'dom-overlay']) {
    assert.ok(full.optionalFeatures.includes(id), id);
  }
  assert.deepEqual(full.trackedImages, [image]);
  assert.ok(full.depthSensing.usagePreference.includes('cpu-optimized'));
  // Fallbacks drop the incubation features
  assert.ok(!inits[1].init.optionalFeatures.includes('image-tracking'));
  assert.ok(inits[2].init.optionalFeatures.includes('hit-test'));
});

test('without an image repère, image tracking is not requested', () => {
  const [{ init: full }] = buildSessionInits({ overlay: null, trackedImage: null });
  assert.ok(!full.optionalFeatures.includes('image-tracking'));
  assert.equal(full.domOverlay, undefined);
  assert.equal(OPTIONAL_FEATURES.length, XR_FEATURES.length - 1);
});

test('verdicts: works, granted without results, refused (with the Chrome flag), not requested', () => {
  const plane = XR_FEATURES.find((f) => f.id === 'plane-detection');
  assert.equal(verdictOf(plane, { requested: true, granted: true, samples: 12, detail: '1 sol, 2 murs' }).status, VERDICT.OK);
  const silent = verdictOf(plane, { requested: true, granted: true, samples: 0 });
  assert.equal(silent.status, VERDICT.WARN);
  assert.match(silent.fix, /mur/);
  const refused = verdictOf(plane, { requested: true, granted: false });
  assert.equal(refused.status, VERDICT.FAIL);
  assert.match(refused.fix, /webxr-incubations/);
  assert.equal(verdictOf(plane, { requested: false }).status, VERDICT.SKIP);
});

test('summary and report count what works', () => {
  const evidence = {
    webgpu: { requested: true, granted: true, samples: 1, detail: 'couche 1080×2340' },
    'hit-test': { requested: true, granted: true, samples: 40, detail: 'sol à 1.20 m' },
    anchors: { requested: true, granted: true, samples: 0 },
    'depth-sensing': { requested: true, granted: false }
  };
  const summary = summarizeLab(evidence);
  assert.equal(summary.working, 2);
  assert.equal(summary.requested, 4);
  assert.equal(summary.granted, 3);
  const report = formatLabReport({ attempt: 'complète', fps: 30, trackedPercent: 98, referenceSpaces: ['local-floor'] }, evidence);
  assert.match(report, /\[OK\] Hit test/);
  assert.match(report, /\[NON\] Capteur de profondeur/);
  assert.match(report, /2 fonctionnent sur 4 demandées/);
});

test('heading of an XR orientation: 0° ahead, 90° after turning right', () => {
  assert.equal(Math.round(headingOf({ x: 0, y: 0, z: 0, w: 1 })), 0);
  const s = Math.SQRT1_2;
  // A right turn is a negative rotation about +Y
  assert.equal(Math.round(headingOf({ x: 0, y: -s, z: 0, w: s })), 90);
  assert.equal(Math.round(headingOf({ x: 0, y: s, z: 0, w: s })), 270);
});

test('checklist: tasks tick as the features deliver; ungranted ones are marked unavailable', async () => {
  const { labTasks } = await import('../xr/xr-features.mjs');
  const evidence = {
    'hit-test': { granted: true, samples: 5 },
    anchors: { granted: true, samples: 0 },
    'plane-detection': { granted: true, samples: 3, walls: true },
    'depth-sensing': { granted: false },
    'image-tracking': { granted: true, samples: 0 },
    'light-estimation': { granted: true, samples: 2 }
  };
  const tasks = Object.fromEntries(labTasks(evidence).map((task) => [task.id, task]));
  assert.equal(tasks.floor.done, true);
  assert.equal(tasks.anchor.done, false);
  assert.equal(tasks.wall.done, true);
  assert.equal(tasks.depth.available, false);
  assert.equal(tasks.image.available, true);
  assert.equal(tasks.image.done, false);
});
