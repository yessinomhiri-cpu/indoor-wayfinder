/**
 * ==========================================================================
 * Module       : tests/pwa.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (install entry, « prête hors ligne », the « Hors ligne » tag, launch parameters applied once)
 * Description  : Node tests of app/pwa.mjs (Progressive Web App side of the
 *                main page), with fake window / navigator / Service Worker
 *                container:
 *                - the module worker sw.mjs is registered after the load,
 *                  HTTP cache bypassed, and asked for an update;
 *                - a new deployment reloads the page once, never on a first
 *                  visit, and waits for the end of a guidance;
 *                - « prête hors ligne » said once, on a first visit;
 *                - the install entry: the browser's offer kept and used
 *                  once, declined, failed, already installed, iPhone;
 *                - the online / offline dot and « Hors ligne » tag follow
 *                  the connection, its return is said;
 *                - the launch parameters leave the address once applied.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, flush } from './fake-dom.mjs';
import {
  AppUpdates, SERVICE_WORKER_URL, networkLabel, watchNetworkStatus, NETWORK_TEXT,
  InstallPrompt, INSTALL_STATE, installText, LAUNCH_PARAMS, withoutLaunchParams
} from '../app/pwa.mjs';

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
  const tag = doc.createElement('span');
  let back = 0;
  const stop = watchNetworkStatus({ badge, label, tag, onOffline: () => lost++, onOnline: () => back++, window: win, navigator: nav });
  assert.equal(label.textContent, 'En ligne');
  assert.equal(badge.classList.contains('is-offline'), false);
  assert.equal(tag.hidden, true, 'no « Hors ligne » tag online');
  assert.equal(back, 0, 'online at start: nothing said');

  nav.onLine = false;
  win.dispatchEvent(new Event('offline'));
  assert.equal(label.textContent, 'Hors ligne');
  assert.ok(badge.classList.contains('is-offline'));
  assert.equal(tag.hidden, false, 'the tag tells it in words');
  assert.equal(lost, 1);

  nav.onLine = true;
  win.dispatchEvent(new Event('online'));
  assert.equal(label.textContent, 'En ligne');
  assert.equal(badge.classList.contains('is-offline'), false);
  assert.equal(tag.hidden, true);
  assert.equal(lost, 1);
  assert.equal(back, 1, 'the return of the network is said');
  win.dispatchEvent(new Event('online'));
  assert.equal(back, 1, 'once');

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

test('AppUpdates: on a first visit, the worker taking over says once that the app works offline; an update does not', () => {
  const firstVisit = serviceWorkerContainer();
  let ready = 0;
  let reloads = 0;
  new AppUpdates({ isGuiding: () => false, onOfflineReady: () => ready++, reload: () => reloads++, navigator: { serviceWorker: firstVisit }, window: new EventTarget() }).register();
  firstVisit.dispatchEvent(new Event('controllerchange'));
  firstVisit.dispatchEvent(new Event('controllerchange'));
  assert.equal(ready, 1, 'said once');
  assert.equal(reloads, 0, 'and never a reload on a first visit');

  const update = serviceWorkerContainer({ controller: {} });
  let readyAgain = 0;
  new AppUpdates({ isGuiding: () => false, onOfflineReady: () => readyAgain++, reload: () => {}, navigator: { serviceWorker: update }, window: new EventTarget() }).register();
  update.dispatchEvent(new Event('controllerchange'));
  assert.equal(readyAgain, 0, 'already kept on the device');
  assert.match(NETWORK_TEXT.ready, /sans réseau/);
  assert.match(NETWORK_TEXT.offline, /sortie de secours/);
  assert.match(NETWORK_TEXT.phoneLink, /MQTT/);
});

/** A window as the browser gives it: events, and the display mode. */
function installWindow({ standalone = false } = {}) {
  const win = new EventTarget();
  win.matchMedia = (query) => ({ matches: standalone && query === '(display-mode: standalone)', media: query });
  return win;
}

/** The browser's install offer (beforeinstallprompt). */
function installOffer({ outcome = 'accepted', fail = false } = {}) {
  const offer = new Event('beforeinstallprompt', { cancelable: true });
  offer.prompts = 0;
  offer.prompt = () => {
    offer.prompts++;
    return fail ? Promise.reject(new DOMException('not allowed', 'NotAllowedError')) : Promise.resolve();
  };
  offer.userChoice = Promise.resolve({ outcome, platform: 'web' });
  return offer;
}

