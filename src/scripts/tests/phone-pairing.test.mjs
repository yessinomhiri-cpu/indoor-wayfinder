/**
 * ==========================================================================
 * Module       : tests/phone-pairing.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of the PC side of the phone link
 *                (ui/phone-pairing.mjs) with a fake channel and the fake
 *                DOM: a phone joins (screen kept on, link measured), a QR
 *                card scanned on the phone moves the walk once even when the
 *                request comes twice, an emergency is computed once per
 *                request, a phone gone quiet is told once.
 *                qrcode-generator comes from the import map in the browser:
 *                a stand-in is given to Node's module loader here.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { loadTestBuilding } from './helpers.mjs';
import { FakeDocument, withGlobals } from './fake-dom.mjs';
import { BROKERS } from '../link/phone-link.mjs';
import { QUALITY } from '../link/link-quality.mjs';

const QRCODE_STAND_IN = 'export default function qrcode() { return { addData() {}, make() {}, createSvgTag: () => "<svg></svg>" }; }';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'qrcode-generator') {
      return { url: `data:text/javascript,${encodeURIComponent(QRCODE_STAND_IN)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
});
const { PhonePairing } = await import('../ui/phone-pairing.mjs');

const buildingMap = loadTestBuilding();
const accueil = buildingMap.getPlace('ACCUEIL');
const office = buildingMap.getPlace('B2-05');
const EXIT_FACTS = Object.freeze({
  t: 'emergency-route', exit: 'Entrée principale', exitId: 'ENTREE_PRINCIPALE', levelName: 'Rez-de-chaussée', distance: 142, floors: 2
});

/** LinkChannel stand-in: records what the PC sends. */
class FakeChannel {
  constructor(room) {
    this.room = room;
    this.sent = [];
    this.listeners = [];
    this.pinging = false;
    this.closed = false;
  }
  subscribe(listener) { this.listeners.push(listener); return () => {}; }
  async open() { return BROKERS[1]; }
  send(message) { this.sent.push(message); return true; }
  startPinging() { this.pinging = true; }
  stopPinging() { this.pinging = false; }
  close() { this.closed = true; this.pinging = false; }
  /** A message of the phone (or a notice of the channel). */
  receive(message) { for (const listener of this.listeners) listener(message); }
  /** @returns {Object[]} What was sent of one type. */
  of(type) { return this.sent.filter((message) => message.t === type); }
}

/** The « Relier un téléphone » sheet: the ids and steps the pairing fills. */
function pairingSheet(doc) {
  const sheet = doc.createElement('section', { id: 'pair-sheet' });
  for (const id of ['btn-close-pair', 'pair-code', 'pair-trip', 'pair-qr', 'pair-url']) sheet.append(doc.createElement('div', { id }));
  for (const step of ['relay', 'phone', 'ar', 'calibrated']) {
    const item = doc.createElement('li');
    item.dataset.step = step;
    item.append(doc.createElement('span', { className: 'pair-step-text' }));
    sheet.append(item);
  }
  return sheet;
}

/** A pairing on a fake channel; every callback recorded in `events`. */
async function openPairing({ emergency = () => EXIT_FACTS } = {}) {
  const doc = new FakeDocument();
  const events = [];
  const context = { channel: null, events, checkpoints: [], emergencies: 0 };
  const pairing = new PhonePairing({
    buildingMap,
    sheet: pairingSheet(doc),
    backdrop: doc.createElement('div'),
    getTrip: () => ({ start: accueil, destination: office, route: null }),
    onJoined: () => events.push('joined'),
    onFollow: () => events.push('follow'),
    getAnchor: () => ({ x: accueil.x, y: accueil.y, level: accueil.level, bearing: 90, name: accueil.name }),
    getAlignBearing: () => 90,
    onNotice: (text) => events.push(`notice: ${text}`),
    onLost: (kind) => events.push(`lost ${kind}`),
    onCheckpoint: (place) => { context.checkpoints.push(place.id); return true; },
    onEmergency: () => { context.emergencies++; return emergency(); },
    onQuality: (state) => events.push(`quality ${state.level}`),
    onLinked: (linked) => events.push(`linked ${linked}`),
    getNextQr: () => ({ name: 'Escalier Bloc B (2)', ahead: 17 }),
    createChannel: (room) => (context.channel = new FakeChannel(room))
  });
  await withGlobals({ location: { href: 'https://example.org/app/' } }, () => pairing.open());
  context.pairing = pairing;
  return context;
}

test('a phone joins: screen kept on, link measured, anchor with the next QR card; bye ends both once', async () => {
  const { pairing, channel, events } = await openPairing();
  assert.match(pairing.sheet.querySelector('#pair-url').textContent, /\/phone\.html\?room=[A-HJ-NP-Z2-9]{8}&b=1$/, 'the broker in the QR');
  assert.equal(channel.pinging, false, 'nobody to measure yet');

  channel.receive({ t: 'hello', device: 'android' });
  assert.deepEqual(events, ['linked true', 'joined']);
  assert.equal(channel.pinging, true);
  assert.deepEqual(channel.of('ready')[0].destination, { name: office.name });
  assert.deepEqual(channel.of('anchor').at(-1), {
    t: 'anchor', name: accueil.name, levelName: 'Rez-de-chaussée', bearing: 90, resume: false,
    nextQr: { name: 'Escalier Bloc B (2)', ahead: 17 }
  });

  channel.receive({ t: 'hello', device: 'android' }); // repeated until « ready » arrived
  assert.deepEqual(events, ['linked true', 'joined'], 'joined once');

  channel.receive({ t: 'bye' });
  assert.deepEqual(events.slice(2), ['notice: Le téléphone s’est déconnecté — clavier réactivé', 'linked false', 'lost link']);
  assert.equal(channel.pinging, false);
  pairing.disconnect();
  assert.equal(channel.closed, true);
  assert.equal(events.filter((event) => event === 'linked false').length, 1, 'the screen released once');
});

