/**
 * ==========================================================================
 * Module       : tests/link-relays.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the link over both public relays at once:
 *                - the trouble measured on 2026-12-25 (PC and phone on two
 *                  servers of the same relay that no longer talk): paired
 *                  through the other relay;
 *                - one copy of each message, a late pose dropped
 *                  (link/message-filter.mjs);
 *                - a relay down, slow or lost: the other goes on, and it
 *                  joins again; nothing at all: retried until it answers;
 *                - renew(), close() before any answer.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageFilter, createSessionId, NUMBERS_KEPT, SENDERS_KEPT } from '../link/message-filter.mjs';
import { LinkChannel, BROKERS, RETRY_MS, isWellFormed, topicsOf, relayName } from '../link/phone-link.mjs';
import { MemoryRelay, settle } from './memory-relay.mjs';

const [FIRST, SECOND] = BROKERS;
const ROOM = 'ABCDEFGH';
const pose = (x) => ({ t: 'pose', p: [x, 1.4, 0], q: [0, 0, 0, 1], ts: x * 100, tracking: true });

/** A channel on the relay, with everything its observers saw. */
function channelOn(relay, role) {
  const channel = new LinkChannel(ROOM, role, { createSocket: relay.createSocket });
  const seen = [];
  channel.subscribe((message) => seen.push(message));
  const of = (type) => seen.filter((message) => message.t === type);
  return { channel, seen, of };
}

/** Runs `body` with the timers and the clock in the test's hands. */
async function withClock(t, body) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 50000 });
  try {
    await body((ms) => t.mock.timers.tick(ms));
  } finally {
    t.mock.timers.reset();
  }
}

// ---------------------------------------------------------------------------
// link/message-filter.mjs
// ---------------------------------------------------------------------------

test('message filter: the first copy passes, the other relay\'s copy does not', () => {
  const filter = new MessageFilter();
  assert.equal(filter.accept({ t: 'hello', s: 'phone1', m: 1 }), true);
  assert.equal(filter.accept({ t: 'hello', s: 'phone1', m: 1 }), false);
  assert.equal(filter.accept({ t: 'hello', s: 'phone1', m: 2 }), true, 'the same text sent again is another message');
  assert.equal(filter.accept({ t: 'hello', s: 'phone2', m: 1 }), true, 'another page counts on its own');
});

test('message filter: a late pose, status or anchor is dropped, a late request or calibration is not', () => {
  const filter = new MessageFilter();
  const take = (t, m) => filter.accept({ t, s: 'abc', m });
  assert.equal(take('pose', 5), true);
  assert.equal(take('pose', 4), false, 'an older pose would move the walker back');
  assert.equal(take('calibrate', 3), true, 'needed, however late');
  assert.equal(take('trip', 2), true);
  assert.equal(take('calibrate', 9), true);
  assert.equal(take('pose', 8), false, 'a pose from before the calibration');
  assert.equal(take('pose', 10), true);
  assert.equal(take('status', 7), true, 'its own order: nothing newer of that kind');
  assert.equal(take('status', 6), false);
  assert.equal(take('anchor', 12), true);
  assert.equal(take('anchor', 11), false);
});

test('message filter: pages of an older version have no number; the memory stays small', () => {
  const filter = new MessageFilter();
  assert.equal(filter.accept({ t: 'pose' }), true);
  assert.equal(filter.accept({ t: 'pose' }), true);
  for (let m = 1; m <= NUMBERS_KEPT * 3; m++) assert.equal(filter.accept({ t: 'pong', s: 'abc', m }), true);
  assert.equal(filter.accept({ t: 'pong', s: 'abc', m: 1 }), false, 'far too old to be new');
  assert.equal(filter.accept({ t: 'pong', s: 'abc', m: NUMBERS_KEPT * 3 - 5 }), false);
  // More senders than remembered: the oldest is forgotten, the others are not
  for (let i = 0; i < SENDERS_KEPT; i++) filter.accept({ t: 'hello', s: `page${i}`, m: 1 });
  assert.equal(filter.accept({ t: 'hello', s: `page${SENDERS_KEPT - 1}`, m: 1 }), false);
  assert.equal(filter.accept({ t: 'pong', s: 'abc', m: 1 }), true, 'forgotten: a new sender');
});

