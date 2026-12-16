/**
 * ==========================================================================
 * Module       : tests/service-worker.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Node tests of the Service Worker itself: sw.mjs runs in a
 *                vm context with a fake CacheStorage and a fake network
 *                serving the real files of src/:
 *                - install: every app-shell file fetched fresh into the
 *                  cache named after the version and the files' hash; the
 *                  CDN best-effort; a missing file keeps the old worker;
 *                - activate: older caches removed, pages claimed;
 *                - fetch: only the GET requests of the app and of jsDelivr;
 *                - navigations: the network first, each page kept under its
 *                  path; offline, the page kept (query ignored), else
 *                  offline.html with the page asked for, never a loop;
 *                - assets: the cache first, then the network, kept;
 *                and the script of offline.html (app/offline-page.mjs):
 *                the page asked for checked, opened on the return of the
 *                network or on « Réessayer ».
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { WEB_ROOT, readPrecache } from '../tools/precache-list.mjs';
import { OfflinePage, OFFLINE_TEXT, offlineTarget, offlineLabel, startOfflinePage } from '../app/offline-page.mjs';
import { FakeDocument, fire, withGlobals } from './fake-dom.mjs';

const SOURCE = readFileSync(join(WEB_ROOT, 'sw.mjs'), 'utf8');
const SCOPE = 'https://example.org/app/';
const APP_VERSION = /const APP_VERSION = '([^']+)';/.exec(SOURCE)[1];
const { files: SHELL_FILES, version: SHELL_VERSION } = readPrecache(SOURCE);
const CACHE_NAME = `indoor-wayfinder-v${APP_VERSION}-${SHELL_VERSION}`;
const CDN_COUNT = (/const CDN_ASSETS = \[([\s\S]*?)\];/.exec(SOURCE)[1].match(/'https:\/\/cdn\.jsdelivr\.net\/[^']+'/g) || []).length;

/** Cache stand-in: responses by URL (the query is part of the key, as in the browser). */
class FakeCache {
  constructor(network) {
    this.network = network;
    this.entries = new Map();
  }

  static key(request) {
    return typeof request === 'string' ? request : request.url;
  }

  async match(request) {
    const response = this.entries.get(FakeCache.key(request));
    return response ? response.clone() : undefined;
  }

  async put(request, response) {
    this.entries.set(FakeCache.key(request), response.clone());
  }

  async add(request) {
    const response = await this.network.fetch(request);
    if (!response.ok) throw new TypeError(`add: ${FakeCache.key(request)} answered ${response.status}`);
    await this.put(request, response);
  }

  /** All or nothing, as in the browser. */
  async addAll(requests) {
    const responses = await Promise.all(requests.map(async (request) => {
      const response = await this.network.fetch(request);
      if (!response.ok) throw new TypeError(`addAll: ${FakeCache.key(request)} answered ${response.status}`);
      return [request, response];
    }));
    for (const [request, response] of responses) await this.put(request, response);
  }
}

class FakeCacheStorage {
  constructor(network) {
    this.network = network;
    this.named = new Map();
  }

  async open(name) {
    if (!this.named.has(name)) this.named.set(name, new FakeCache(this.network));
    return this.named.get(name);
  }

  async keys() {
    return [...this.named.keys()];
  }

  async delete(name) {
    return this.named.delete(name);
  }

  async match(request) {
    for (const cache of this.named.values()) {
      const response = await cache.match(request);
      if (response) return response;
    }
    return undefined;
  }
}

/**
 * A network serving the files of src/ under SCOPE, jsDelivr, and nothing
 * else; `online = false` makes every request fail as without network.
 */
