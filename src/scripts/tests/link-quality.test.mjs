/**
 * ==========================================================================
 * Module       : tests/link-quality.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of the phone ↔ PC link quality:
 *                - LinkQuality (link/link-quality.mjs): round-trip time,
 *                  pings lost, silence, the level shown to the user;
 *                - LinkChannel (link/phone-link.mjs) over an in-memory relay:
 *                  pings answered by the other side and never given to the
 *                  observers, a phone gone quiet, the measure started again
 *                  after a reconnection.
 *                Timers and Date are Node's mock timers.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LinkQuality, QUALITY, PING_EVERY_MS, PONG_TIMEOUT_MS, SILENT_AFTER_MS, LOSS_WINDOW,
  isPingMessage, pongFor, qualityText
} from '../link/link-quality.mjs';
import { LinkChannel, BROKERS, topicsOf } from '../link/phone-link.mjs';
import { flush } from './fake-dom.mjs';

/** A clock moved by hand. */
function manualClock(start = 1000) {
  const clock = { time: start, now: () => clock.time, advance: (ms) => { clock.time += ms; } };
  return clock;
}

// ===========================================================================
// LinkQuality
// ===========================================================================

test('ping / pong: the answer echoes n and ts; malformed ones are refused', () => {
  const quality = new LinkQuality({ now: () => 5000 });
  const ping = quality.ping();
  assert.deepEqual(ping, { t: 'ping', n: 1, ts: 5000 });
  assert.equal(isPingMessage(ping), true);
  assert.deepEqual(pongFor(ping), { t: 'pong', n: 1, ts: 5000 });
  assert.equal(quality.ping().n, 2, 'numbers go up');
  for (const bad of [null, {}, { t: 'ping', n: 1 }, { t: 'pong', n: '1', ts: 0 }, { t: 'pose', n: 1, ts: 0 }, { t: 'ping', n: NaN, ts: 0 }]) {
    assert.equal(isPingMessage(bad), false, JSON.stringify(bad));
  }
});

test('round trip: the first answer as is, then smoothed; a repeated or unknown answer is no sample', () => {
  const clock = manualClock();
  const quality = new LinkQuality({ now: clock.now });
  assert.equal(quality.state().level, QUALITY.UNKNOWN, 'no answer yet');
  const first = quality.ping();
  clock.advance(200);
  assert.equal(quality.pong(pongFor(first)), 200);
  assert.equal(quality.rtt, 200);
  const second = quality.ping();
  clock.advance(100);
  assert.equal(quality.pong(pongFor(second)), 100);
  assert.equal(quality.rtt, 170, '200 + (100 − 200) × 0.3');
  assert.deepEqual(quality.state(), { level: QUALITY.GOOD, rtt: 170, loss: 0, silentFor: 0 });
  assert.equal(quality.pong(pongFor(second)), null, 'the same answer twice');
  assert.equal(quality.pong({ t: 'pong', n: 99, ts: clock.time }), null, 'a ping never sent');
  assert.equal(quality.pong({ t: 'pong', n: 3 }), null, 'malformed');
  assert.equal(quality.rtt, 170);
});

test('levels: good, fair, poor from the round trip and the losses; silent after 8 s without a word', () => {
  const clock = manualClock();
  const quality = new LinkQuality({ now: clock.now });
  const answer = (rtt) => {
    const ping = quality.ping();
    clock.advance(rtt);
    quality.pong(pongFor(ping));
  };
  answer(300);
  assert.equal(quality.state().level, QUALITY.GOOD);
  quality.reset();
  answer(700);
  assert.equal(quality.state().level, QUALITY.FAIR);
  quality.reset();
  answer(1500);
  assert.equal(quality.state().level, QUALITY.POOR);

  // Fast answers, but 3 pings of the last 10 lost
  quality.reset();
  for (let i = 0; i < 3; i++) quality.ping();
  clock.advance(PONG_TIMEOUT_MS + 1);
  quality.heard(); // poses still arrive: not silent
  for (let i = 0; i < LOSS_WINDOW - 3; i++) answer(100);
  assert.equal(quality.loss, 0.3);
  assert.equal(quality.state().level, QUALITY.POOR, '30 % lost');
  answer(100); // the oldest loss leaves the window
  assert.equal(quality.loss, 0.2);
  assert.equal(quality.state().level, QUALITY.FAIR);

  clock.advance(SILENT_AFTER_MS + 1);
  const silent = quality.state();
  assert.equal(silent.level, QUALITY.SILENT);
  assert.equal(silent.silentFor, SILENT_AFTER_MS + 1);

  // Never heard at all since the start: silent too
  const alone = new LinkQuality({ now: clock.now });
  assert.equal(alone.state().level, QUALITY.UNKNOWN);
  clock.advance(SILENT_AFTER_MS + 1);
  assert.equal(alone.state().level, QUALITY.SILENT);
});

