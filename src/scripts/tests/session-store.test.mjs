/**
 * ==========================================================================
 * Module       : tests/session-store.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Version      : 5.0.0
 * Description  : Node tests of the last position kept on the device
 *                (core/session-store.mjs) and of its banner
 *                (ui/resume-banner.mjs, fake DOM of tests/fake-dom.mjs):
 *                - saved and loaded for its building only, forgotten when
 *                  old or damaged, nothing kept in private mode;
 *                - a position taken back keeps its time and its source, so
 *                  an old one never looks new;
 *                - the banner texts: « Continuer » for a recent QR card,
 *                  « Scanner le QR » first when old or estimated;
 *                - the start given back to the NavigationService.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, fire, MemoryStorage } from './fake-dom.mjs';
import {
  SessionStore, SESSION_STORAGE_KEY, SESSION_MAX_AGE_MS, SESSION_FRESH_MS, SAVED_SOURCE,
  sessionAge, isSessionFresh, ageText, resumeText, sessionStart
} from '../core/session-store.mjs';
import { ResumeBanner } from '../ui/resume-banner.mjs';
import { NavigationService, POSITION_SOURCE } from '../app/navigation-service.mjs';
import { Router } from '../core/router.mjs';
import { loadTestBuilding } from './helpers.mjs';

const MINUTE = 60 * 1000;
const levelShort = (level) => (level ? `E${level}` : 'RDC');
const accueil = Object.freeze({ level: 0, x: 12.5, y: 40.25, name: 'Accueil', placeId: 'ACCUEIL', source: 'qr' });

/** A store on a memory storage, with a clock the test moves. */
function createStore(entries) {
  const clock = { now: 1_000_000 };
  const storage = new MemoryStorage(entries);
  const store = new SessionStore({ storage, now: () => clock.now });
  return { store, storage, clock };
}

// ===========================================================================
// SessionStore
// ===========================================================================

test('session: the last start and the trip kept for its building, read back as they were', () => {
  const { store, storage, clock } = createStore();
  assert.equal(store.load('supcom'), null, 'nothing kept yet');
  const record = store.save({ building: 'supcom', position: accueil, destinationId: 'B2-05' });
  assert.deepEqual(
    { ...record },
    { v: 1, building: 'supcom', level: 0, x: 12.5, y: 40.25, name: 'Accueil', placeId: 'ACCUEIL', source: 'qr', destinationId: 'B2-05', at: clock.now }
  );
  assert.ok(storage.getItem(SESSION_STORAGE_KEY), 'in localStorage');

  clock.now += 5 * MINUTE;
  const back = store.load('supcom');
  assert.deepEqual({ ...back }, { ...record });
  assert.ok(Object.isFrozen(back));
  assert.equal(store.load('other-building'), null, 'another building: not offered');
  assert.ok(store.load('supcom'), '… and not forgotten for this one');

  // A point of the plan (no place) and no destination
  store.save({ building: 'supcom', position: { level: 2, x: 3, y: 4, name: 'Couloir (E2)', placeId: null, source: 'map' } });
  const point = store.load('supcom');
  assert.equal(point.placeId, null);
  assert.equal(point.destinationId, null);
  assert.deepEqual(sessionStart(point), { level: 2, x: 3, y: 4, name: 'Couloir (E2)', placeId: null });
  assert.equal(sessionStart(back), 'ACCUEIL', 'a place: its id');

  store.clear();
  assert.equal(store.load('supcom'), null);
  assert.equal(store.save({ building: 'supcom', position: null }), null, 'no position: nothing to keep');
});