function fakeNetwork() {
  const network = { online: true, cdnDown: false, missing: new Set(), requests: [] };
  network.fetch = async (request) => {
    const url = FakeCache.key(request);
    network.requests.push({ url, cache: typeof request === 'string' ? undefined : request.cache });
    if (!network.online) throw new TypeError('Failed to fetch');
    if (url.startsWith('https://cdn.jsdelivr.net/')) {
      if (network.cdnDown) throw new TypeError('Failed to fetch');
      return new Response(`// ${url}`, { status: 200 });
    }
    if (url.startsWith(SCOPE)) {
      const path = decodeURIComponent(new URL(url).pathname.slice(new URL(SCOPE).pathname.length)) || 'index.html';
      const file = join(WEB_ROOT, path);
      if (!network.missing.has(path) && existsSync(file) && statSync(file).isFile()) {
        return new Response(readFileSync(file), { status: 200 });
      }
    }
    return new Response('not found', { status: 404 });
  };
  return network;
}

/** sw.mjs, run as the browser runs it, with its listeners at hand. */
function loadWorker(network = fakeNetwork()) {
  const listeners = new Map();
  const calls = { skipWaiting: 0, claim: 0 };
  const caches = new FakeCacheStorage(network);
  const self = {
    registration: { scope: SCOPE },
    location: new URL('sw.mjs', SCOPE),
    addEventListener: (type, listener) => listeners.set(type, listener),
    skipWaiting: async () => { calls.skipWaiting++; },
    clients: { claim: async () => { calls.claim++; } }
  };
  vm.runInContext(SOURCE, vm.createContext({ self, caches, fetch: network.fetch, Request, Response, URL, console }), { filename: 'sw.mjs' });
  return { listeners, calls, caches, network };
}

/** Runs a lifecycle event and waits for its waitUntil() promise. */
async function lifecycle(worker, type) {
  let waited = Promise.resolve();
  worker.listeners.get(type)({ waitUntil: (promise) => { waited = promise; } });
  return waited;
}

/** @returns {Promise<Response>|null} The worker's answer, or null when it lets the browser fetch. */
function dispatchFetch(worker, request) {
  let answer = null;
  worker.listeners.get('fetch')({ request, respondWith: (response) => { answer = Promise.resolve(response); } });
  return answer;
}

const navigate = (url) => ({ url, method: 'GET', mode: 'navigate' });
const asset = (url, method = 'GET') => ({ url, method, mode: 'cors' });
const shellUrl = (file) => new URL(file, SCOPE).href;

/** A worker installed and activated, as after the first visit. */
async function installedWorker() {
  const worker = loadWorker();
  await lifecycle(worker, 'install');
  await lifecycle(worker, 'activate');
  worker.network.requests.length = 0;
  return worker;
}

test('install: every app-shell file fetched fresh into the versioned cache; the CDN best-effort; skipWaiting', async () => {
  assert.ok(SHELL_FILES.includes('offline.html'), 'the offline page is precached');
  assert.ok(SHELL_FILES.includes('scripts/app/offline-page.mjs'));
  const worker = loadWorker();
  await lifecycle(worker, 'install');
  assert.deepEqual(await worker.caches.keys(), [CACHE_NAME]);
  const cache = await worker.caches.open(CACHE_NAME);
  for (const file of SHELL_FILES) assert.ok(cache.entries.has(shellUrl(file)), `kept: ${file}`);
  assert.ok(cache.entries.has(SCOPE), 'the scope itself (the address the home-screen icon opens)');
  const shellRequests = worker.network.requests.filter((request) => request.url.startsWith(SCOPE));
  assert.equal(shellRequests.length, SHELL_FILES.length + 1);
  assert.ok(shellRequests.every((request) => request.cache === 'reload'), 'never the HTTP cache: no old module in the new cache');
  assert.equal([...cache.entries.keys()].filter((url) => url.startsWith('https://cdn.jsdelivr.net/')).length, CDN_COUNT);
  assert.ok(CDN_COUNT >= 5, 'Three.js, its glTF loader, jsQR, qrcode-generator');
  assert.equal(worker.calls.skipWaiting, 1);

  const cdnDown = fakeNetwork();
  cdnDown.cdnDown = true;
  const withoutCdn = loadWorker(cdnDown);
  await lifecycle(withoutCdn, 'install');
  const shellOnly = await withoutCdn.caches.open(CACHE_NAME);
  assert.equal(shellOnly.entries.size, SHELL_FILES.length + 1, 'the CDN down: the app shell still installs');

  const broken = fakeNetwork();
  broken.missing.add('scripts/core/router.mjs');
  const brokenWorker = loadWorker(broken);
  await assert.rejects(lifecycle(brokenWorker, 'install'), /router\.mjs/, 'a missing file: the install fails, the working version stays');
  assert.equal(brokenWorker.calls.skipWaiting, 0);
});

