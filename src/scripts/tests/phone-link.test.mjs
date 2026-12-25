/**
 * ==========================================================================
 * Module       : tests/phone-link.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the phone ↔ PC link: MQTT packet encoding and
 *                stream splitting (link/mqtt-socket), room codes, topics and
 *                messages (link/phone-link), and the calibration from the
 *                phone's AR pose to the plan (guidance/phone-pose).
 *                v5.0: the hello carries the device family only, malformed
 *                relay messages are dropped, and MqttSocket (with a fake
 *                WebSocket) keeps the other packets of a frame when a
 *                handler fails and frees the socket when the broker refuses.
 *                Sprint 10: the watchdog closes a connection the broker no
 *                longer answers (once), and the new messages (ping / pong,
 *                QR checkpoint, emergency route, request ids) are checked.
 *                v5.1: the QR holds the room only (both relays are used,
 *                see tests/link-relays.test.mjs), the trip chosen on the
 *                phone is checked, a slow broker has 15 s to answer.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeLength, connectPacket, subscribePacket, publishPacket, readPackets, parsePublish, PACKET, MqttSocket,
  KEEP_ALIVE_PING_MS, DEAD_AFTER_MS, CONNECT_TIMEOUT_MS
} from '../link/mqtt-socket.mjs';
import {
  createRoomCode, isRoomCode, topicsOf, phoneUrl, poseMessage, parseMessage,
  deviceFamily, helloMessage, deviceLabel, isWellFormed
} from '../link/phone-link.mjs';
import { PhoneCalibration, MotionPredictor, FOLLOW_RATE, floorOf, headingOfQuaternion } from '../guidance/phone-pose.mjs';

test('MQTT remaining length (1 to 3 bytes)', () => {
  assert.deepEqual(encodeLength(0), [0]);
  assert.deepEqual(encodeLength(127), [127]);
  assert.deepEqual(encodeLength(128), [0x80, 0x01]);
  assert.deepEqual(encodeLength(16383), [0xff, 0x7f]);
  assert.deepEqual(encodeLength(16384), [0x80, 0x80, 0x01]);
});

test('MQTT CONNECT, SUBSCRIBE and PUBLISH packets', () => {
  const connect = connectPacket('iw-pc', 30);
  assert.equal(connect[0], 0x10);
  assert.deepEqual([...connect.slice(2, 8)], [0, 4, 77, 81, 84, 84]); // "MQTT"
  assert.equal(connect[8], 4);       // protocol level 3.1.1
  assert.equal(connect[9], 0x02);    // clean session
  const subscribe = subscribePacket(7, 'a/b');
  assert.equal(subscribe[0], 0x82);
  assert.deepEqual([...subscribe.slice(2)], [0, 7, 0, 3, 97, 47, 98, 0]);
  const publish = publishPacket('a/b', 'hi');
  assert.equal(publish[0], 0x30);
  assert.deepEqual(parsePublish(publish.slice(2)), { topic: 'a/b', payload: 'hi' });
});

test('MQTT stream: several packets in one frame, a packet split over two frames', () => {
  const one = publishPacket('t', 'first');
  const two = publishPacket('t', 'second message');
  const both = new Uint8Array([...one, ...two]);
  const { packets, rest } = readPackets(both);
  assert.equal(packets.length, 2);
  assert.equal(rest.length, 0);
  assert.equal(parsePublish(packets[1].body).payload, 'second message');
  const half = readPackets(both.slice(0, one.length + 3));
  assert.equal(half.packets.length, 1);
  assert.equal(half.rest.length, 3);
  const joined = readPackets(new Uint8Array([...half.rest, ...both.slice(one.length + 3)]));
  assert.equal(joined.packets[0].type, PACKET.PUBLISH);
});

test('room codes, topics, phone URL and messages', () => {
  let seed = 0.1;
  const code = createRoomCode(() => { seed = (seed * 9301 + 0.49297) % 1; return seed; });
  assert.ok(isRoomCode(code), code);
  assert.ok(!isRoomCode('ABC'));
  assert.ok(!isRoomCode('AAAAAAA0'));
  const topics = topicsOf(code);
  assert.notEqual(topics.phone, topics.pc);
  assert.equal(phoneUrl('ABCDEFGH', 'https://example.org/app/'), 'https://example.org/app/phone.html?room=ABCDEFGH');
  // From the page of the PC, whatever it was opened with
  assert.equal(phoneUrl('ABCDEFGH', 'https://example.org/app/index.html?debug#top'), 'https://example.org/app/phone.html?room=ABCDEFGH');
  const message = poseMessage({ position: { x: 1.23456, y: 1.4, z: -2 }, orientation: { x: 0, y: 0.70710678, z: 0, w: 0.70710678 } });
  assert.deepEqual(message.p, [1.235, 1.4, -2]);
  assert.equal(parseMessage(JSON.stringify(message)).t, 'pose');
  assert.equal(parseMessage('not json'), null);
  assert.equal(parseMessage('{"x":1}'), null);
});

test('calibration with the compass: walking ahead goes along the heading on the plan', () => {
  const calibration = new PhoneCalibration({ x: 10, y: 20, level: 0 }, 3.6);
  const facingAhead = [0, 0, 0, 1];   // AR heading 0°
  calibration.calibrate({ p: [0, 1.5, 0], q: facingAhead }, 90, 0); // phone facing east
  assert.equal(calibration.source, 'boussole');
  // 2 m ahead in AR (−z) → 2 m east on the plan
  const ahead = calibration.toBuilding({ p: [0, 1.5, -2], q: facingAhead });
  assert.ok(Math.abs(ahead.x - 12) < 1e-9 && Math.abs(ahead.y - 20) < 1e-9, JSON.stringify(ahead));
  assert.ok(Math.abs(ahead.bearing - 90) < 1e-9);
  // 1 m to the right in AR (+x) → 1 m south
  const right = calibration.toBuilding({ p: [1, 1.5, 0], q: facingAhead });
  assert.ok(Math.abs(right.x - 10) < 1e-9 && Math.abs(right.y - 19) < 1e-9, JSON.stringify(right));
  // 3.6 m up → next floor
  assert.equal(calibration.toBuilding({ p: [0, 5.1, 0], q: facingAhead }).level, 1);
});

test('calibration without compass uses the route direction; « recaler » keeps the walker in place', () => {
  const calibration = new PhoneCalibration({ x: 0, y: 0, level: 1 }, 3.6);
  calibration.calibrate({ p: [0, 0, 0], q: [0, 0, 0, 1] }, null, 0); // asked to face north
  assert.equal(calibration.source, 'direction du trajet');
  const s = Math.SQRT1_2;
  const turnedRight = [0, -s, 0, s];  // AR heading 90°
  assert.equal(Math.round(headingOfQuaternion(turnedRight)), 90);
  const before = calibration.toBuilding({ p: [0, 0, -3], q: turnedRight }); // 3 m north, now facing east
  assert.ok(Math.abs(before.y - 3) < 1e-9);
  assert.equal(Math.round(before.bearing), 90);
  calibration.align({ p: [0, 0, -3], q: turnedRight }, 180); // the corridor actually goes south
  const after = calibration.toBuilding({ p: [0, 0, -3], q: turnedRight });
  assert.ok(Math.abs(after.x - before.x) < 1e-9 && Math.abs(after.y - before.y) < 1e-9);
  assert.equal(Math.round(after.bearing), 180);
  assert.ok(Math.abs(after.yaw + Math.PI) < 1e-9);
});

test('climbing: the height follows the phone; the floor changes once past the landing, without flicker', () => {
  const still = [0, 0, 0, 1];
  const calibration = new PhoneCalibration({ x: 0, y: 0, level: 1 }, 3.6);
  calibration.calibrate({ p: [0, 1.4, 0], q: still }, null, 0);
  const at = (rise) => { const { level, height } = calibration.toBuilding({ p: [0, 1.4 + rise, 0], q: still }); return [level, Math.round(height * 100) / 100]; };
  assert.deepEqual(at(0), [1, 3.6]);
  assert.deepEqual(at(0.9), [1, 4.5], 'on the steps');
  // On the landing, half-way: the phone moves up and down in the hand
  for (const wobble of [0.02, -0.05, 0.12, -0.1, 0.2]) assert.equal(at(1.8 + wobble)[0], 1);
  assert.deepEqual(at(2.1), [2, 5.7]);
  for (const wobble of [0.02, -0.05, 0.12, -0.1, -0.2]) assert.equal(at(1.8 + wobble)[0], 2);
  assert.deepEqual(at(1.5), [1, 5.1], 'back down');
  assert.deepEqual(at(-3.6), [0, 0], 'two floors lower');
  assert.equal(floorOf(9 * 3.6, 0, 3.6), 9, 'any floor at once');

  // « Recaler » on a staircase keeps the height; so does a figure standing on the steps
  calibration.align({ p: [0, 1.4 + 0.9, 0], q: still }, 45);
  assert.deepEqual(at(0.9), [1, 4.5]);
  assert.deepEqual(at(0), [1, 3.6]);
  const onSteps = new PhoneCalibration({ x: 0, y: 0, level: 0, height: 0.9 }, 3.6);
  onSteps.calibrate({ p: [0, 1.4, 0], q: still }, null, 0);
  assert.equal(onSteps.toBuilding({ p: [0, 1.4, 0], q: still }).height, 0.9);
});

/**
 * Walk replay: poses every 66 ms (±10 ms) arriving 50 ms late, a 60 fps
 * render easing toward the prediction, as in the PC's walk.
 */