test('session names and numbers on the relay are checked', () => {
  assert.match(createSessionId(), /^[a-z0-9]{6}$/);
  assert.equal(createSessionId(() => 0), 'aaaaaa');
  assert.equal(createSessionId(() => 0.9999), '999999');
  assert.ok(isWellFormed({ t: 'hello', s: 'abc123', m: 1 }));
  assert.equal(isWellFormed({ t: 'hello', s: 'x'.repeat(17), m: 1 }), false);
  assert.equal(isWellFormed({ t: 'hello', s: 7, m: 1 }), false);
  assert.equal(isWellFormed({ t: 'hello', s: 'abc123', m: 0 }), false);
  assert.equal(isWellFormed({ t: 'hello', s: 'abc123', m: 1.5 }), false);
  assert.equal(relayName(FIRST), 'broker.emqx.io');
});

// ---------------------------------------------------------------------------
// LinkChannel on both relays
// ---------------------------------------------------------------------------

test('the trouble of 2026-12-25: PC and phone on two servers that no longer talk are paired by the other relay', async () => {
  const relay = new MemoryRelay();
  relay.split(FIRST);
  const pc = channelOn(relay, 'pc');
  const phone = channelOn(relay, 'phone');
  await Promise.all([pc.channel.open(), phone.channel.open()]);
  await settle();
  phone.channel.send({ t: 'hello', device: 'android' });
  relay.deliver();
  assert.equal(pc.of('hello').length, 1, 'heard, once');
  pc.channel.send({ t: 'ready', start: null, destination: null });
  relay.deliver();
  assert.equal(phone.of('ready').length, 1);

  // With that relay alone (as before v5.1.0) neither hears the other
  const alone = new MemoryRelay();
  alone.split(FIRST);
  alone.down(SECOND);
  const pc2 = channelOn(alone, 'pc');
  const phone2 = channelOn(alone, 'phone');
  await Promise.all([pc2.channel.open(), phone2.channel.open()]);
  phone2.channel.send({ t: 'hello', device: 'android' });
  alone.deliver();
  assert.equal(phone2.channel.connected, true, '« connecté »…');
  assert.equal(pc2.of('hello').length, 0, '…and never heard');
  for (const side of [pc, phone, pc2, phone2]) side.channel.close();
});

test('every message on both relays, one copy for the observers, the slower relay\'s old poses dropped', async () => {
  const relay = new MemoryRelay();
  const pc = channelOn(relay, 'pc');
  const phone = channelOn(relay, 'phone');
  await Promise.all([pc.channel.open(), phone.channel.open()]);
  await settle();
  assert.deepEqual(pc.of('link-relays').at(-1), { t: 'link-relays', connected: 2, total: 2, names: BROKERS.map(relayName) });

  for (const x of [1, 2, 3]) phone.channel.send(pose(x));
  assert.equal(relay.waiting(topicsOf(ROOM).phone).length, 6, 'three poses on two relays');
  relay.deliver(SECOND);                                  // the fast one
  phone.channel.send(pose(4));
  relay.deliver();                                        // then the slow one catches up
  assert.deepEqual(pc.of('pose').map((message) => message.p[0]), [1, 2, 3, 4], 'in order, once each');

  // A message cannot pretend to be another page: the envelope is the channel's
  phone.channel.send({ t: 'ar-ended', s: 'other', m: 999 });
  relay.deliver();
  assert.equal(pc.of('ar-ended')[0].s, phone.channel.session);
  pc.channel.close();
  phone.channel.close();
  assert.equal(phone.channel.send(pose(5)), false, 'closed');
});

test('one relay down or silent: the link opens on the other; it joins once it is back', async (t) => {
  await withClock(t, async (tick) => {
    const relay = new MemoryRelay();
    relay.down(FIRST);
    const pc = channelOn(relay, 'pc');
    assert.equal(await pc.channel.open(), SECOND);
    assert.deepEqual(pc.channel.relays, { connected: 1, total: 2, names: [relayName(SECOND)] });
    assert.equal(pc.of('link-waiting').length, 0, 'one relay is enough: nothing to say');
    relay.up(FIRST);
    tick(RETRY_MS);
    await settle();
    assert.equal(pc.channel.relays.connected, 2);
    pc.channel.close();

    const quiet = new MemoryRelay();
    quiet.silent(FIRST);
    const phone = channelOn(quiet, 'phone');
    assert.equal(await phone.channel.open(), SECOND, 'never waits for the silent one');
    phone.channel.close();
  });
});

