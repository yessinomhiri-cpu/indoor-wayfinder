/**
 * ==========================================================================
 * Module       : tests/observable.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the Observer pattern (core/observable.mjs)
 *                and of the seven subjects built on it: Compass, GpsTracker,
 *                SurveyStore, AccessControl, LinkChannel, QrScanner and
 *                ScreenWakeLock. Each one keeps its subscribe() API and now
 *                isolates a failing listener from the others.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Observable } from '../core/observable.mjs';
import { Compass, GpsTracker } from '../sensors/geo.mjs';
import { SurveyStore, SURVEY_STORAGE_KEY } from '../core/survey-store.mjs';
import { AccessControl, DOOR_MODE } from '../core/access.mjs';
import { LinkChannel, topicsOf } from '../link/phone-link.mjs';
import { publishPacket } from '../link/mqtt-socket.mjs';
import { QrScanner, DetectionFilter } from '../sensors/qr-scanner.mjs';
import { ScreenWakeLock } from '../sensors/wake-lock.mjs';
import { loadTestBuilding } from './helpers.mjs';

/**
 * Runs `body` with console.warn captured (the expected failure reports).
 * @returns {Promise<string[]>} The warnings, as text.
 */
async function captureWarnings(body) {
  const warnings = [];
  const original = console.warn;
  console.warn = (...args) => warnings.push(args.map(String).join(' '));
  try {
    await body();
  } finally {
    console.warn = original;
  }
  return warnings;
}

const failing = () => { throw new Error('broken listener'); };

// ===========================================================================
// Observable
// ===========================================================================

test('Observable: subscribe returns the unsubscribe function, listeners run in order', () => {
  const subject = new Observable('test');
  const calls = [];
  const stopA = subject.subscribe((value) => calls.push(`a${value}`));
  subject.subscribe((value) => calls.push(`b${value}`));
  assert.equal(subject.listenerCount, 2);
  assert.equal(subject.hasListeners, true);
  assert.equal(subject.notify(1), 2, 'two listeners completed');
  stopA();
  subject.notify(2);
  assert.deepEqual(calls, ['a1', 'b1', 'b2']);
  assert.equal(subject.unsubscribe(() => {}), false, 'unknown listener');
  subject.clearListeners();
  assert.equal(subject.hasListeners, false);
  assert.equal(subject.notify(3), 0);
});

test('Observable: the same function subscribed twice is called once; a non-function is refused', () => {
  const subject = new Observable('test');
  let count = 0;
  const listener = () => count++;
  subject.subscribe(listener);
  subject.subscribe(listener);
  subject.notify();
  assert.equal(count, 1);
  assert.throws(() => subject.subscribe('not a function'), TypeError);
  assert.throws(() => subject.once(null), TypeError);
});

test('Observable: a throwing listener is reported and the next listeners still run', () => {
  const errors = [];
  const subject = new Observable('test', { onError: (error, listener) => errors.push([error.message, listener]) });
  const received = [];
  subject.subscribe(failing);
  subject.subscribe((value) => received.push(value));
  assert.equal(subject.notify('x'), 1, 'one listener completed');
  assert.deepEqual(received, ['x']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0][0], 'broken listener');
  assert.equal(errors[0][1], failing, 'the failing listener is named');
});

test('Observable: a rejected promise of an async listener is reported too', async () => {
  const errors = [];
  const subject = new Observable('test', { onError: (error) => errors.push(error.message) });
  subject.subscribe(async () => { throw new Error('async failure'); });
  subject.notify();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(errors, ['async failure']);
});

