/**
 * ==========================================================================
 * Module       : tests/haptics.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of sensors/haptics.mjs with a fake navigator:
 *                no vibration before the first tap (Chrome refuses and logs
 *                an error), the named patterns reach navigator.vibrate(),
 *                failures are swallowed, and every pattern is short.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { vibrate, stopVibration, canVibrate, HAPTIC } from '../sensors/haptics.mjs';

/** navigator stand-in recording the patterns. */
function fakeNavigator({ active = true, throws = false } = {}) {
  const calls = [];
  return {
    calls,
    userActivation: { hasBeenActive: active, isActive: active },
    vibrate(pattern) {
      if (throws) throw new Error('blocked');
      calls.push(pattern);
      return true;
    }
  };
}

test('haptics: a named pattern reaches navigator.vibrate after the first tap', () => {
  const navigator = fakeNavigator();
  assert.equal(canVibrate(navigator), true);
  assert.equal(vibrate(HAPTIC.SCAN, { navigator }), true);
  assert.deepEqual(navigator.calls, [[100, 50, 100]]);
  stopVibration({ navigator });
  assert.deepEqual(navigator.calls.at(-1), 0);
});

test('haptics: nothing before the first tap (no console error from Chrome)', () => {
  const navigator = fakeNavigator({ active: false });
  assert.equal(vibrate(HAPTIC.HERE, { navigator }), false);
  stopVibration({ navigator });
  assert.deepEqual(navigator.calls, []);
});

test('haptics: no API, or a refusal, is not an error', () => {
  assert.equal(canVibrate({}), false);
  assert.equal(vibrate(HAPTIC.TICK, { navigator: {} }), false);
  assert.equal(vibrate(HAPTIC.TICK, { navigator: null }), false);
  assert.equal(vibrate(HAPTIC.TICK, { navigator: fakeNavigator({ throws: true }) }), false);
  // Browsers without userActivation (older ones) still vibrate
  const old = { calls: [], vibrate(p) { this.calls.push(p); return true; } };
  assert.equal(vibrate(HAPTIC.TURN, { navigator: old }), true);
});

test('haptics: every pattern is valid and short (under 1.5 s)', () => {
  for (const [name, pattern] of Object.entries(HAPTIC)) {
    const parts = Array.isArray(pattern) ? pattern : [pattern];
    assert.ok(parts.every((ms) => Number.isInteger(ms) && ms > 0), name);
    assert.equal(parts.length % 2, 1, `${name}: ends with a vibration`);
    assert.ok(parts.reduce((sum, ms) => sum + ms, 0) <= 1500, name);
  }
});