test('no relay at all: told once each round, tried again until one answers', async (t) => {
  await withClock(t, async (tick) => {
    const relay = new MemoryRelay();
    BROKERS.forEach((url) => relay.down(url));
    const phone = channelOn(relay, 'phone');
    let opened = 'pending';
    phone.channel.open().then((url) => { opened = url; });
    await settle();
    assert.equal(phone.of('link-waiting').at(-1).reason, 'connexion refusée');
    assert.equal(phone.of('link-lost').length, 0, 'never linked: nothing lost');
    for (let i = 0; i < 5; i++) {
      tick(RETRY_MS);
      await settle();
    }
    assert.equal(opened, 'pending');
    relay.up(SECOND);
    tick(RETRY_MS);
    await settle();
    assert.equal(opened, SECOND, 'open() answers once a relay does');
    assert.equal(phone.channel.connected, true);
    phone.channel.close();
  });
});

test('one relay lost: the walk goes on without a word; both lost: link-lost, then link-back', async (t) => {
  await withClock(t, async (tick) => {
    const relay = new MemoryRelay();
    const pc = channelOn(relay, 'pc');
    const phone = channelOn(relay, 'phone');
    await Promise.all([pc.channel.open(), phone.channel.open()]);
    await settle();
    relay.drop(pc.channel.paths[0].socket);
    assert.equal(pc.channel.connected, true);
    assert.equal(pc.of('link-lost').length, 0);
    assert.equal(pc.of('link-relays').at(-1).connected, 1);
    phone.channel.send(pose(1));
    relay.deliver();
    assert.equal(pc.of('pose').length, 1, 'still followed');

    relay.dropAll('pc');
    assert.equal(pc.of('link-lost').length, 1);
    assert.equal(pc.channel.send({ t: 'status' }), false);
    tick(RETRY_MS);
    await settle();
    assert.equal(pc.of('link-back').length, 1, 'once, though both relays came back');
    assert.equal(pc.channel.relays.connected, 2);
    phone.channel.send(pose(2));
    relay.deliver();
    assert.equal(pc.of('pose').length, 2);
    pc.channel.close();
    phone.channel.close();
  });
});

test('renew(): fresh connections, another server, no « lien perdu »', async () => {
  const relay = new MemoryRelay();
  relay.split(FIRST);
  relay.down(SECOND);
  const pc = channelOn(relay, 'pc');
  const phone = channelOn(relay, 'phone');
  await pc.channel.open();    // server 0
  await phone.channel.open(); // server 1: neither hears the other
  phone.channel.send({ t: 'hello' });
  relay.deliver();
  assert.equal(pc.of('hello').length, 0);
  const before = phone.channel.paths[0].socket;
  phone.channel.renew();
  await settle();
  assert.notEqual(phone.channel.paths[0].socket, before);
  assert.equal(relay.sockets.has(before), false, 'the old connection is closed');
  assert.equal(phone.of('link-lost').length + phone.of('link-back').length, 0);
  phone.channel.send({ t: 'hello' });
  relay.deliver();
  assert.equal(pc.of('hello').length, 1, 'the new connection went to the PC\'s server');
  pc.channel.close();
  phone.channel.close();
});

test('close() before any relay answered: open() ends, nothing is tried again', async (t) => {
  await withClock(t, async (tick) => {
    const relay = new MemoryRelay();
    BROKERS.forEach((url) => relay.silent(url));
    const pc = channelOn(relay, 'pc');
    const opening = pc.channel.open();
    pc.channel.close();
    assert.equal(await opening, null);

    // Closed while a retry waits
    const other = new MemoryRelay();
    BROKERS.forEach((url) => other.down(url));
    const phone = channelOn(other, 'phone');
    phone.channel.open();
    await settle();
    phone.channel.close();
    BROKERS.forEach((url) => other.up(url));
    tick(RETRY_MS * 3);
    await settle();
    assert.equal(other.sockets.size, 0);
    assert.equal(phone.channel.connected, false);
  });
});