test('InstallPrompt: the offer is kept for the menu entry, its dialog opened from the tap and used once', async () => {
  const win = installWindow();
  const prompt = new InstallPrompt({ window: win, navigator: {} });
  const states = [];
  prompt.subscribe((state) => states.push(state));
  assert.equal(prompt.start(), prompt);
  assert.equal(prompt.state, INSTALL_STATE.UNAVAILABLE);
  assert.equal(prompt.canInstall, false, 'no entry before the offer');
  assert.equal(await prompt.install(), 'unavailable');

  const offer = installOffer();
  win.dispatchEvent(offer);
  assert.equal(offer.defaultPrevented, true, 'the menu entry instead of the browser bar');
  assert.equal(prompt.state, INSTALL_STATE.AVAILABLE);
  assert.equal(prompt.canInstall, true);

  const pending = prompt.install();
  assert.equal(offer.prompts, 1, 'the dialog opens before any await: the tap still counts');
  assert.equal(await pending, 'accepted');
  assert.equal(prompt.state, INSTALL_STATE.INSTALLED);
  assert.equal(prompt.canInstall, false, 'the entry goes');
  assert.equal(await prompt.install(), 'unavailable', 'an offer is used once');
  win.dispatchEvent(new Event('appinstalled'));
  assert.deepEqual(states, [INSTALL_STATE.AVAILABLE, INSTALL_STATE.INSTALLED], 'each change said once');
  prompt.start();
  win.dispatchEvent(installOffer());
  assert.equal(states.length, 3, 'started once: one listener');
});

test('InstallPrompt: declined, failed, installed from the browser menu, already installed, iPhone', async (t) => {
  const win = installWindow();
  const prompt = new InstallPrompt({ window: win, navigator: {} }).start();
  win.dispatchEvent(installOffer({ outcome: 'dismissed' }));
  assert.equal(await prompt.install(), 'dismissed');
  assert.equal(prompt.state, INSTALL_STATE.UNAVAILABLE, 'declined: the entry goes');
  win.dispatchEvent(installOffer());
  assert.equal(prompt.state, INSTALL_STATE.AVAILABLE, 'offered again later');
  win.dispatchEvent(new Event('appinstalled'));
  assert.equal(prompt.state, INSTALL_STATE.INSTALLED, 'installed from the browser menu');

  const warn = t.mock.method(console, 'warn', () => {});
  const failing = installWindow();
  const refused = new InstallPrompt({ window: failing, navigator: {} }).start();
  failing.dispatchEvent(installOffer({ fail: true }));
  assert.equal(await refused.install(), 'failed');
  assert.equal(refused.state, INSTALL_STATE.UNAVAILABLE);
  assert.equal(warn.mock.callCount(), 1);

  const app = installWindow({ standalone: true });
  const installed = new InstallPrompt({ window: app, navigator: {} }).start();
  assert.equal(installed.isStandalone, true);
  assert.equal(installed.state, INSTALL_STATE.INSTALLED);
  app.dispatchEvent(installOffer());
  assert.equal(installed.state, INSTALL_STATE.INSTALLED, 'opened from the home screen: nothing offered');

  const safari = new InstallPrompt({ window: installWindow(), navigator: { standalone: false } }).start();
  assert.equal(safari.state, INSTALL_STATE.MANUAL, 'iPhone in a tab: the way to add it by hand');
  assert.equal(safari.canInstall, true);
  assert.equal(await safari.install(), 'manual');
  const homeScreen = new InstallPrompt({ window: installWindow(), navigator: { standalone: true } }).start();
  assert.equal(homeScreen.state, INSTALL_STATE.INSTALLED);
  assert.equal(new InstallPrompt({ window: null, navigator: {} }).start().state, INSTALL_STATE.UNAVAILABLE, 'no window: nothing');

  assert.match(installText('accepted'), /écran d’accueil/);
  assert.match(installText('dismissed'), /annulée/);
  assert.match(installText('manual'), /Partager/);
  assert.match(installText('failed'), /menu du navigateur/);
  assert.equal(installText('unavailable'), installText('failed'));
});

test('withoutLaunchParams: the launch parameters leave the address once applied; the others stay as written', () => {
  const base = 'https://example.org/app/index.html';
  assert.deepEqual(LAUNCH_PARAMS, ['depart', 'destination', 'urgence', 'scan']);
  assert.equal(withoutLaunchParams(`${base}?depart=B2-05`), '/app/index.html');
  assert.equal(withoutLaunchParams(`${base}?depart=A&destination=B`), '/app/index.html');
  assert.equal(withoutLaunchParams(`${base}?debug&urgence=1#plan`), '/app/index.html?debug#plan', '?debug kept without « = »');
  assert.equal(withoutLaunchParams(`${base}?building=supcom&scan=1&astar`), '/app/index.html?building=supcom&astar');
  assert.equal(withoutLaunchParams(`${base}?%64epart=X`), '/app/index.html', 'an encoded name too');
  assert.equal(withoutLaunchParams(`${base}?debug`), null, 'nothing to remove');
  assert.equal(withoutLaunchParams(base), null);
  assert.equal(withoutLaunchParams(`${base}?`), null);
  assert.equal(withoutLaunchParams(`${base}?%E0%A4%A=1&scan=1`), '/app/index.html?%E0%A4%A=1', 'a malformed name is kept, no error');
  assert.equal(withoutLaunchParams('https://example.org/app/?depart=X', ['depart']), '/app/');
});
