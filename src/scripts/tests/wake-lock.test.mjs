/**
 * ==========================================================================
 * Module       : tests/wake-lock.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of sensors/wake-lock.mjs with a fake
 *                navigator.wakeLock and a fake document: the lock is taken
 *                again after the browser drops it (page hidden then shown),
 *                reasons overlap, a hidden page waits, a refusal is kept,
 *                and a request still pending when the reason goes is undone.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ScreenWakeLock, WAKE_REASON } from '../sensors/wake-lock.mjs';

/** WakeLockSentinel stand-in: an EventTarget with `released` and `release()`. */
class FakeSentinel extends EventTarget {
  released = false;
  type = 'screen';
  async release() {
    if (this.released) return;
    this.released = true;
    this.dispatchEvent(new Event('release'));
  }
}

/** navigator + document fakes; `hide()` drops the lock as the browser does. */
function fakeEnvironment({ refuse = null, delay = 0 } = {}) {
  const sentinels = [];
  const navigator = {
    wakeLock: {
      async request(type) {
        assert.equal(type, 'screen');
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        if (refuse) throw Object.assign(new Error('refused'), { name: refuse });
        const sentinel = new FakeSentinel();
        sentinels.push(sentinel);
        return sentinel;
      }
    }
  };
  const document = new EventTarget();
  document.visibilityState = 'visible';
  const setVisibility = (state) => {
    document.visibilityState = state;
    if (state === 'hidden') for (const sentinel of sentinels) sentinel.release();
    document.dispatchEvent(new Event('visibilitychange'));
  };
  return {
    navigator,
    document,
    sentinels,
    hide: () => setVisibility('hidden'),
    show: () => setVisibility('visible')
  };
}

/** Lets pending promises (the re-acquisition) settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('wake lock: taken, released by the browser when hidden, taken again when shown', async () => {
  const env = fakeEnvironment();
  const lock = new ScreenWakeLock(env);
  assert.equal(lock.isSupported, true);
  assert.equal(await lock.acquire(WAKE_REASON.AR), true);
  assert.equal(lock.isHeld, true);
  assert.equal(env.sentinels.length, 1);

  env.hide();
  await settle();
  assert.equal(lock.isHeld, false, 'the released sentinel is forgotten');

  env.show();
  await settle();
  assert.equal(lock.isHeld, true, 'taken again (v4.7.1 never did)');
  assert.equal(env.sentinels.length, 2);
  assert.equal(lock.acquisitions, 2);
  await lock.dispose();
});

test('wake lock: overlapping reasons keep the lock until the last one goes', async () => {
  const env = fakeEnvironment();
  const lock = new ScreenWakeLock(env);
  await lock.acquire(WAKE_REASON.CAMERA);
  await lock.acquire(WAKE_REASON.LINK);
  await lock.acquire(WAKE_REASON.LINK); // same reason twice: one lock
  assert.equal(env.sentinels.length, 1);
  assert.deepEqual(lock.reasons.sort(), ['camera', 'link']);
  assert.equal(await lock.release(WAKE_REASON.CAMERA), true, 'still held for the link');
  assert.equal(await lock.release(WAKE_REASON.LINK), false);
  assert.equal(env.sentinels[0].released, true);
  assert.equal(lock.isWanted, false);
});

test('wake lock: a hidden page waits for visibility; nothing is asked when nothing wants it', async () => {
  const env = fakeEnvironment();
  const lock = new ScreenWakeLock(env);
  env.document.visibilityState = 'hidden';
  assert.equal(await lock.acquire(WAKE_REASON.PHONE), false);
  assert.equal(env.sentinels.length, 0);
  env.show();
  await settle();
  assert.equal(lock.isHeld, true);
  await lock.releaseAll();
  env.hide();
  env.show();
  await settle();
  assert.equal(lock.isHeld, false, 'no reason left: not taken again');
  assert.equal(env.sentinels.length, 1);
});

test('wake lock: a refusal is reported and the app goes on', async () => {
  const env = fakeEnvironment({ refuse: 'NotAllowedError' });
  const lock = new ScreenWakeLock(env);
  const states = [];
  lock.subscribe((state) => states.push(state));
  assert.equal(await lock.acquire(WAKE_REASON.AR), false);
  assert.equal(lock.lastError, 'NotAllowedError');
  assert.equal(states.at(-1).held, false);
  assert.equal(states.at(-1).lastError, 'NotAllowedError');
});

test('wake lock: released while the request is pending → the late lock is given back', async () => {
  const env = fakeEnvironment({ delay: 20 });
  const lock = new ScreenWakeLock(env);
  const pending = lock.acquire(WAKE_REASON.AR);
  await lock.release(WAKE_REASON.AR);
  assert.equal(await pending, false);
  assert.equal(env.sentinels.length, 1);
  assert.equal(env.sentinels[0].released, true);
  assert.equal(lock.isHeld, false);
});

test('wake lock: concurrent acquisitions share one request', async () => {
  const env = fakeEnvironment({ delay: 10 });
  const lock = new ScreenWakeLock(env);
  const [a, b] = await Promise.all([lock.acquire('ar'), lock.acquire('camera')]);
  assert.equal(a, true);
  assert.equal(b, true);
  assert.equal(env.sentinels.length, 1);
});

test('wake lock: no API (old browser) → never held, no error', async () => {
  const document = new EventTarget();
  document.visibilityState = 'visible';
  const lock = new ScreenWakeLock({ navigator: {}, document });
  assert.equal(lock.isSupported, false);
  assert.equal(await lock.acquire('ar'), false);
  assert.equal(lock.state.held, false);
  await lock.dispose();
});