test('a ping is lost only after 6 s without its answer', () => {
  const clock = manualClock();
  const quality = new LinkQuality({ now: clock.now });
  const ping = quality.ping();
  clock.advance(PONG_TIMEOUT_MS);
  assert.equal(quality.loss, 0, 'still in time');
  clock.advance(1);
  assert.equal(quality.loss, 1, 'now lost');
  assert.equal(quality.pong(pongFor(ping)), null, 'a late answer is no sample');
});

test('qualityText: the line shown on the phone and the PC', () => {
  assert.equal(qualityText({ level: QUALITY.GOOD, rtt: 120, loss: 0, silentFor: 0 }), 'Liaison bonne (120 ms)');
  assert.equal(qualityText({ level: QUALITY.FAIR, rtt: 640, loss: 0.2, silentFor: 0 }), 'Liaison moyenne (640 ms, 20 % perdus)');
  assert.equal(qualityText({ level: QUALITY.POOR, rtt: 1500, loss: 0, silentFor: 0 }), 'Liaison faible (1500 ms)');
  assert.equal(qualityText({ level: QUALITY.SILENT, rtt: null, loss: 0, silentFor: 12400 }), 'Liaison muette depuis 12 s');
  assert.equal(qualityText({ level: QUALITY.UNKNOWN, rtt: null, loss: 0, silentFor: 0 }), 'Liaison : mesure…');
  assert.equal(qualityText(null), '');
});

// ===========================================================================
// LinkChannel over an in-memory relay
// ===========================================================================

/** In-memory MQTT relay: what a socket publishes waits for deliver(). */
class MemoryRelay {
  constructor() {
    this.sockets = new Set();
    this.queue = [];
    this.blocked = new Set();
  }

  /** LinkChannel's createSocket option. */
  createSocket = (url, clientId) => {
    const relay = this;
    const socket = {
      url,
      clientId,
      handlers: new Map(),
      onclose: null,
      async connect() { relay.sockets.add(socket); },
      subscribe(topic, handler) { socket.handlers.set(topic, handler); },
      publish(topic, text) { relay.queue.push({ topic, text }); },
      close() { relay.drop(socket); }
    };
    return socket;
  };

  /** Delivers what was published, and what the answers publish. */
  deliver() {
    while (this.queue.length) {
      const { topic, text } = this.queue.shift();
      if (this.blocked.has(topic)) continue;
      for (const socket of this.sockets) {
        const handler = socket.handlers.get(topic);
        if (handler) handler(text);
      }
    }
  }

  /** The relay loses a connection (a Wi-Fi hiccup). */
  drop(socket) {
    if (!this.sockets.delete(socket)) return;
    if (socket.onclose) socket.onclose();
  }

  /** @returns {Object[]} Messages waiting on a topic, parsed. */
  waiting(topic) {
    return this.queue.filter((item) => item.topic === topic).map((item) => JSON.parse(item.text));
  }
}

/** A PC and a phone in the same room, each message seen by each side. */
async function pairedChannels() {
  const relay = new MemoryRelay();
  const room = 'ABCDEFGH';
  const pc = new LinkChannel(room, 'pc', { createSocket: relay.createSocket });
  const phone = new LinkChannel(room, 'phone', { createSocket: relay.createSocket });
  assert.equal(await pc.open(), BROKERS[0], 'the first relay');
  await phone.open(1);
  assert.equal(phone.broker, BROKERS[1], 'the relay given in the QR');
  const seen = { pc: [], phone: [] };
  pc.subscribe((message) => seen.pc.push(message));
  phone.subscribe((message) => seen.phone.push(message));
  return { relay, room, pc, phone, seen };
}