function replayWalk({ predict, distance = 3.6, speed = 1.2 }) {
  const predictor = new MotionPredictor();
  const walkEnd = (distance / speed) * 1000;
  const truth = (t) => Math.min(distance, Math.max(0, (t / 1000) * speed));
  const arrivals = [];
  let seed = 7;
  const jitter = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 20; };
  for (let t = -500; t < walkEnd + 2500; t += 66 + jitter()) arrivals.push({ phoneMs: t, at: t + 50 });
  let walker = 0;
  let next = 0;
  const behind = [];
  let overshoot = 0;
  for (let now = -400; now < walkEnd + 2500; now += 1000 / 60) {
    while (next < arrivals.length && arrivals[next].at <= now) {
      const a = arrivals[next++];
      predictor.push({ x: 0, y: truth(a.phoneMs), level: 0, yaw: 0 }, a.phoneMs, a.at);
    }
    const target = predict ? predictor.predict(now) : predictor.last && predictor.last.sample;
    if (target) walker += (target.y - walker) * Math.min(1, (1 / 60) * FOLLOW_RATE);
    if (now > 1000 && now < walkEnd) behind.push(truth(now) - walker);
    if (now > walkEnd) overshoot = Math.max(overshoot, walker - distance);
  }
  const mean = behind.reduce((a, b) => a + b, 0) / behind.length;
  return { mean, worst: Math.max(...behind.map(Math.abs)), overshoot, final: walker };
}

