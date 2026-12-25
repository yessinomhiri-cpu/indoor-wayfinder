/**
 * ==========================================================================
 * Module       : tests/phone-requests.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the phone's requests to the PC
 *                (link/phone-requests.mjs): what a scanned QR card sends,
 *                the resends until the answer (MQTT QoS 0 may lose one),
 *                the PC's answer to a repeat, the two-tap emergency button
 *                and the lines shown on the phone.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RequestRetry, RepeatReplies, ConfirmTap, checkpointMessage, requestKind, checkpointReplyText, giveUpText,
  RETRY_EVERY_MS, RETRY_TRIES, TRIP_TRIES, CONFIRM_WITHIN_MS, REPLY_KEPT_MS
} from '../link/phone-requests.mjs';
import { withGlobals } from './fake-dom.mjs';

test('checkpointMessage: a printed card or a place link; never a web link, the pairing QR or a sentence', () => {
  assert.deepEqual(checkpointMessage('ESCALIER_B2'), { t: 'checkpoint', code: 'ESCALIER_B2' });
  assert.deepEqual(checkpointMessage('  b2-05 \n'), { t: 'checkpoint', code: 'b2-05' });
  assert.deepEqual(checkpointMessage('https://example.org/app/?depart=ACCUEIL&destination=B2-05'), { t: 'checkpoint', code: 'ACCUEIL' });
  assert.equal(checkpointMessage('https://example.org/app/phone.html?room=ABCDEFGH&b=1'), null, 'the pairing QR');
  assert.equal(checkpointMessage('https://www.example.org/'), null);
  assert.equal(checkpointMessage(''), null);
  assert.equal(checkpointMessage(null), null);
  assert.equal(checkpointMessage('X'.repeat(65)), null, 'longer than a place code');
  assert.equal(checkpointMessage('Bonjour à tous'), null);
});

test('requestKind: a request and its answers belong together', () => {
  for (const t of ['checkpoint', 'checkpoint-ok', 'checkpoint-unknown']) assert.equal(requestKind({ t }), 'checkpoint');
  for (const t of ['emergency', 'emergency-route', 'emergency-none']) assert.equal(requestKind({ t }), 'emergency');
  for (const t of ['trip', 'trip-ok']) assert.equal(requestKind({ t }), 'trip');
  assert.equal(requestKind({ t: 'pose' }), null);
  assert.equal(requestKind(null), null);
});

test('RequestRetry: sent at once and every 2.5 s until the answer; given up after three tries', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const sent = [];
    const given = [];
    const retry = new RequestRetry({ send: (message) => { sent.push(message); return true; }, onGiveUp: (message) => given.push(message) });
    const scan = retry.start({ t: 'checkpoint', code: 'ESCALIER_B2' });
    assert.deepEqual(scan, { t: 'checkpoint', code: 'ESCALIER_B2', id: 1 });
    assert.deepEqual(sent, [scan]);
    assert.equal(retry.isPending('checkpoint'), true);
    t.mock.timers.tick(RETRY_EVERY_MS);
    assert.deepEqual(sent, [scan, scan], 'sent again, same id');
    assert.deepEqual(retry.answered({ t: 'checkpoint-ok', id: 1, code: 'ESCALIER_B2' }), scan);
    assert.equal(retry.isPending('checkpoint'), false);
    assert.equal(retry.answered({ t: 'checkpoint-ok', id: 1, code: 'ESCALIER_B2' }), null, 'the answer to the resend: taken once');
    t.mock.timers.tick(RETRY_EVERY_MS * 5);
    assert.equal(sent.length, 2, 'nothing more after the answer');

    // Never answered: three sends, then the give-up
    const emergency = retry.start({ t: 'emergency' });
    assert.equal(emergency.id, 2);
    // One interval at a time: a timer set during a tick runs from the tick's end
    for (let i = 1; i < RETRY_TRIES; i++) t.mock.timers.tick(RETRY_EVERY_MS);
    assert.equal(sent.filter((message) => message.t === 'emergency').length, RETRY_TRIES);
    assert.deepEqual(given, []);
    t.mock.timers.tick(RETRY_EVERY_MS);
    assert.deepEqual(given, [emergency]);
    assert.equal(retry.isPending('emergency'), false);
    // A late evacuation route is still better than none (taken once)
    assert.deepEqual(retry.answered({ t: 'emergency-route', id: 2, exit: 'Entrée principale', distance: 142 }), emergency);
    assert.equal(retry.answered({ t: 'emergency-route', id: 2, exit: 'Entrée principale', distance: 142 }), null);
  } finally {
    t.mock.timers.reset();
  }
});

test('RequestRetry: a trip is tried longer than a scan, and says what to do when it is given up', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const sent = [];
    const given = [];
    const retry = new RequestRetry({ send: (message) => { sent.push(message); return true; }, onGiveUp: (message) => given.push(message) });
    const trip = retry.start({ t: 'trip', start: 'ACCUEIL', destination: 'B2-05' }, { tries: TRIP_TRIES });
    const scan = retry.start({ t: 'checkpoint', code: 'BUVETTE' });
    for (let i = 0; i < RETRY_TRIES; i++) t.mock.timers.tick(RETRY_EVERY_MS);
    assert.deepEqual(given, [scan], 'the scan is given up, the trip goes on');
    for (let i = RETRY_TRIES; i < TRIP_TRIES; i++) t.mock.timers.tick(RETRY_EVERY_MS);
    assert.deepEqual(given, [scan, trip]);
    assert.equal(sent.filter((message) => message.t === 'trip').length, TRIP_TRIES);
    assert.match(giveUpText(trip), /gardez sa page ouverte.*repart dès qu’il répond/);
    // The next choice is a new request
    assert.equal(retry.start({ t: 'trip', start: 'ACCUEIL' }).id, trip.id + 2);
  } finally {
    t.mock.timers.reset();
  }
});

test('RequestRetry: a new scan replaces the one before; kinds are independent; cancelAll stops all', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const sent = [];
    const given = [];
    const retry = new RequestRetry({ send: (message) => { sent.push(message); return false; }, onGiveUp: (message) => given.push(message) });
    const old = retry.start({ t: 'checkpoint', code: 'BUVETTE' });
    const latest = retry.start({ t: 'checkpoint', code: 'ESCALIER_B2' });
    t.mock.timers.tick(RETRY_EVERY_MS);
    assert.deepEqual(sent.map((message) => message.code), ['BUVETTE', 'ESCALIER_B2', 'ESCALIER_B2'], 'the old scan is not resent');
    assert.equal(retry.answered({ t: 'checkpoint-ok', id: old.id }), null, 'an answer to the replaced scan');
    assert.equal(retry.isPending('checkpoint'), true);

    const emergency = retry.start({ t: 'emergency' });
    assert.ok(retry.answered({ t: 'checkpoint-unknown', id: latest.id, code: 'ESCALIER_B2' }));
    assert.equal(retry.isPending('emergency'), true, 'the other kind goes on');
    retry.cancelAll();
    assert.equal(retry.isPending('emergency'), false);
    t.mock.timers.tick(RETRY_EVERY_MS * 10);
    assert.deepEqual(given, [], 'cancelled: no give-up');
    assert.equal(retry.answered({ t: 'emergency-none', id: emergency.id }), null, 'nor a late answer');
  } finally {
    t.mock.timers.reset();
  }
});

test('RequestRetry: the default timers are called unbound (browsers throw « Illegal invocation » otherwise)', async () => {
  const calls = [];
  const strict = (name, run) => function timer(...args) {
    if (this !== undefined && this !== globalThis) throw new TypeError(`Illegal invocation (${name})`);
    return run(...args);
  };
  await withGlobals({
    setTimeout: strict('setTimeout', (fn, ms) => { calls.push(ms); return 7; }),
    clearTimeout: strict('clearTimeout', (id) => { calls.push(`clear ${id}`); })
  }, () => {
    const retry = new RequestRetry({ send: () => true });
    const request = retry.start({ t: 'emergency' });
    retry.answered({ t: 'emergency-none', id: request.id });
  });
  assert.deepEqual(calls, [RETRY_EVERY_MS, 'clear 7']);
});

test('RepeatReplies: the same request id gets the same answer for 30 s; a new id is a new request', () => {
  const clock = { time: 0 };
  const replies = new RepeatReplies({ now: () => clock.time });
  const request = { t: 'checkpoint', code: 'ESCALIER_B2', id: 4 };
  assert.equal(replies.get(request), null);
  const reply = { t: 'checkpoint-ok', id: 4, code: 'ESCALIER_B2' };
  assert.equal(replies.put(request, reply), reply);
  assert.equal(replies.get({ ...request }), reply, 'a resend');
  assert.equal(replies.get({ t: 'emergency', id: 4 }), null, 'another kind');
  assert.equal(replies.get({ ...request, id: 5 }), null, 'a new scan');
  clock.time = REPLY_KEPT_MS + 1;
  assert.equal(replies.get(request), null, 'forgotten after 30 s');
  // Without an id (a phone of v4): never kept
  replies.put({ t: 'emergency' }, { t: 'emergency-none' });
  assert.equal(replies.get({ t: 'emergency' }), null);
  assert.equal(RepeatReplies.keyOf({ t: 'emergency', id: 2 }), 'emergency:2');
  assert.equal(RepeatReplies.keyOf({ t: 'pose', id: 2 }), null);
  replies.put(request, reply);
  replies.clear();
  assert.equal(replies.get(request), null);
});

test('ConfirmTap: a second tap within 4 s confirms; a late one arms again', () => {
  const clock = { time: 0 };
  const tap = new ConfirmTap({ now: () => clock.time });
  assert.equal(tap.armed, false);
  assert.equal(tap.tap(), 'armed');
  assert.equal(tap.armed, true);
  clock.time += CONFIRM_WITHIN_MS;
  assert.equal(tap.tap(), 'confirmed');
  assert.equal(tap.armed, false);
  assert.equal(tap.tap(), 'armed', 'a third tap starts again');
  clock.time += CONFIRM_WITHIN_MS + 1;
  assert.equal(tap.armed, false, 'expired');
  assert.equal(tap.tap(), 'armed', 'too late: armed again, not confirmed');
  tap.reset();
  assert.equal(tap.armed, false);
  assert.equal(tap.tap(), 'armed');
});

test('lines on the phone: the PC\'s answers and the give-up', () => {
  assert.equal(
    checkpointReplyText({ t: 'checkpoint-ok', code: 'ESCALIER_B2', name: 'Escalier Bloc B (2)', levelName: 'Rez-de-chaussée' }),
    '✅ Position recalée : Escalier Bloc B (2) (Rez-de-chaussée)'
  );
  assert.equal(checkpointReplyText({ t: 'checkpoint-ok', code: 'X1' }), '✅ Position recalée : X1');
  assert.equal(checkpointReplyText({ t: 'checkpoint-unknown', code: 'Z9' }), 'Ce QR (« Z9 ») n’est pas un lieu de ce bâtiment : scannez une carte du parcours.');
  assert.equal(checkpointReplyText({ t: 'status' }), '');
  assert.equal(checkpointReplyText(null), '');
  assert.match(giveUpText({ t: 'emergency', id: 3 }), /^🚨 Le PC ne répond pas : suivez les panneaux « Sortie »/);
  assert.match(giveUpText({ t: 'emergency' }), /Jamais l’ascenseur\.$/);
  assert.match(giveUpText({ t: 'checkpoint', code: 'A' }), /scannez la carte à nouveau\.$/);
});