test('QR card scanned on the phone: the walk goes on from it once, the phone calibrates again there', async () => {
  const { pairing, channel, checkpoints } = await openPairing();
  channel.receive({ t: 'hello', device: 'android' });
  channel.receive({ t: 'calibrate', p: [0, 1.4, 0], q: [0, 0, 0, 1], ts: 100, heading: null, fovY: 60 });
  assert.equal(pairing.following, true);

  channel.receive({ t: 'checkpoint', code: 'escalier_b2', id: 7 });
  assert.deepEqual(checkpoints, ['ESCALIER_B2'], 'ids are case-insensitive');
  assert.equal(pairing.following, false, 'the AR frame knows nothing of the card: calibrate again');
  assert.equal(channel.of('anchor').at(-1).resume, true, 'the figure shows where to resume');
  const ok = channel.sent.at(-1);
  assert.deepEqual(ok, { t: 'checkpoint-ok', code: 'escalier_b2', name: 'Escalier Bloc B (2)', levelName: 'Rez-de-chaussée', id: 7 });

  // The phone did not get the answer in time and sends the same request again
  const anchors = channel.of('anchor').length;
  channel.receive({ t: 'checkpoint', code: 'escalier_b2', id: 7 });
  assert.deepEqual(checkpoints, ['ESCALIER_B2'], 'the walk is not moved twice');
  assert.deepEqual(channel.sent.at(-1), ok, 'the same answer again');
  assert.equal(channel.of('anchor').length, anchors);

  channel.receive({ t: 'checkpoint', code: 'NOWHERE', id: 8 });
  assert.deepEqual(channel.sent.at(-1), { t: 'checkpoint-unknown', code: 'NOWHERE', id: 8 });
  assert.deepEqual(checkpoints, ['ESCALIER_B2']);
  channel.receive({ t: 'checkpoint', code: 'escalier_b2', id: 9 }); // scanned again later: a new request
  assert.deepEqual(checkpoints, ['ESCALIER_B2', 'ESCALIER_B2']);
});

test('emergency from the phone: computed once per request, answered with its id', async () => {
  const context = await openPairing();
  const { channel } = context;
  channel.receive({ t: 'hello', device: 'ios' });
  channel.receive({ t: 'emergency', id: 3 });
  channel.receive({ t: 'emergency', id: 3 }); // the phone's resend
  assert.equal(context.emergencies, 1, 'the evacuation is not computed twice');
  assert.deepEqual(channel.of('emergency-route'), [{ ...EXIT_FACTS, id: 3 }, { ...EXIT_FACTS, id: 3 }]);
  channel.receive({ t: 'emergency', id: 4 }); // pressed again later: from where the walker is now
  assert.equal(context.emergencies, 2);
  assert.equal(channel.of('emergency-route').at(-1).id, 4);

  // Whatever the app returns, the phone gets one of the two answers
  const broken = await openPairing({ emergency: () => undefined });
  broken.channel.receive({ t: 'hello', device: 'ios' });
  broken.channel.receive({ t: 'emergency', id: 1 });
  assert.deepEqual(broken.channel.sent.at(-1), { t: 'emergency-none', reason: 'aucun itinéraire', id: 1 });
});

test('link quality: kept for the walk, a phone gone quiet told once until it answers again', async () => {
  const { pairing, channel, events } = await openPairing();
  channel.receive({ t: 'hello', device: 'android' });
  events.length = 0;
  const notices = () => events.filter((event) => event.startsWith('notice: Le téléphone ne répond plus'));
  channel.receive({ t: 'link-quality', level: QUALITY.GOOD, rtt: 120, loss: 0, silentFor: 0 });
  assert.equal(pairing.quality.rtt, 120);
  channel.receive({ t: 'link-quality', level: QUALITY.SILENT, rtt: 120, loss: 0, silentFor: 9000 });
  channel.receive({ t: 'link-quality', level: QUALITY.SILENT, rtt: 120, loss: 0, silentFor: 12000 });
  assert.equal(notices().length, 1);
  channel.receive({ t: 'link-quality', level: QUALITY.FAIR, rtt: 700, loss: 0.2, silentFor: 0 });
  channel.receive({ t: 'link-quality', level: QUALITY.SILENT, rtt: 700, loss: 0.2, silentFor: 9000 });
  assert.equal(notices().length, 2);
  assert.deepEqual(events.filter((event) => event.startsWith('quality')), ['quality good', 'quality silent', 'quality silent', 'quality fair', 'quality silent']);
  pairing.disconnect();
  assert.equal(pairing.quality, null);
});

test('status to the phone carries the next QR card', async () => {
  const { pairing, channel } = await openPairing();
  channel.receive({ t: 'hello', device: 'android' });
  pairing.sendStatus({ instruction: 'Tout droit', remaining: 40, arrived: false, guide: null });
  assert.equal(channel.of('status').length, 0, 'nothing before the calibration');
  channel.receive({ t: 'calibrate', p: [0, 1.4, 0], q: [0, 0, 0, 1], ts: 100, heading: null, fovY: 60 });
  pairing.sendStatus({ instruction: 'Tout droit', remaining: 40, arrived: false, guide: null });
  assert.deepEqual(channel.of('status').at(-1), {
    t: 'status', instruction: 'Tout droit', remaining: 40, arrived: false, guide: null,
    nextQr: { name: 'Escalier Bloc B (2)', ahead: 17 }
  });
});