test('walk replay: the walker keeps up with a walking phone and stops where it stops', () => {
  const plain = replayWalk({ predict: false });
  const predicted = replayWalk({ predict: true });
  // Without prediction the walker trails ~0.2 m (0.3 m measured in the real page with the old easing)
  assert.ok(plain.mean > 0.1, JSON.stringify(plain));
  console.log('without prediction', JSON.stringify(plain), '| with prediction', JSON.stringify(predicted));
  assert.ok(Math.abs(predicted.mean) < 0.05, JSON.stringify(predicted));
  assert.ok(predicted.worst < 0.12, JSON.stringify(predicted));
  assert.ok(predicted.overshoot < 0.12, JSON.stringify(predicted)); // worst case: a phone stopping dead (people slow down)
  assert.ok(Math.abs(predicted.final - 3.6) < 0.005, JSON.stringify(predicted)); // proportional: 3.6 m walked → 3.6 m in 3D
});

test('prediction is bounded when the poses stop (no runaway walker)', () => {
  const predictor = new MotionPredictor();
  for (let t = 0; t <= 1000; t += 100) predictor.push({ x: t / 1000, y: 0, level: 0, yaw: 0 }, t, t + 50);
  const soon = predictor.predict(1100);
  const later = predictor.predict(3000);
  const muchLater = predictor.predict(9000);
  assert.ok(soon.x > 0.99 && soon.x < 1.25, JSON.stringify(soon));
  // Holds at most maxLead (0.3 s × 1 m/s) ahead, and stays there
  assert.ok(later.x - predictor.last.sample.x <= 0.3 + 1e-9, JSON.stringify(later));
  assert.ok(Math.abs(muchLater.x - later.x) < 1e-9);
});