test('LinkChannel: the phone answers the PC\'s pings itself; the PC gets the round trip, not the pings', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 50000 });
  try {
    const { relay, room, pc, phone, seen } = await pairedChannels();
    pc.startPinging();
    assert.deepEqual(seen.pc.map((message) => message.t), ['link-quality'], 'a first notice at once');
    assert.equal(seen.pc[0].level, QUALITY.UNKNOWN);
    assert.equal(relay.waiting(topicsOf(room).pc)[0].t, 'ping');

    t.mock.timers.tick(180);
    relay.deliver(); // the ping to the phone, its pong back
    const measured = seen.pc.at(-1);
    assert.equal(measured.t, 'link-quality');
    assert.equal(measured.level, QUALITY.GOOD);
    assert.equal(measured.rtt, 180);
    assert.deepEqual(seen.phone, [], 'neither the ping nor anything else for the phone\'s observers');

    // Ordinary messages still reach the observers
    phone.send({ t: 'ar-ended' });
    relay.deliver();
    assert.equal(seen.pc.at(-1).t, 'ar-ended');
    assert.equal(seen.pc.filter((message) => message.t === 'pong' || message.t === 'ping').length, 0);

    // A ping every 3 s, none after close()
    t.mock.timers.tick(PING_EVERY_MS - 180);
    assert.equal(relay.waiting(topicsOf(room).pc).filter((message) => message.t === 'ping').length, 1);
    pc.close();
    assert.equal(pc.pingTimer, null);
    const waiting = relay.queue.length;
    t.mock.timers.tick(PING_EVERY_MS * 3);
    assert.equal(relay.queue.length, waiting, 'no more pings');
    phone.close();
  } finally {
    t.mock.timers.reset();
  }
});

test('LinkChannel: a phone gone quiet is « muette » after 8 s; after a reconnection the measure starts again', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 50000 });
  try {
    const { relay, room, pc, phone, seen } = await pairedChannels();
    pc.startPinging();
    relay.blocked.add(topicsOf(room).phone); // nothing from the phone gets through
    for (let i = 0; i < 3; i++) {
      t.mock.timers.tick(PING_EVERY_MS);
      relay.deliver();
    }
    const quiet = seen.pc.at(-1);
    assert.equal(quiet.level, QUALITY.SILENT);
    assert.equal(quiet.silentFor, 3 * PING_EVERY_MS);
    assert.equal(qualityText(quiet), 'Liaison muette depuis 9 s');

    // The relay drops the PC: link-lost, then link-back 2 s later, measure reset
    relay.drop(pc.socket);
    assert.equal(seen.pc.at(-1).t, 'link-lost');
    assert.equal(pc.connected, false);
    t.mock.timers.tick(2000);
    await flush();
    assert.equal(seen.pc.at(-1).t, 'link-back');
    assert.equal(pc.connected, true);
    assert.equal(pc.quality.rtt, null, 'the old connection\'s measures are gone');
    assert.equal(pc.quality.state().level, QUALITY.UNKNOWN);

    // The phone answers again: good at the next ping
    relay.blocked.clear();
    t.mock.timers.tick(1000);
    relay.deliver();
    assert.equal(seen.pc.at(-1).level, QUALITY.GOOD);
    pc.close();
    phone.close();
  } finally {
    t.mock.timers.reset();
  }
});

test('LinkChannel: pings while the relay is down are not sent, the notices go on', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 50000 });
  try {
    const { relay, room, pc, phone, seen } = await pairedChannels();
    relay.drop(pc.socket);
    relay.queue.length = 0;
    const lostAt = seen.pc.length;
    pc.startPinging();
    assert.equal(relay.queue.length, 0, 'nothing published while disconnected');
    assert.equal(seen.pc.length, lostAt + 1, 'the quality notice still comes');
    pc.close();
    phone.close();
  } finally {
    t.mock.timers.reset();
  }
});
