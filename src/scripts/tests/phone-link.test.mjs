/**
 * ==========================================================================
 * Module       : tests/phone-link.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.4.0
 * Description  : Node tests of the phone ↔ PC link: MQTT packet encoding and
 *                stream splitting (link/mqtt-socket), room codes, topics and
 *                messages (link/phone-link), and the calibration from the
 *                phone's AR pose to the plan (guidance/phone-pose).
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeLength, connectPacket, subscribePacket, publishPacket, readPackets, parsePublish, PACKET
} from '../link/mqtt-socket.mjs';
import { createRoomCode, isRoomCode, topicsOf, phoneUrl, poseMessage, parseMessage } from '../link/phone-link.mjs';
import { PhoneCalibration, headingOfQuaternion } from '../guidance/phone-pose.mjs';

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