test('pose bursts lost by the broker: the walker does not judder', () => {
  // Measured on the public broker at 15 poses/s: ~0.4 s without a pose every
  // second. Snapping back to the last pose in each gap drew a 21.7 m walk as
  // 33 m of back-and-forth. Now: a path close to the distance walked.
  const predictor = new MotionPredictor();
  let walker = null;
  let drawn = 0;
  let back = 0;
  const speed = 1.2;
  for (let now = 0; now <= 10000; now += 1000 / 60) {
    const t = Math.floor(now / 100) * 100;            // a pose every 100 ms…
    if (t === now - (now % 100) && now % 100 < 1000 / 60 && t % 1000 < 600) {
      predictor.push({ x: (t / 1000) * speed, y: 0, level: 0, yaw: 0 }, t, now);  // …but none for 0.4 s each second
    }
    const target = predictor.predict(now);
    if (!target) continue;
    const next = walker == null ? target.x : walker + (target.x - walker) * Math.min(1, FOLLOW_RATE / 60);
    if (walker != null) {
      drawn += Math.abs(next - walker);
      if (next < walker) back += walker - next;
    }
    walker = next;
  }
  const walked = predictor.last.sample.x;
  assert.ok(drawn < walked * 1.12, `drawn ${drawn.toFixed(2)} m for ${walked.toFixed(2)} m walked`);
  assert.ok(back < 0.5, `went back ${back.toFixed(2)} m`);
});

// ---------------------------------------------------------------------------
// v5.0 — privacy, validation, robustness
// ---------------------------------------------------------------------------

test('hello: only the device family travels on the public relay', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  const hello = helloMessage(ua);
  assert.deepEqual(hello, { t: 'hello', device: 'android', choose: true });
  assert.ok(!JSON.stringify(hello).includes('Pixel'), 'no phone model on the relay');
  assert.equal(deviceFamily('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'ios');
  assert.equal(deviceFamily(undefined), 'other');
  assert.equal(deviceLabel({ t: 'hello', device: 'android' }), 'Android');
  assert.equal(deviceLabel({ t: 'hello', device: 'ios' }), 'iPhone / iPad');
  // A phone still on v4.x sends its user agent: still named
  assert.equal(deviceLabel({ t: 'hello', ua }), 'Android');
  assert.equal(deviceLabel({ t: 'hello' }), 'navigateur mobile');
});

test('messages: a pose that is not made of finite numbers is dropped before the calibration', () => {
  const good = { t: 'pose', p: [0, 1.4, -2], q: [0, 0, 0, 1], ts: 1234, tracking: true };
  assert.ok(isWellFormed(good));
  assert.equal(parseMessage(JSON.stringify(good)).t, 'pose');
  assert.equal(parseMessage(JSON.stringify({ ...good, p: [0, 1] })), null);
  assert.equal(parseMessage(JSON.stringify({ ...good, p: ['0', 1, 2] })), null);
  assert.equal(parseMessage(JSON.stringify({ ...good, p: [NaN, 1, 2] })), null, 'NaN becomes null in JSON');
  assert.equal(parseMessage(JSON.stringify({ ...good, q: null })), null);
  assert.equal(parseMessage(JSON.stringify({ t: 'pose' })), null, 'a pose without pose');
  assert.equal(parseMessage(JSON.stringify({ t: 'align', p: [0, 0, 0], q: [0, 0, 0, 1], ts: 'soon' })), null);
  assert.equal(parseMessage(JSON.stringify({ t: 'calibrate', p: [0, 0, 0], q: [0, 0, 0, 1], heading: 12, fovY: 60 })).t, 'calibrate');
  assert.equal(parseMessage('{"t":"status","instruction":"Tout droit"}').t, 'status');
  assert.equal(parseMessage(JSON.stringify({ t: 'x'.repeat(40) })), null);
  assert.equal(parseMessage('[1, 2]'), null);
  assert.equal(parseMessage('null'), null);
});

/** Browser WebSocket stand-in: opens at once, records what is sent. */
class FakeWebSocket {
  static last = null;
  constructor(url, protocols) {
    this.url = url;
    this.protocols = protocols;
    this.readyState = 0;
    this.sent = [];
    FakeWebSocket.last = this;
    queueMicrotask(() => { this.readyState = 1; if (this.onopen) this.onopen(); });
  }
  send(bytes) { this.sent.push(bytes); }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.onclose) this.onclose();
  }
  /** Delivers bytes from the broker. */
  receive(...packets) {
    const bytes = new Uint8Array(packets.flatMap((p) => [...p]));
    this.onmessage({ data: bytes.buffer });
  }
}

/** Runs `body` with FakeWebSocket as the global WebSocket. */
async function withFakeWebSocket(body) {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = FakeWebSocket;
  try {
    await body();
  } finally {
    globalThis.WebSocket = original;
  }
}

const CONNACK_OK = new Uint8Array([0x20, 2, 0, 0]);