test('Observable: the default report names the subject; a failing reporter is ignored', async () => {
  const warnings = await captureWarnings(() => {
    const subject = new Observable('compass-test');
    subject.subscribe(failing);
    subject.notify();
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /\[compass-test\] listener failed/);

  const subject = new Observable('test', { onError: () => { throw new Error('reporter broken'); } });
  let reached = false;
  subject.subscribe(failing);
  subject.subscribe(() => { reached = true; });
  assert.doesNotThrow(() => subject.notify());
  assert.equal(reached, true);
});

test('Observable: unsubscribing during a notification skips that listener; a new one waits for the next', () => {
  const subject = new Observable('test');
  const calls = [];
  let stopB = null;
  const late = () => calls.push('late');
  subject.subscribe(() => {
    calls.push('a');
    stopB();
    subject.subscribe(late);
  });
  stopB = subject.subscribe(() => calls.push('b'));
  subject.notify();
  assert.deepEqual(calls, ['a'], 'b was removed by a, late waits');
  calls.length = 0;
  subject.notify();
  assert.deepEqual(calls, ['a', 'late']);
});

test('Observable: once() runs a listener for the next notification only', () => {
  const subject = new Observable('test');
  const calls = [];
  subject.once((value) => calls.push(value));
  const cancel = subject.once((value) => calls.push(`never ${value}`));
  cancel();
  subject.notify(1);
  subject.notify(2);
  assert.deepEqual(calls, [1]);
  assert.equal(subject.listenerCount, 0);
});

// ===========================================================================
// The subjects of the app
// ===========================================================================

test('Compass: a broken listener does not stop the heading reaching the others', async () => {
  const fakeWindow = new EventTarget();
  fakeWindow.DeviceOrientationEvent = class {};
  const saved = { window: globalThis.window, screen: globalThis.screen };
  globalThis.window = fakeWindow;
  globalThis.screen = { orientation: { angle: 0 } };
  try {
    const compass = new Compass();
    assert.ok(compass instanceof Observable);
    const headings = [];
    compass.subscribe(failing);
    compass.subscribe((heading, source) => headings.push([heading, source]));
    assert.equal(await compass.start(), true);
    const warnings = await captureWarnings(() => {
      // Phone upright, back camera facing magnetic north
      const event = new Event('deviceorientationabsolute');
      Object.assign(event, { alpha: 0, beta: 90, gamma: 0, absolute: true });
      fakeWindow.dispatchEvent(event);
    });
    compass.stop();
    assert.equal(headings.length, 1);
    assert.equal(headings[0][1], compass);
    assert.ok(Math.abs(headings[0][0] - 3.5) < 1e-6, 'magnetic north + declination of Tunis');
    assert.match(warnings[0], /\[compass\] listener failed/);
  } finally {
    globalThis.window = saved.window;
    globalThis.screen = saved.screen;
  }
});

test('GpsTracker: fixes, errors and stop reach every listener', async () => {
  let watcher = null;
  const geolocation = {
    watchPosition: (success, failure) => { watcher = { success, failure }; return 7; },
    clearWatch: (id) => { assert.equal(id, 7); }
  };
  Object.defineProperty(globalThis.navigator, 'geolocation', { value: geolocation, configurable: true });
  try {
    const gps = new GpsTracker({ toLocal: (lat, lon) => [(lon - 10) * 1000, (lat - 36) * 1000] });
    const seen = [];
    gps.subscribe(failing);
    gps.subscribe((fix, error) => seen.push({ fix, error }));
    const warnings = await captureWarnings(() => {
      gps.start();
      assert.equal(gps.isRunning, true);
      watcher.success({ coords: { latitude: 36.001, longitude: 10.002, accuracy: 8, heading: null, speed: 0 }, timestamp: 5 });
      watcher.failure({ code: 3, message: 'timeout' });
      gps.stop();
    });
    assert.equal(seen.length, 3);
    assert.ok(Math.abs(seen[0].fix.x - 2) < 1e-6 && Math.abs(seen[0].fix.y - 1) < 1e-6, 'converted to the campus frame');
    assert.equal(seen[0].fix.accuracy, 8);
    assert.equal(seen[1].error.code, 3);
    assert.deepEqual(seen[2], { fix: null, error: seen[1].error }, 'stop: no fix any more');
    assert.equal(gps.isRunning, false);
    assert.equal(warnings.length, 3, 'the broken listener was reported each time');
  } finally {
    delete globalThis.navigator.geolocation;
  }
});

/** localStorage stand-in. */
class MemoryStorage {
  constructor(entries = {}) { this.entries = { ...entries }; }
  getItem(key) { return Object.hasOwn(this.entries, key) ? this.entries[key] : null; }
  setItem(key, value) { this.entries[key] = String(value); }
  removeItem(key) { delete this.entries[key]; }
}

test('SurveyStore: entries are saved, reloaded and undone; a broken listener does not stop the save', async () => {
  const storage = new MemoryStorage();
  const survey = new SurveyStore({ storage });
  let changes = 0;
  survey.subscribe(failing);
  survey.subscribe(() => changes++);
  await captureWarnings(() => {
    survey.nameRoom('A1-07', '  Salle B12 ');
    survey.addPassage({ level: 1, from: [1.234, 2.345], to: [3.456, 4.567], note: 'porte' });
  });
  assert.equal(changes, 2);
  assert.equal(survey.count, 2);
  assert.equal(survey.names['A1-07'], 'Salle B12', 'trimmed');
  assert.deepEqual(survey.passages[0], { level: 1, from: [1.23, 2.35], to: [3.46, 4.57], width: 1, note: 'porte' });

  const reloaded = new SurveyStore({ storage });
  assert.deepEqual(reloaded.names, { 'A1-07': 'Salle B12' });
  assert.equal(reloaded.passages.length, 1);

  await captureWarnings(() => {
    assert.equal(survey.undo(), true);
    assert.equal(survey.undo(), true);
  });
  assert.equal(survey.undo(), false, 'nothing left to undo');
  assert.equal(survey.count, 0);
  assert.equal(JSON.parse(storage.getItem(SURVEY_STORAGE_KEY)).passages.length, 0);
  const corrections = survey.toCorrections();
  assert.deepEqual(corrections.names, {});
  assert.ok(corrections.exported);
});

test('SurveyStore: corrupt or missing storage starts empty', () => {
  const corrupt = new SurveyStore({ storage: new MemoryStorage({ [SURVEY_STORAGE_KEY]: '{not json' }) });
  assert.equal(corrupt.count, 0);
  const wrongTypes = new SurveyStore({ storage: new MemoryStorage({ [SURVEY_STORAGE_KEY]: '{"names":3,"passages":"x"}' }) });
  assert.deepEqual(wrongTypes.names, {});
  assert.deepEqual(wrongTypes.passages, []);
  const none = new SurveyStore({ storage: null });
  none.nameRoom('B0-01', 'Labo');
  assert.equal(none.count, 1, 'kept in memory');
});

test('AccessControl: a broken listener does not stop the route update of the others', async () => {
  const access = new AccessControl(loadTestBuilding());
  assert.ok(access instanceof Observable);
  const seen = [];
  access.subscribe(failing);
  access.subscribe((source) => seen.push(source.version));
  const door = access.buildingMap.doors[0];
  const warnings = await captureWarnings(() => access.setDoorMode(door.id, DOOR_MODE.CLOSED));
  assert.deepEqual(seen, [1]);
  assert.equal(access.isDoorOpen(door.id), false);
  assert.match(warnings[0], /\[access\] listener failed/);
});

/** WebSocket stand-in for a broker that accepts every connection. */
class BrokerSocket {
  static last = null;
  constructor(url, protocols) {
    this.url = url;
    this.protocols = protocols;
    this.readyState = 0;
    this.sent = [];
    BrokerSocket.last = this;
    queueMicrotask(() => { this.readyState = 1; if (this.onopen) this.onopen(); });
  }
  send(bytes) {
    this.sent.push(bytes);
    if (bytes[0] === 0x10) queueMicrotask(() => this.receive(new Uint8Array([0x20, 2, 0, 0]))); // CONNECT → CONNACK
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.onclose) this.onclose();
  }
  receive(bytes) {
    this.onmessage({ data: new Uint8Array(bytes).buffer });
  }
}