test('session: forgotten after 12 h, kept despite a clock a little behind, damaged records dropped', () => {
  const { store, storage, clock } = createStore();
  store.save({ building: 'supcom', position: accueil });
  clock.now += SESSION_MAX_AGE_MS;
  assert.ok(store.load('supcom'), 'just 12 h: still there');
  clock.now += 1;
  assert.equal(store.load('supcom'), null, 'older: forgotten');
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null, 'and removed');

  // Saved, then the phone's clock was set back 30 s
  store.save({ building: 'supcom', position: accueil });
  clock.now -= 30 * 1000;
  assert.ok(store.load('supcom'));
  clock.now -= 10 * MINUTE;
  assert.equal(store.load('supcom'), null, 'from the future: not trusted');

  const damaged = [
    'not json',
    JSON.stringify({ v: 2, building: 'supcom', level: 0, x: 1, y: 1, at: clock.now }),
    JSON.stringify({ v: 1, building: 'supcom', level: 0.5, x: 1, y: 1, at: clock.now }),
    JSON.stringify({ v: 1, building: 'supcom', level: 0, x: 'a', y: 1, at: clock.now }),
    JSON.stringify({ v: 1, building: '', level: 0, x: 1, y: 1, at: clock.now }),
    JSON.stringify({ v: 1, building: 'supcom', level: 0, x: 1, y: 1 }),
    JSON.stringify(null)
  ];
  for (const text of damaged) {
    storage.setItem(SESSION_STORAGE_KEY, text);
    assert.equal(store.load('supcom'), null, text);
    assert.equal(storage.getItem(SESSION_STORAGE_KEY), null, `removed: ${text}`);
  }

  // Odd but harmless fields are cleaned
  storage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ v: 1, building: 'supcom', level: 1, x: 1, y: 2, at: clock.now, name: 'x'.repeat(500), placeId: 42, source: null }));
  const cleaned = store.load('supcom');
  assert.equal(cleaned.name, 'Position enregistrée');
  assert.equal(cleaned.placeId, null);
  assert.equal(cleaned.source, 'manual');
});

test('session: private mode, a full storage, a refused storage: nothing kept, no error', () => {
  const none = new SessionStore({ storage: null });
  assert.equal(none.save({ building: 'supcom', position: accueil }), null);
  assert.equal(none.load('supcom'), null);
  assert.doesNotThrow(() => none.clear());

  const full = new SessionStore({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} } });
  assert.equal(full.save({ building: 'supcom', position: accueil }), null);

  const refused = new SessionStore({ storage: { getItem: () => { throw new Error('SecurityError'); }, setItem: () => {}, removeItem: () => { throw new Error('SecurityError'); } } });
  assert.equal(refused.load('supcom'), null);
  assert.doesNotThrow(() => refused.clear());
});

test('session: a position taken back (« Continuer ») keeps its time and how it was known', () => {
  const { store, clock } = createStore();
  const first = store.save({ building: 'supcom', position: accueil, destinationId: 'B2-05' });
  clock.now += 14 * MINUTE;
  // The navigation gives it back with the source « saved »; the trip changes
  const again = store.save({ building: 'supcom', position: { ...accueil, source: SAVED_SOURCE }, destinationId: 'A2-05' });
  assert.equal(again.at, first.at, 'not made new');
  assert.equal(again.source, 'qr');
  assert.equal(again.destinationId, 'A2-05');
  clock.now += 2 * MINUTE;
  assert.equal(isSessionFresh(store.load('supcom'), clock.now), false, '16 min after the scan: a scan is asked for');

  // Somewhere else (the record lost meanwhile): kept as « saved », never fresh
  store.clear();
  const lost = store.save({ building: 'supcom', position: { ...accueil, source: SAVED_SOURCE } });
  assert.equal(lost.source, SAVED_SOURCE);
  assert.equal(isSessionFresh(lost, clock.now), false);
});

// ===========================================================================
// Banner texts
// ===========================================================================

test('session texts: age, fresh only for an exact place under 15 min, what to do', () => {
  assert.equal(ageText(20 * 1000), 'à l’instant');
  assert.equal(ageText(5 * MINUTE + 59 * 1000), 'il y a 5 min');
  assert.equal(ageText(59 * MINUTE), 'il y a 59 min');
  assert.equal(ageText(60 * MINUTE), 'il y a 1 h');
  assert.equal(ageText(150 * MINUTE), 'il y a 2 h');
  assert.equal(ageText(-5), 'à l’instant');

  const at = 1_000_000;
  const record = { ...accueil, at };
  assert.equal(sessionAge(record, at - 10), 0, 'never below 0');
  assert.equal(isSessionFresh(record, at + SESSION_FRESH_MS), true);
  assert.equal(isSessionFresh(record, at + SESSION_FRESH_MS + 1), false);
  for (const source of ['plaque', 'manual', 'map']) assert.equal(isSessionFresh({ ...record, source }, at), true, source);
  for (const source of ['camera', 'ar', 'gps', 'saved']) assert.equal(isSessionFresh({ ...record, source }, at), false, source);
  assert.equal(isSessionFresh(null, at), false);

  const fresh = resumeText(record, { now: at + 5 * MINUTE, levelShort });
  assert.deepEqual(fresh, {
    title: 'Dernière position : Accueil (RDC), il y a 5 min',
    detail: 'Continuez d’ici, ou rescannez si vous avez bougé.',
    fresh: true
  });
  const old = resumeText(record, { now: at + 40 * MINUTE, levelShort });
  assert.equal(old.fresh, false);
  assert.match(old.detail, /^Vous avez pu bouger depuis : scannez le prochain QR/);
  const estimated = resumeText({ ...record, source: 'camera', name: 'Couloir (E2)', level: 2 }, { now: at, levelShort });
  assert.equal(estimated.title, 'Dernière position : Couloir (E2) (E2), à l’instant');
  assert.match(estimated.detail, /^Position estimée \(guidage ou GPS\)/);
});