test('activate: the caches of older versions removed, the current one kept, the open pages claimed', async () => {
  const worker = loadWorker();
  await lifecycle(worker, 'install');
  await worker.caches.open('indoor-wayfinder-v4.7.1-0123456789');
  await worker.caches.open('indoor-wayfinder-v5.0.0-old');
  await lifecycle(worker, 'activate');
  assert.deepEqual(await worker.caches.keys(), [CACHE_NAME]);
  assert.equal(worker.calls.claim, 1);
});

test('fetch: only the GET requests of the app and of jsDelivr are answered by the worker', async () => {
  const worker = await installedWorker();
  assert.equal(dispatchFetch(worker, asset(shellUrl('scripts/main.mjs'), 'POST')), null, 'POST: the browser');
  assert.equal(dispatchFetch(worker, asset('https://broker.emqx.io/mqtt')), null, 'the MQTT relay: the browser');
  assert.equal(dispatchFetch(worker, navigate('https://example.com/elsewhere')), null);
  assert.ok(dispatchFetch(worker, asset('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm')));
  assert.ok(dispatchFetch(worker, asset(shellUrl('styles/base.css'))));
});

test('navigations online: the network first; each page kept under its path, without its query; an error page not kept', async () => {
  const worker = await installedWorker();
  const cache = await worker.caches.open(CACHE_NAME);
  cache.entries.delete(shellUrl('phone.html'));
  const phone = await dispatchFetch(worker, navigate(`${shellUrl('phone.html')}?room=abc&broker=1`));
  assert.equal(phone.status, 200);
  assert.match(await phone.text(), /phone/i);
  assert.equal(worker.network.requests.length, 1, 'from the network');
  assert.ok(cache.entries.has(shellUrl('phone.html')), 'kept under its path');
  assert.ok(![...cache.entries.keys()].some((url) => url.includes('room=abc')), 'never under its query');

  cache.entries.delete(shellUrl('index.html'));
  const home = await dispatchFetch(worker, navigate(SCOPE));
  assert.equal(home.status, 200);
  assert.ok(cache.entries.has(shellUrl('index.html')), 'the scope is index.html');

  const missing = await dispatchFetch(worker, navigate(shellUrl('nowhere.html')));
  assert.equal(missing.status, 404, 'the server’s answer, as it is');
  assert.ok(!cache.entries.has(shellUrl('nowhere.html')));
});

test('navigations offline: the page kept (query ignored); another page → offline.html with the page asked for; never a loop', async () => {
  const worker = await installedWorker();
  worker.network.online = false;
  const index = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8');

  const qrLaunch = await dispatchFetch(worker, navigate(`${shellUrl('index.html')}?depart=B2-05`));
  assert.equal(qrLaunch.status, 200);
  assert.equal(await qrLaunch.text(), index, 'a printed QR card opens the app offline');
  assert.equal(await (await dispatchFetch(worker, navigate(SCOPE))).text(), index);
  assert.equal((await dispatchFetch(worker, navigate(shellUrl('qr-cards.html')))).status, 200);

  const unknown = await dispatchFetch(worker, navigate(`${shellUrl('docs/guide.html')}?x=1`));
  assert.equal(unknown.status, 302);
  const target = new URL(unknown.headers.get('location'));
  assert.equal(target.origin + target.pathname, shellUrl('offline.html'));
  assert.equal(target.searchParams.get('page'), '/app/docs/guide.html?x=1', 'the page asked for, to open it later');
  const offlinePage = await dispatchFetch(worker, navigate(target.href));
  assert.equal(offlinePage.status, 200, 'offline.html is kept on the device');
  assert.match(await offlinePage.text(), /Hors ligne/);

  // offline.html missing (a cache of an older version): the app shell, no loop
  const cache = await worker.caches.open(CACHE_NAME);
  cache.entries.delete(shellUrl('offline.html'));
  assert.equal(await (await dispatchFetch(worker, navigate(shellUrl('docs/guide.html')))).text(), index);
  assert.equal(await (await dispatchFetch(worker, navigate(`${shellUrl('offline.html')}?page=x`))).text(), index, 'never redirected to itself');

  await worker.caches.delete(CACHE_NAME);
  const nothing = await dispatchFetch(worker, navigate(shellUrl('docs/guide.html')));
  assert.equal(nothing.type, 'error', 'nothing kept: the browser’s own error');
});