test('LinkChannel: a broken listener no longer drops the phone message for the others', async () => {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = BrokerSocket;
  const channel = new LinkChannel('ABCDEFGH', 'pc');
  try {
    assert.ok(channel instanceof Observable);
    const broker = await channel.open();
    assert.match(broker, /^wss:\/\//);
    const messages = [];
    channel.subscribe(failing);
    channel.subscribe((message) => messages.push(message));
    const socket = BrokerSocket.last;
    const warnings = await captureWarnings(() => {
      socket.receive(publishPacket(topicsOf('ABCDEFGH').phone, JSON.stringify({ v: 1, t: 'hello', device: 'android' })));
      socket.receive(publishPacket(topicsOf('ABCDEFGH').phone, '{"t":"pose","p":[1,2],"q":[0,0,0,1]}')); // malformed: dropped
    });
    assert.deepEqual(messages, [{ v: 1, t: 'hello', device: 'android' }]);
    assert.match(warnings[0], /\[link-pc\] listener failed/);
    channel.close();
    assert.equal(channel.connected, false);
  } finally {
    channel.close(); // its timers would keep the test run alive after a failure
    globalThis.WebSocket = original;
  }
});

test('QrScanner: onDetect keeps one callback (v4), subscribe adds observers', async () => {
  const log = console.log;
  console.log = () => {};
  let scanner;
  try {
    scanner = new QrScanner(); // no BarcodeDetector in Node: jsQR back-end, no error
  } finally {
    console.log = log;
  }
  assert.ok(scanner instanceof Observable);
  const calls = [];
  scanner.onDetect((value) => calls.push(`first ${value}`));
  const stopSecond = scanner.onDetect((value) => calls.push(`second ${value}`));
  scanner.subscribe((value) => calls.push(`observer ${value}`));
  scanner.notify('ACCUEIL');
  stopSecond();
  scanner.notify('B2-05');
  scanner.onDetect(null);
  assert.deepEqual(calls, ['second ACCUEIL', 'observer ACCUEIL', 'observer B2-05']);
  assert.equal(scanner.isScanning, false);
});

test('DetectionFilter: the same code is reported once per 2 s, another code at once', () => {
  let now = 0;
  const filter = new DetectionFilter({ cooldownMs: 2000, now: () => now });
  assert.equal(filter.accept('ACCUEIL'), true);
  now = 1000;
  assert.equal(filter.accept('ACCUEIL'), false, 'still in view');
  assert.equal(filter.accept('B2-05'), true, 'another code');
  assert.equal(filter.accept('ACCUEIL'), true, 'back to the first one');
  now = 1500;
  assert.equal(filter.accept('ACCUEIL'), false);
  now = 3600;
  assert.equal(filter.accept('ACCUEIL'), true, 'cool-down over');
  filter.reset();
  assert.equal(filter.accept('ACCUEIL'), true, 'new scan session');
  assert.equal(filter.accept(''), false);
  assert.equal(filter.accept(null), false);
});

test('ScreenWakeLock: a broken listener does not stop the state reaching the others', async () => {
  const sentinel = Object.assign(new EventTarget(), {
    released: false,
    async release() { this.released = true; this.dispatchEvent(new Event('release')); }
  });
  const lock = new ScreenWakeLock({
    navigator: { wakeLock: { request: async () => sentinel } },
    document: { visibilityState: 'visible' }
  });
  assert.ok(lock instanceof Observable);
  const states = [];
  lock.subscribe(failing);
  lock.subscribe((state) => states.push(state.held));
  const warnings = await captureWarnings(async () => {
    assert.equal(await lock.acquire('camera'), true);
    await lock.release('camera');
  });
  assert.deepEqual(states, [true, false]);
  assert.ok(warnings.every((text) => /\[wake-lock\] listener failed/.test(text)));
});
