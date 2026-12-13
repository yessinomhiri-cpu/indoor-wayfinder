/**
 * ==========================================================================
 * Module       : tests/pwa.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of app/pwa.mjs (Progressive Web App side of the
 *                main page), with fake window / navigator / Service Worker
 *                container:
 *                - the module worker sw.mjs is registered after the load,
 *                  HTTP cache bypassed, and asked for an update;
 *                - a new deployment reloads the page once, never on a first
 *                  visit, and waits for the end of a guidance;
 *                - the online / offline dot follows the connection.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, flush } from './fake-dom.mjs';
import { AppUpdates, SERVICE_WORKER_URL, networkLabel, watchNetworkStatus } from '../app/pwa.mjs';

/** navigator.serviceWorker stand-in: records the registrations. */
function serviceWorkerContainer({ controller = null, register } = {}) {
  const container = new EventTarget();
  container.controller = controller;
  container.registrations = [];
  container.updates = 0;
  container.register = register || (async (url, options) => {
    container.registrations.push([url, options]);
    return { update: async () => { container.updates++; } };
  });
  return container;
}

test('AppUpdates: the module worker is registered after the page load, without the HTTP cache, then asked for an update', async () => {
  const win = new EventTarget();
  const container = serviceWorkerContainer();
  let reloads = 0;
  const updates = new AppUpdates({ isGuiding: () => false, reload: () => reloads++, navigator: { serviceWorker: container }, window: win });
  assert.equal(updates.isSupported, true);
  assert.equal(updates.register(), true);
  assert.equal(container.registrations.length, 0, 'waits for the load: the page comes first');

  win.dispatchEvent(new Event('load'));
  await flush();
  assert.deepEqual(container.registrations, [[SERVICE_WORKER_URL, { type: 'module', updateViaCache: 'none' }]]);
  assert.equal(SERVICE_WORKER_URL, './sw.mjs');
  assert.equal(container.updates, 1);

  container.dispatchEvent(new Event('controllerchange'));
  assert.equal(reloads, 0, 'first visit: the first worker taking control does not reload the page');
  assert.equal(updates.pending, false);
});

test('AppUpdates: a new deployment reloads the page once; during a guidance it waits for the end', () => {
  let guiding = true;
  let reloads = 0;
  let deferred = 0;
  const container = serviceWorkerContainer({ controller: {} });
  const updates = new AppUpdates({
    isGuiding: () => guiding, onDeferred: () => deferred++, reload: () => reloads++, navigator: { serviceWorker: container }, window: new EventTarget()
  });
  updates.register();

  container.dispatchEvent(new Event('controllerchange'));
  assert.equal(reloads, 0, 'never in the middle of a guidance');
  assert.equal(updates.pending, true);
  assert.equal(deferred, 1);
  container.dispatchEvent(new Event('controllerchange'));
  assert.equal(deferred, 1, 'announced once');

  updates.reloadIfPending();
  assert.equal(reloads, 0, 'still guiding');
  guiding = false;
  updates.reloadIfPending();
  assert.equal(reloads, 1, 'guidance over: the new version is applied');
  assert.equal(updates.pending, false);
  updates.reloadIfPending();
  assert.equal(reloads, 1);

  let direct = 0;
  const idle = serviceWorkerContainer({ controller: {} });
  new AppUpdates({ isGuiding: () => false, reload: () => direct++, navigator: { serviceWorker: idle }, window: new EventTarget() }).register();
  idle.dispatchEvent(new Event('controllerchange'));
  idle.dispatchEvent(new Event('controllerchange'));
  assert.equal(direct, 1, 'one reload, never a loop');
});

test('AppUpdates: no Service Worker support, nothing registered; a failed update is silent, a failed registration only logged', async (t) => {
  const unsupported = new AppUpdates({ isGuiding: () => false, reload: () => {}, navigator: {}, window: new EventTarget() });
  assert.equal(unsupported.isSupported, false);
  assert.equal(unsupported.register(), false);
  assert.equal(new AppUpdates({ isGuiding: () => false, reload: () => {}, navigator: null, window: new EventTarget() }).isSupported, false);

  const warn = t.mock.method(console, 'warn', () => {});
  const offlineWindow = new EventTarget();
  const offline = serviceWorkerContainer({ register: async () => ({ update: () => Promise.reject(new TypeError('Failed to fetch')) }) });
  new AppUpdates({ isGuiding: () => false, reload: () => {}, navigator: { serviceWorker: offline }, window: offlineWindow }).register();
  offlineWindow.dispatchEvent(new Event('load'));
  await flush();
  assert.equal(warn.mock.callCount(), 0, 'no update check while offline: nothing to report');

  const refusedWindow = new EventTarget();
  const refused = serviceWorkerContainer({ register: () => Promise.reject(new Error('SecurityError')) });
  new AppUpdates({ isGuiding: () => false, reload: () => {}, navigator: { serviceWorker: refused }, window: refusedWindow }).register();
  refusedWindow.dispatchEvent(new Event('load'));
  await flush();
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /Service worker registration failed/);
});

test('watchNetworkStatus: the dot and its label follow the connection; stop() ends the watch', () => {
  assert.equal(networkLabel(true), 'En ligne');
  assert.equal(networkLabel(false), 'Hors ligne');

  const doc = new FakeDocument();
  const badge = doc.createElement('span');
  const label = doc.createElement('span');
  const win = new EventTarget();
  const nav = { onLine: true };
  let lost = 0;
  const stop = watchNetworkStatus({ badge, label, onOffline: () => lost++, window: win, navigator: nav });
  assert.equal(label.textContent, 'En ligne');
  assert.equal(badge.classList.contains('is-offline'), false);

  nav.onLine = false;
  win.dispatchEvent(new Event('offline'));
  assert.equal(label.textContent, 'Hors ligne');
  assert.ok(badge.classList.contains('is-offline'));
  assert.equal(lost, 1);

  nav.onLine = true;
  win.dispatchEvent(new Event('online'));
  assert.equal(label.textContent, 'En ligne');
  assert.equal(badge.classList.contains('is-offline'), false);
  assert.equal(lost, 1);

  stop();
  nav.onLine = false;
  win.dispatchEvent(new Event('offline'));
  assert.equal(label.textContent, 'En ligne', 'no longer watched');
  assert.equal(lost, 1);

  let lostAtStart = 0;
  watchNetworkStatus({ badge: null, label: null, onOffline: () => lostAtStart++, window: new EventTarget(), navigator: { onLine: false } })();
  assert.equal(lostAtStart, 1, 'offline when the page opens: said at once');

  const unknown = doc.createElement('span');
  watchNetworkStatus({ badge: null, label: unknown, window: new EventTarget(), navigator: {} })();
  assert.equal(unknown.textContent, 'En ligne', 'a browser that does not say counts as online');
});