test('assets: the cache first, then the network, kept; without network and not kept, an error response', async () => {
  const worker = await installedWorker();
  const main = await dispatchFetch(worker, asset(shellUrl('scripts/main.mjs')));
  assert.equal(main.status, 200);
  assert.equal(worker.network.requests.length, 0, 'from the cache: no network');

  const fresh = shellUrl('assets/icons/icon-180.png');
  const cache = await worker.caches.open(CACHE_NAME);
  cache.entries.delete(fresh);
  assert.equal((await dispatchFetch(worker, asset(fresh))).status, 200);
  assert.equal(worker.network.requests.length, 1);
  assert.equal((await dispatchFetch(worker, asset(fresh))).status, 200);
  assert.equal(worker.network.requests.length, 1, 'kept: the second time from the cache');

  worker.network.online = false;
  assert.equal((await dispatchFetch(worker, asset(shellUrl('scripts/main.mjs')))).status, 200, 'offline: from the cache');
  const lost = await dispatchFetch(worker, asset(shellUrl('assets/qr/new-card.png')));
  assert.equal(lost.type, 'error');
});

// ===========================================================================
// offline.html (app/offline-page.mjs)
// ===========================================================================

const OFFLINE_HREF = 'https://example.org/app/offline.html';

test('offlineTarget: only a page of this app, never offline.html itself nor another site', () => {
  const ask = (page) => offlineTarget(`?page=${encodeURIComponent(page)}`, `${OFFLINE_HREF}?page=${encodeURIComponent(page)}`);
  assert.equal(ask('/app/docs/guide.html?x=1'), 'https://example.org/app/docs/guide.html?x=1');
  assert.equal(ask('/app/'), 'https://example.org/app/');
  assert.equal(ask('https://example.org/app/phone.html'), 'https://example.org/app/phone.html');
  assert.equal(ask('//evil.example/app/'), null, 'another site: no open redirect');
  assert.equal(ask('https://evil.example/app/x'), null);
  assert.equal(ask('javascript:alert(1)'), null);
  assert.equal(ask('/other/page.html'), null, 'out of the scope');
  assert.equal(ask('/app/offline.html?page=x'), null, 'never itself');
  assert.equal(offlineTarget('', OFFLINE_HREF), null);
  assert.equal(offlineTarget('?page=', OFFLINE_HREF), null);
  assert.equal(offlineTarget('?page=x', 'not a url'), null);
  assert.equal(offlineLabel('https://example.org/app/docs/guide%20A.html?x=1', OFFLINE_HREF), 'docs/guide A.html');
  assert.equal(offlineLabel('https://example.org/app/', OFFLINE_HREF), 'l’accueil');
});

/** The elements of offline.html (ids checked against the page below). */
function offlineElements() {
  const doc = new FakeDocument();
  const byId = doc.build({ 'offline-lead': 'p', 'btn-offline-retry': 'button', 'offline-status': 'p' });
  byId['offline-lead'].textContent = OFFLINE_TEXT.lead;
  return { byId, lookup: { getElementById: (id) => byId[id] ?? null } };
}