test('MqttSocket: CONNECT on open, CONNACK resolves, a failing handler keeps the other packets', async () => {
  await withFakeWebSocket(async () => {
    const mqtt = new MqttSocket('wss://relay.test/mqtt', 'iw-test');
    const connected = mqtt.connect(1000);
    await new Promise((resolve) => queueMicrotask(resolve));
    const socket = FakeWebSocket.last;
    assert.deepEqual(socket.protocols, ['mqtt']);
    assert.equal(socket.sent[0][0], 0x10, 'CONNECT first');
    socket.receive(CONNACK_OK);
    await connected;
    assert.equal(mqtt.connected, true);

    const received = [];
    mqtt.subscribe('a', () => { throw new Error('broken listener'); });
    mqtt.subscribe('b', (text) => received.push(text));
    const warn = console.warn;
    console.warn = () => {};
    try {
      // One WebSocket frame, three packets: the failure on 'a' must not drop 'b'
      socket.receive(publishPacket('a', 'one'), publishPacket('b', 'two'), publishPacket('b', 'three'));
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(received, ['two', 'three']);
    mqtt.close();
    assert.equal(socket.readyState, 3);
    assert.equal(mqtt.connected, false);
  });
});

test('MqttSocket: a refused connection rejects and frees the socket', async () => {
  await withFakeWebSocket(async () => {
    const mqtt = new MqttSocket('wss://relay.test/mqtt', 'iw-test');
    const connected = mqtt.connect(1000);
    await new Promise((resolve) => queueMicrotask(resolve));
    const socket = FakeWebSocket.last;
    socket.receive(new Uint8Array([0x20, 2, 0, 5])); // 5 = not authorised
    await assert.rejects(connected, /refus du broker \(5\)/);
    assert.equal(socket.readyState, 3, 'socket closed');
  });
});

test('MqttSocket: no answer → rejected after the time-out', async () => {
  await withFakeWebSocket(async () => {
    const mqtt = new MqttSocket('wss://relay.test/mqtt', 'iw-test');
    await assert.rejects(mqtt.connect(30), /délai dépassé/);
    assert.equal(FakeWebSocket.last.readyState, 3);
  });
});

test('messages of Sprint 10: ping / pong, QR checkpoint, emergency route, request ids', () => {
  assert.equal(parseMessage(JSON.stringify({ v: 1, t: 'ping', n: 3, ts: 1200 })).t, 'ping');
  assert.equal(parseMessage(JSON.stringify({ t: 'pong', n: 3, ts: 1200 })).t, 'pong');
  assert.equal(parseMessage(JSON.stringify({ t: 'ping', n: 'x', ts: 1200 })), null);
  assert.equal(parseMessage(JSON.stringify({ t: 'pong', n: 3 })), null);

  const checkpoint = { t: 'checkpoint', code: 'ESCALIER_B2', id: 4 };
  assert.ok(isWellFormed(checkpoint));
  assert.equal(isWellFormed({ ...checkpoint, code: '' }), false);
  assert.equal(isWellFormed({ ...checkpoint, code: '   ' }), false);
  assert.equal(isWellFormed({ ...checkpoint, code: 42 }), false);
  assert.equal(isWellFormed({ ...checkpoint, code: 'X'.repeat(65) }), false, 'a code of 65 characters');
  assert.equal(isWellFormed({ ...checkpoint, id: 1.5 }), false, 'request ids are integers');
  assert.equal(isWellFormed({ ...checkpoint, id: '4' }), false);
  assert.ok(isWellFormed({ ...checkpoint, p: [0, 1.4, 0], q: [0, 0, 0, 1] }), 'a pose may come with it');
  assert.equal(isWellFormed({ ...checkpoint, p: [0, 1.4], q: [0, 0, 0, 1] }), false, 'but a whole one');

  assert.ok(isWellFormed({ t: 'emergency', id: 1 }));
  const route = { t: 'emergency-route', id: 1, exit: 'Entrée principale', levelName: 'Rez-de-chaussée', distance: 142, floors: 2 };
  assert.ok(isWellFormed(route));
  assert.equal(isWellFormed({ ...route, distance: null }), false);
  assert.equal(isWellFormed({ ...route, exit: undefined }), false);
  assert.ok(isWellFormed({ t: 'emergency-none', id: 1, reason: 'position inconnue' }));
});

test('messages of v5.1: the trip chosen on the phone and the PC\'s answer', () => {
  assert.ok(isWellFormed({ t: 'trip', id: 1, start: 'ACCUEIL', destination: 'B2-05' }));
  assert.ok(isWellFormed({ t: 'trip', id: 1, start: 'ACCUEIL' }), 'one at a time');
  assert.ok(isWellFormed({ t: 'trip', id: 1, start: null, destination: 'B2-05' }));
  assert.equal(isWellFormed({ t: 'trip', id: 1 }), false, 'nothing chosen');
  assert.equal(isWellFormed({ t: 'trip', id: 1, start: '', destination: 'B2-05' }), false);
  assert.equal(isWellFormed({ t: 'trip', id: 1, start: { id: 'ACCUEIL' } }), false);
  assert.equal(isWellFormed({ t: 'trip', id: 1, destination: 'X'.repeat(65) }), false);

  assert.ok(isWellFormed({ t: 'ready', start: null, destination: null }));
  assert.ok(isWellFormed({ t: 'trip-ok', id: 1, start: { id: 'ACCUEIL', name: 'Accueil' }, destination: { name: 'Bureau' }, route: null }));
  assert.equal(isWellFormed({ t: 'trip-ok', id: 1, start: 'Accueil' }), false);
  assert.equal(isWellFormed({ t: 'ready', start: { name: 3 } }), false);
});

test('MqttSocket: a slow broker has 15 s to answer', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1000000 });
  try {
    await withFakeWebSocket(async () => {
      assert.equal(CONNECT_TIMEOUT_MS, 15000);
      const mqtt = new MqttSocket('wss://relay.test/mqtt', 'iw-test');
      const connected = mqtt.connect();
      await new Promise((resolve) => queueMicrotask(resolve));
      t.mock.timers.tick(13000); // measured on the public relay
      FakeWebSocket.last.receive(CONNACK_OK);
      await connected;
      assert.equal(mqtt.connected, true);
      mqtt.close();
    });
  } finally {
    t.mock.timers.reset();
  }
});

