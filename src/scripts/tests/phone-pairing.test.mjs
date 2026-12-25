/**
 * ==========================================================================
 * Module       : tests/phone-pairing.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the PC side of the phone link
 *                (ui/phone-pairing.mjs) with a fake channel and the fake
 *                DOM: the QR shown first, without a trip, and the walk
 *                opened on the places chosen on the phone; a trip changed on
 *                the PC, a page reloaded, a phone with an old page, a walk
 *                closed then found again; the relays and the address told on
 *                the sheet; a phone joins (screen kept on, link measured), a
 *                QR card scanned on the phone moves the walk once even when
 *                the request comes twice, an emergency is computed once per
 *                request, a phone gone quiet is told once.
 *                qrcode-generator comes from the import map in the browser:
 *                a stand-in is given to Node's module loader here.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { loadTestBuilding } from './helpers.mjs';
import { FakeDocument, fire, withGlobals } from './fake-dom.mjs';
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
/** A place as tripFacts() gives it. */
const named = (id) => {
  const place = buildingMap.getPlace(id);
  return { id: place.id, name: place.name, levelName: buildingMap.levelName(place.level) };
};
const NO_TRIP = Object.freeze({ start: null, destination: null, route: null, reason: '' });
const ROUTE = Object.freeze({ text: '107 m · ≈ 2 min', distance: 107, floors: 2 });
const TRIP = Object.freeze({ start: named('ACCUEIL'), destination: named('B2-05'), route: ROUTE, reason: '' });
const CALIBRATE = Object.freeze({ t: 'calibrate', p: [0, 1.4, 0], q: [0, 0, 0, 1], ts: 100, heading: null, fovY: 60 });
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
  for (const id of ['btn-close-pair', 'pair-code', 'pair-trip', 'pair-qr', 'pair-url', 'pair-warning']) sheet.append(doc.createElement('div', { id }));
  for (const step of ['relay', 'phone', 'trip', 'ar', 'calibrated']) {
    const item = doc.createElement('li');
    item.dataset.step = step;
    item.append(doc.createElement('span', { className: 'pair-step-text' }));
    sheet.append(item);
  }
  return sheet;
}

/**
 * A pairing on a fake channel; every callback recorded in `events`. Around
 * it, what the app does: a trip (`context.trip`), a walk that opens when the
 * pairing asks for it (`context.walk`) and closes when the trip changes.
 */