/** offline.html on the fake DOM, with its location and network. */
function offlineFixture(search, { onLine = false } = {}) {
  const { byId, lookup } = offlineElements();
  const location = { href: `${OFFLINE_HREF}${search}`, search, replaced: [], replace(url) { this.replaced.push(url); } };
  const win = new EventTarget();
  const nav = { onLine };
  const page = new OfflinePage({
    elements: { lead: byId['offline-lead'], retry: byId['btn-offline-retry'], status: byId['offline-status'] },
    location, window: win, navigator: nav
  }).start();
  return { doc: lookup, location, win, nav, page };
}

test('offline page: names the page asked for, opens it once the network is back; « Réessayer » still offline says so', () => {
  const html = readFileSync(join(WEB_ROOT, 'offline.html'), 'utf8');
  assert.ok(html.includes(OFFLINE_TEXT.lead), 'the text the page opens with');
  for (const link of ['index.html', 'index.html?scan=1', 'qr-cards.html', 'diagnostic.html']) {
    assert.ok(html.includes(`href="${link}"`), link);
    assert.ok(SHELL_FILES.includes(link.split('?')[0]), `${link}: kept on the device`);
  }
  for (const file of ['styles/tokens.css', 'styles/offline.css', 'scripts/app/offline-page.mjs']) {
    assert.ok(html.includes(file) && SHELL_FILES.includes(file), file);
  }
  for (const id of ['offline-card', 'offline-lead', 'btn-offline-retry', 'offline-status']) assert.ok(html.includes(`id="${id}"`), id);

  const { doc, location, win, nav, page } = offlineFixture(`?page=${encodeURIComponent('/app/docs/guide.html?x=1')}`);
  assert.equal(page.target, 'https://example.org/app/docs/guide.html?x=1');
  assert.match(doc.getElementById('offline-lead').textContent, /« docs\/guide\.html »/);
  fire(doc.getElementById('btn-offline-retry'), 'click');
  assert.equal(doc.getElementById('offline-status').textContent, OFFLINE_TEXT.stillOffline);
  assert.deepEqual(location.replaced, [], 'still offline: stays');

  nav.onLine = true;
  win.dispatchEvent(new Event('online'));
  assert.deepEqual(location.replaced, ['https://example.org/app/docs/guide.html?x=1']);
  assert.equal(doc.getElementById('offline-status').textContent, OFFLINE_TEXT.opening);
  fire(doc.getElementById('btn-offline-retry'), 'click');
  assert.equal(location.replaced.length, 1, 'opened once');
});

test('offline page: opened by itself or for another site, « Réessayer » goes to the app; the page starts on its own document', async () => {
  const direct = offlineFixture('', { onLine: true });
  assert.equal(direct.page.target, null);
  assert.equal(direct.doc.getElementById('offline-lead').textContent, OFFLINE_TEXT.lead, 'the default text');
  fire(direct.doc.getElementById('btn-offline-retry'), 'click');
  assert.deepEqual(direct.location.replaced, ['https://example.org/app/index.html']);

  const hostile = offlineFixture(`?page=${encodeURIComponent('https://evil.example/')}`, { onLine: true });
  assert.equal(hostile.page.target, null);
  hostile.win.dispatchEvent(new Event('online'));
  assert.deepEqual(hostile.location.replaced, ['https://example.org/app/index.html'], 'never another site');

  // startOfflinePage wires the elements of offline.html by their ids
  const { lookup } = offlineElements();
  const location = { href: OFFLINE_HREF, search: '', replaced: [], replace(url) { this.replaced.push(url); } };
  await withGlobals({ location, window: new EventTarget(), navigator: { onLine: true } }, () => {
    const page = startOfflinePage(lookup);
    assert.ok(page.elements.lead && page.elements.retry && page.elements.status);
    fire(lookup.getElementById('btn-offline-retry'), 'click');
  });
  assert.deepEqual(location.replaced, ['https://example.org/app/index.html']);
});