test('MqttSocket watchdog: a PINGREQ every 20 s while the broker answers; 50 s of silence ends the connection once', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1000000 });
  try {
    await withFakeWebSocket(async () => {
      const mqtt = new MqttSocket('wss://relay.test/mqtt', 'iw-test');
      let ends = 0;
      mqtt.onclose = () => { ends++; };
      const connected = mqtt.connect(5000);
      await new Promise((resolve) => queueMicrotask(resolve));
      const socket = FakeWebSocket.last;
      socket.receive(CONNACK_OK);
      await connected;
      assert.equal(mqtt.silentFor, 0);

      t.mock.timers.tick(KEEP_ALIVE_PING_MS);
      assert.equal(socket.sent.at(-1)[0], 0xC0, 'PINGREQ');
      socket.receive(new Uint8Array([0xD0, 0])); // PINGRESP
      assert.equal(mqtt.silentFor, 0, 'heard again');

      // Then the broker says nothing more: pings at 40 s and 60 s, closed at 80 s
      const warn = t.mock.method(console, 'warn', () => {});
      t.mock.timers.tick(KEEP_ALIVE_PING_MS);
      t.mock.timers.tick(KEEP_ALIVE_PING_MS);
      assert.equal(mqtt.connected, true, `${mqtt.silentFor} ms of silence: still alive`);
      assert.equal(socket.sent.filter((bytes) => bytes[0] === 0xC0).length, 3);
      t.mock.timers.tick(KEEP_ALIVE_PING_MS);
      assert.ok(mqtt.silentFor > DEAD_AFTER_MS);
      assert.equal(mqtt.connected, false);
      assert.equal(socket.readyState, 3, 'the socket is closed');
      assert.equal(ends, 1, 'onclose once, though the socket close event came too');
      assert.equal(warn.mock.callCount(), 1);

      const sent = socket.sent.length;
      t.mock.timers.tick(KEEP_ALIVE_PING_MS * 3);
      assert.equal(socket.sent.length, sent, 'the pinger stopped');
      assert.equal(ends, 1);
    });
  } finally {
    t.mock.timers.reset();
  }
});

test('MqttSocket: a socket closed by the relay before the CONNACK fails at once, not after the time-out', async () => {
  await withFakeWebSocket(async () => {
    const mqtt = new MqttSocket('wss://relay.test/mqtt', 'iw-test');
    let ends = 0;
    mqtt.onclose = () => { ends++; };
    const connected = mqtt.connect(60000);
    await new Promise((resolve) => queueMicrotask(resolve));
    FakeWebSocket.last.close();
    await assert.rejects(connected, /connexion fermée par le relais/);
    assert.equal(mqtt.connected, false);
    assert.equal(ends, 1);
  });
});