// ===========================================================================
// ResumeBanner
// ===========================================================================

test('ResumeBanner: « Continuer » first for a recent card, « Scanner le QR » first otherwise; ✕ only hides', () => {
  const doc = new FakeDocument();
  const elements = doc.build({
    banner: 'section', title: 'p', detail: 'p', continueButton: 'button', scanButton: 'button', closeButton: 'button'
  });
  elements.banner.hidden = true;
  const calls = [];
  const banner = new ResumeBanner({
    elements,
    onContinue: (record) => calls.push(['continue', record.placeId]),
    onScan: (record) => calls.push(['scan', record === undefined ? 'none' : 'record'])
  });
  const record = { ...accueil, at: 0 };
  assert.equal(banner.isShown, false);

  banner.show(record, resumeText(record, { now: MINUTE, levelShort }));
  assert.equal(banner.isShown, true);
  assert.equal(elements.title.textContent, 'Dernière position : Accueil (RDC), il y a 1 min');
  assert.equal(elements.continueButton.textContent, 'Continuer');
  assert.equal(elements.scanButton.textContent, 'Rescanner');
  assert.ok(elements.continueButton.classList.contains('btn-action-primary'));
  assert.ok(elements.scanButton.classList.contains('btn-action-secondary'));
  assert.equal(elements.banner.classList.contains('is-uncertain'), false);
  fire(elements.continueButton, 'click');
  assert.deepEqual(calls.pop(), ['continue', 'ACCUEIL']);
  assert.equal(banner.isShown, false, 'a choice closes it');

  banner.show(record, resumeText(record, { now: 30 * MINUTE, levelShort }));
  assert.equal(elements.continueButton.textContent, 'Utiliser quand même');
  assert.equal(elements.scanButton.textContent, 'Scanner le QR');
  assert.ok(elements.scanButton.classList.contains('btn-action-primary'));
  assert.equal(elements.scanButton.classList.contains('btn-action-secondary'), false);
  assert.ok(elements.continueButton.classList.contains('btn-action-secondary'));
  assert.ok(elements.banner.classList.contains('is-uncertain'));
  fire(elements.scanButton, 'click');
  assert.deepEqual(calls.pop(), ['scan', 'record']);

  banner.show(record, resumeText(record, { now: MINUTE, levelShort }));
  fire(elements.closeButton, 'click');
  assert.equal(banner.isShown, false);
  assert.equal(calls.length, 0, '✕ chooses nothing');
  fire(elements.continueButton, 'click');
  assert.equal(calls.length, 0, 'a hidden banner does nothing');
  banner.show(null, { title: '', detail: '', fresh: true });
  assert.equal(banner.isShown, false, 'nothing to show');
});

// ===========================================================================
// Back in the navigation
// ===========================================================================

test('session start: given back to the navigation as « saved », the trip with it', () => {
  const buildingMap = loadTestBuilding();
  const router = new Router(buildingMap);
  router.useHeuristic = true;
  const navigation = new NavigationService({ buildingMap, router });
  const { store, clock } = createStore();
  const place = buildingMap.getPlace('ACCUEIL');
  store.save({ building: 'supcom', position: { level: place.level, x: place.x, y: place.y, name: place.name, placeId: place.id, source: 'qr' }, destinationId: 'B2-05' });
  clock.now += 3 * MINUTE;

  const record = store.load('supcom');
  assert.equal(POSITION_SOURCE.SAVED, SAVED_SOURCE);
  navigation.setPlace(sessionStart(record), POSITION_SOURCE.SAVED);
  navigation.selectDestination(record.destinationId);
  assert.equal(navigation.position.placeId, 'ACCUEIL');
  assert.equal(navigation.position.source, 'saved');
  assert.ok(navigation.hasRoute);
  // Saved again by the app: the scan's time and source stay
  const again = store.save({ building: 'supcom', position: navigation.position, destinationId: navigation.destinationId });
  assert.equal(again.at, record.at);
  assert.equal(again.source, 'qr');
});
