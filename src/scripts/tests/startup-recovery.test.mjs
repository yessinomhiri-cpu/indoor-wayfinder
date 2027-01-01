/**
 * ==========================================================================
 * Module       : tests/startup-recovery.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-31
 * Modified     : 2027-01-02
 * Version      : 5.1.1
 * Description  : app/startup-recovery.mjs: a page that could not start is
 *                loaded again when another Service Worker takes over, once;
 *                a page that works, or a first visit, is left alone.
 * ==========================================================================
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reloadUnstartedPage } from '../app/startup-recovery.mjs';

/** A ServiceWorkerContainer that can change its controller. */
function fakeContainer(controller) {
  const target = new EventTarget();
  target.controller = controller;
  return target;
}

/** Runs one takeover of the worker. @returns {number} Number of reloads. */
function takeover({ controller = {}, started }) {
  const container = fakeContainer(controller);
  let reloads = 0;
  reloadUnstartedPage({ isStarted: () => started, container, reload: () => { reloads += 1; } });
  container.dispatchEvent(new Event('controllerchange'));
  container.dispatchEvent(new Event('controllerchange'));
  return reloads;
}

test('recovery: a page that could not start is loaded again, once', () => {
  assert.equal(takeover({ started: false }), 1);
});

test('recovery: a page that works, or a first visit, is left alone', () => {
  assert.equal(takeover({ started: true }), 0);
  assert.equal(takeover({ controller: null, started: false }), 0);
  assert.equal(reloadUnstartedPage({ isStarted: () => false, container: undefined }), false);
});