async function openPairing({ emergency = () => EXIT_FACTS, trip = TRIP, href = 'https://example.org/app/' } = {}) {
  const doc = new FakeDocument();
  const events = [];
  const context = {
    channel: null, events, checkpoints: [], emergencies: 0,
    trip, trips: [], walk: false,
    /** Another trip in the app, from the phone or from the PC. */
    setTrip(next, options) {
      context.trip = next;
      context.walk = false;
      context.pairing.tripChanged(options);
    },
    step: (id) => {
      const item = context.pairing.sheet.querySelector(`[data-step="${id}"]`);
      return [item.dataset.state, item.querySelector('.pair-step-text').textContent];
    }
  };
  const backdrop = doc.createElement('div');
  context.backdrop = backdrop;
  const pairing = new PhonePairing({
    buildingMap,
    sheet: pairingSheet(doc),
    backdrop,
    getTrip: () => context.trip,
    onTrip: (choice) => {
      context.trips.push(choice);
      const start = choice.start ? named(choice.start) : context.trip.start;
      const destination = choice.destination ? named(choice.destination) : context.trip.destination;
      context.setTrip({ start, destination, route: start && destination ? ROUTE : null, reason: '' });
      return context.trip;
    },
    onJoined: () => { context.walk = true; events.push('joined'); },
    onFollow: () => events.push('follow'),
    getAnchor: () => (context.walk ? { x: accueil.x, y: accueil.y, level: accueil.level, bearing: 90, name: accueil.name } : null),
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
  context.pairing = pairing;
  await withGlobals({ location: { href } }, () => pairing.open());
  return context;
}

test('QR first, no trip: the phone chooses the start, then the destination; the walk opens on them, once', async () => {
  const context = await openPairing({ trip: NO_TRIP });
  const { pairing, channel, events, trips, step } = context;
  assert.equal(pairing.isOpen, true);
  assert.match(pairing.sheet.querySelector('#pair-qr').innerHTML, /<svg>/, 'the QR code is there at once');
  assert.deepEqual(step('relay'), ['pending', 'Connexion aux relais…']);
  assert.equal(step('trip')[0], 'todo');
  channel.receive({ t: 'link-relays', connected: 2, total: 2, names: ['broker.emqx.io', 'broker.hivemq.com'] });
  assert.deepEqual(step('relay'), ['done', 'Relais prêts : broker.emqx.io et broker.hivemq.com']);

  channel.receive({ t: 'hello', device: 'android', choose: true, s: 'phone001', m: 1 });
  assert.deepEqual(events, ['linked true'], 'linked, and no walk yet');
  assert.deepEqual(channel.sent, [{ t: 'ready', ...NO_TRIP }]);
  assert.equal(step('phone')[0], 'done');
  assert.equal(step('trip')[0], 'pending');
  assert.equal(pairing.isOpen, true, 'the sheet stays until there is a trip');

  channel.receive({ t: 'trip', start: 'ACCUEIL', id: 1, s: 'phone001', m: 2 });
  assert.deepEqual(trips, [{ start: 'ACCUEIL', destination: null }]);
  assert.deepEqual(channel.sent.at(-1), { t: 'trip-ok', start: named('ACCUEIL'), destination: null, route: null, reason: '', id: 1 });
  assert.match(step('trip')[1], /^Départ : .*« Où allez-vous \? »$/);
  assert.deepEqual(events, ['linked true']);

  const both = { t: 'trip', start: 'ACCUEIL', destination: 'B2-05', id: 2, s: 'phone001', m: 3 };
  channel.receive(both);
  assert.deepEqual(events, ['linked true', 'joined']);
  assert.equal(pairing.isOpen, false, 'the sheet gives way to the walk');
  assert.deepEqual(channel.sent.slice(-2).map((message) => message.t), ['trip-ok', 'anchor'], 'the answer, then where to stand');
  assert.deepEqual(channel.of('trip-ok').at(-1), { t: 'trip-ok', ...TRIP, id: 2 });
  assert.equal(channel.of('trip-ok').length, 2, 'the app\'s own notifications repeat nothing');
  assert.equal(step('trip')[0], 'done');

  // The answer was lost: the phone asks again
  channel.receive({ ...both, m: 4 });
  assert.equal(trips.length, 2, 'the trip is not computed twice');
  assert.deepEqual(channel.sent.at(-1), { t: 'trip-ok', ...TRIP, id: 2 });
  assert.deepEqual(events, ['linked true', 'joined']);

  channel.receive({ ...CALIBRATE, s: 'phone001' });
  assert.equal(events.at(-1), 'follow');
  assert.equal(pairing.following, true);
});

test('another trip chosen on the phone: the figure stands at the new start, to be calibrated again', async () => {
  const context = await openPairing();
  const { pairing, channel, events, trips } = context;
  channel.receive({ t: 'hello', device: 'android', choose: true });
  channel.receive(CALIBRATE);
  events.length = 0;
  channel.receive({ t: 'trip', start: 'B2-05', destination: 'ACCUEIL', id: 5 });
  assert.deepEqual(trips, [{ start: 'B2-05', destination: 'ACCUEIL' }]);
  assert.deepEqual(events, ['joined'], 'the walk opens again');
  assert.equal(pairing.following, false);
  assert.equal(channel.of('anchor').at(-1).resume, false, '« Je suis au départ »');
});

test('a trip chosen on the PC: shown on the phone, the walk opens; its figures alone change nothing', async () => {
  const context = await openPairing({ trip: NO_TRIP });
  const { pairing, channel, events } = context;
  channel.receive({ t: 'hello', device: 'android', choose: true });
  context.setTrip({ ...NO_TRIP, start: named('ACCUEIL') });
  assert.deepEqual(channel.sent.at(-1), { t: 'trip-ok', ...NO_TRIP, start: named('ACCUEIL') }, 'no id: not an answer');
  context.setTrip(TRIP);
  assert.deepEqual(events, ['linked true', 'joined']);
  assert.deepEqual(channel.of('trip-ok').at(-1), { t: 'trip-ok', ...TRIP });

  const sent = channel.sent.length;
  pairing.tripChanged();
  assert.equal(channel.sent.length, sent, 'nothing new: nothing sent');
  // The user closed the walk; a door that closes changes the distance only
  context.setTrip({ ...TRIP, route: { ...ROUTE, distance: 131 } });
  assert.equal(channel.sent.length, sent + 1);
  assert.equal(events.filter((event) => event === 'joined').length, 1);
  // The way out: told to the phone, the map stays on the screen
  context.setTrip({ ...TRIP, destination: named('ENTREE_PRINCIPALE') }, { enter: false });
  assert.equal(channel.of('trip-ok').at(-1).destination.id, 'ENTREE_PRINCIPALE');
  assert.equal(events.filter((event) => event === 'joined').length, 1);
  // No route between the two places: said on the phone, no walk
  context.setTrip({ ...TRIP, route: null, reason: 'Le local est fermé.' });
  assert.equal(channel.of('trip-ok').at(-1).reason, 'Le local est fermé.');
  assert.match(context.step('trip')[1], /: Le local est fermé\. Choisissez un autre lieu/);
  assert.equal(events.filter((event) => event === 'joined').length, 1);
});

test('the walk closed on the PC: « Visite 3D » or the next calibration brings back the one of the phone', async () => {
  const context = await openPairing();
  const { pairing, channel, events } = context;
  assert.equal(pairing.resume(), false, 'nobody linked');
  channel.receive({ t: 'hello', device: 'android', choose: true });
  assert.equal(pairing.resume(), false, 'already open');
  channel.receive(CALIBRATE);
  context.walk = false;
  events.length = 0;
  assert.equal(pairing.resume(), true);
  assert.deepEqual(events, ['joined', 'follow'], 'the phone, still calibrated, drives it at once');

  // The trip changed on the PC meanwhile: the same
  events.length = 0;
  context.setTrip({ ...TRIP, destination: named('AMPHI_IBN_ROCHD') });
  assert.deepEqual(events, ['joined', 'follow']);

  // AR left, the walk closed, AR again
  channel.receive({ t: 'ar-ended' });
  context.walk = false;
  events.length = 0;
  channel.receive({ ...CALIBRATE, ts: 900 });
  assert.deepEqual(events, ['joined', 'follow']);
  assert.equal(channel.of('calibrated').length, 2);
  // No trip any more: nothing to stand on
  channel.receive({ t: 'ar-ended' });
  context.setTrip(NO_TRIP);
  channel.receive({ ...CALIBRATE, ts: 1900 });
  assert.equal(pairing.following, false);
  assert.equal(channel.of('calibrated').length, 2);
});

test('closing the walk on the PC keeps the phone linked and tells it so', async () => {
  const context = await openPairing();
  const { pairing, channel, events } = context;
  pairing.walkClosed();
  assert.deepEqual(events, [], 'nobody linked: nothing to say');
  channel.receive({ t: 'hello', device: 'android', choose: true });
  channel.receive(CALIBRATE);
  context.walk = false;
  pairing.walkClosed();
  assert.equal(channel.closed, false);
  assert.equal(pairing.joined, true);
  assert.match(events.at(-1), /toujours relié/);
  const [told] = channel.of('status');
  assert.equal(told.closed, true);
  assert.equal(told.guide, null, 'no arrow over the camera any more');
  assert.match(told.instruction, /Visite 3D/);

  // At the destination, the phone already shows « Arrivé »
  pairing.resume();
  context.walk = false;
  pairing.walkClosed({ arrived: true });
  assert.equal(channel.of('status').length, 1);

  // Closed by the phone's own choice of another trip: nothing to announce
  events.length = 0;
  pairing.onTrip = () => { pairing.walkClosed(); return TRIP; };
  channel.receive({ t: 'trip', id: 7, start: null, destination: 'B2-05' });
  assert.equal(channel.of('trip-ok').length, 1);
  assert.equal(events.some((event) => event.startsWith('notice')), false, String(events));
});

test('the phone page reloaded: the walk waits at the figure; only the last page that said hello counts', async () => {
  const { pairing, channel, events } = await openPairing();
  channel.receive({ t: 'hello', device: 'android', choose: true, s: 'page0001', m: 1 });
  channel.receive({ ...CALIBRATE, s: 'page0001' });
  assert.equal(pairing.following, true);
  events.length = 0;
  channel.receive({ t: 'hello', device: 'android', choose: true, s: 'page0002', m: 1 });
  assert.equal(pairing.following, false, 'the new page has another AR frame');
  assert.deepEqual(events, ['lost ar', 'joined']);
  assert.equal(channel.of('ready').length, 2);
  // The old tab says goodbye, or still sends poses: nothing changes
  channel.receive({ t: 'bye', s: 'page0001' });
  assert.equal(pairing.joined, true);
  channel.receive({ ...CALIBRATE, ts: 500, s: 'page0001' });
  assert.equal(pairing.following, false);
  channel.receive({ ...CALIBRATE, ts: 600, s: 'page0002' });
  assert.equal(pairing.following, true);
});

test('a phone that kept the page of an older version: it cannot choose, the sheet says what to do', async () => {
  const context = await openPairing({ trip: NO_TRIP });
  const { channel, events } = context;
  channel.receive({ t: 'hello', device: 'android' });
  assert.deepEqual(context.step('trip'), ['fail', 'Ce téléphone a gardé une ancienne page : rechargez-la sur le téléphone, ou choisissez le trajet ici.']);
  context.setTrip(TRIP); // chosen on the PC: `ready` is the only message that page knows
  assert.deepEqual(channel.sent.filter((message) => message.t !== 'anchor').at(-1), { t: 'ready', ...TRIP });
  assert.deepEqual(events, ['linked true', 'joined']);
});

test('the sheet: relays that do not answer, an address a phone cannot open, closed by the backdrop', async () => {
  const { pairing, channel, backdrop, step } = await openPairing({ trip: NO_TRIP });
  const warning = pairing.sheet.querySelector('#pair-warning');
  assert.equal(warning.hidden, true, 'an https address: nothing to say');
  channel.receive({ t: 'link-waiting', reason: 'délai dépassé' });
  assert.equal(step('relay')[0], 'fail');
  assert.match(step('relay')[1], /délai dépassé.*nouvel essai toutes les 2 s/);
  channel.receive({ t: 'link-relays', connected: 1, total: 2, names: ['broker.hivemq.com'] });
  assert.deepEqual(step('relay'), ['done', 'Relais prêt : broker.hivemq.com']);
  channel.receive({ t: 'link-lost' });
  assert.equal(step('relay')[0], 'pending');
  fire(backdrop, 'click');
  assert.equal(pairing.isOpen, false);
  assert.equal(channel.closed, true, 'nobody had joined: the room is closed');

  const local = await openPairing({ trip: NO_TRIP, href: 'http://localhost:8123/' });
  assert.equal(local.pairing.sheet.querySelector('#pair-warning').hidden, false);
  assert.match(local.pairing.sheet.querySelector('#pair-warning').textContent, /localhost/);
  assert.match(local.pairing.sheet.querySelector('#pair-qr').innerHTML, /<svg>/, 'the QR code is shown all the same');
});

test('a phone joins: screen kept on, link measured, anchor with the next QR card; bye ends both once', async () => {
  const { pairing, channel, events } = await openPairing();
  assert.match(pairing.sheet.querySelector('#pair-url').textContent, /\/phone\.html\?room=[A-HJ-NP-Z2-9]{8}$/, 'only the room in the QR');
  assert.equal(channel.pinging, false, 'nobody to measure yet');

  channel.receive({ t: 'hello', device: 'android' });
  assert.deepEqual(events, ['linked true', 'joined']);
  assert.equal(channel.pinging, true);
  assert.deepEqual(channel.of('ready')[0], { t: 'ready', ...TRIP });
  assert.equal(channel.of('ready')[0].destination.name, office.name);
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
  channel.receive(CALIBRATE);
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
  channel.receive(CALIBRATE);
  pairing.sendStatus({ instruction: 'Tout droit', remaining: 40, arrived: false, guide: null });
  assert.deepEqual(channel.of('status').at(-1), {
    t: 'status', instruction: 'Tout droit', remaining: 40, arrived: false, guide: null,
    nextQr: { name: 'Escalier Bloc B (2)', ahead: 17 }
  });
});
