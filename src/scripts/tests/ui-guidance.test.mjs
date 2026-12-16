/**
 * ==========================================================================
 * Module       : tests/ui-guidance.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-15
 * Version      : 5.0.0 (the route told by its QR cards; the route card of the way out)
 * Description  : Node tests of the guidance screens split from app.mjs
 *                (fake DOM of tests/fake-dom.mjs):
 *                - ui/toast.mjs: the toast and its timers, called without
 *                  `this` (Chrome throws « Illegal invocation » otherwise:
 *                  found by the smoke test of Sprint 9);
 *                - ui/nav-card.mjs: the guidance card and its progress bar;
 *                - ui/minimap.mjs: walls near the user, route, north mark;
 *                - ui/route-panel.mjs: route card, badges, hint line, the
 *                  way out in red, the route told by its QR cards and the
 *                  next card to scan;
 *                - ui/ar-hud.mjs and ui/camera-hud.mjs: the screens of the
 *                  AR and camera guidance, observers of their guides; the
 *                  next QR card along the route the camera mode follows.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, withGlobals } from './fake-dom.mjs';
import { StatusToast, showRenderFallback, TOAST_DEFAULT_MS } from '../ui/toast.mjs';
import { NavCard, routeProgress, detailLine } from '../ui/nav-card.mjs';
import { MiniMap, wallSegments, MINIMAP_RADIUS } from '../ui/minimap.mjs';
import { RoutePanel, stepBadge, stepClasses, hasSteps, mapHintText } from '../ui/route-panel.mjs';
import { ArHud, calibrationText, liftText, arUnavailableMessage, arBadgeText, LANDMARK_REFRESH_MS } from '../ui/ar-hud.mjs';
import { CameraHud, cameraHint, floorReachedText, minimapBearing, CAMERA_QR_HINT } from '../ui/camera-hud.mjs';
import { TURN_ICONS } from '../guidance/nav-format.mjs';
import { shortCardinal } from '../sensors/geo.mjs';

// ---------------------------------------------------------------- helpers

/** A navigation service with what the HUDs read (two rooms on floor 2). */
function fakeNavigation(overrides = {}) {
  const places = {
    'B2-05': { id: 'B2-05', name: 'Local B2-05', level: 2 },
    'B2-06': { id: 'B2-06', name: 'Local B2-06', level: 2 }
  };
  return {
    walkingSpeed: 1.2,
    route: { found: true, distance: 100 },
    destination: places['B2-05'],
    buildingMap: { getPlace: (id) => places[id] || null },
    placeAt: (level, x) => (level === 2 && x < 5 ? places['B2-06'] : null),
    levelName: (level) => (level === 0 ? 'Rez-de-chaussée' : `Étage ${level}`),
    nearbyPlaces: () => [],
    ...overrides
  };
}

/** A card that records what it was asked to show. */
function recordingCard() {
  const calls = [];
  return {
    calls,
    render: (content, total) => calls.push({ content, total }),
    wait: (text, sub) => calls.push({ wait: [text, sub] })
  };
}

/** `new Option(text, value)` of the browser, on the fake document. */
function fakeOption(doc) {
  return function Option(text, value) {
    const option = doc.createElement('option');
    option.textContent = text;
    option.value = value;
    return option;
  };
}

/** A square canvas whose 2D context records every call. */
function recordingCanvas(size) {
  const calls = [];
  const context = new Proxy({}, {
    get: (target, name) => (name in target ? target[name] : (...args) => calls.push([name, ...args])),
    set: (target, name, value) => { target[name] = value; return true; }
  });
  return { canvas: { width: size, height: size, getContext: (type) => (type === '2d' ? context : null) }, calls };
}

// ===========================================================================
// Toast
// ===========================================================================

test('StatusToast: shows, restarts its timer, hides itself; the timers are called without `this` (Chrome: « Illegal invocation »)', () => {
  const doc = new FakeDocument();
  const root = doc.createElement('div', { className: 'toast toast-hidden' });
  const message = doc.createElement('span');
  const pending = new Map();
  const cleared = [];
  let lastId = 0;
  // Like the browser's setTimeout: refuses to run as a method of another object
  function setTimer(callback, ms) {
    if (this !== undefined) throw new TypeError('Illegal invocation');
    pending.set(++lastId, { callback, ms });
    return lastId;
  }
  function clearTimer(id) {
    if (this !== undefined) throw new TypeError('Illegal invocation');
    cleared.push(id);
    pending.delete(id);
  }

  const toast = new StatusToast({ root, message }, { setTimer, clearTimer });
  assert.equal(toast.isVisible, false);
  assert.equal(toast.text, '');

  toast.show('Départ : Accueil');
  assert.equal(toast.isVisible, true);
  assert.equal(toast.text, 'Départ : Accueil');
  assert.deepEqual([...pending.values()].map((timer) => timer.ms), [TOAST_DEFAULT_MS]);

  toast.show('Itinéraire effacé', 2500);
  assert.equal(toast.text, 'Itinéraire effacé');
  assert.deepEqual(cleared, [null, 1], 'the first timer is cancelled by the second message');
  assert.deepEqual([...pending.keys()], [2]);
  assert.equal(pending.get(2).ms, 2500);

  pending.get(2).callback(); // time is up
  assert.equal(toast.isVisible, false);
  assert.equal(toast.text, '');
  assert.ok(root.classList.contains('toast-hidden'));
});

test('StatusToast: real timers and missing elements; showRenderFallback shows the « Application interrompue » banner', () => {
  const doc = new FakeDocument();
  const toast = new StatusToast({ root: doc.createElement('div', { className: 'toast-hidden' }), message: doc.createElement('span') });
  toast.show('Hors ligne', 60_000);
  assert.equal(toast.text, 'Hors ligne');
  toast.hide(); // clears the real timer: the test process can end
  assert.equal(toast.isVisible, false);

  const headless = new StatusToast({ root: null, message: null });
  headless.show('rien');
  headless.hide();
  assert.equal(headless.isVisible, false);
  assert.equal(headless.text, '');

  const banner = doc.createElement('section');
  banner.hidden = true;
  const explanation = doc.createElement('p');
  explanation.textContent = 'Texte par défaut';
  showRenderFallback({ root: banner, message: explanation });
  assert.equal(banner.hidden, false);
  assert.equal(explanation.textContent, 'Texte par défaut', 'no message: the default explanation stays');
  showRenderFallback({ root: banner, message: explanation }, 'WebGPU indisponible');
  assert.equal(explanation.textContent, 'WebGPU indisponible');
  assert.doesNotThrow(() => showRenderFallback({ root: null, message: null }, 'sans éléments'));
});

// ===========================================================================
// Guidance card
// ===========================================================================

test('routeProgress and detailLine: progress bar and detail line of the guidance card', () => {
  assert.equal(routeProgress(25, 100), 0.75);
  assert.equal(routeProgress(0, 100), 1);
  assert.equal(routeProgress(150, 100), 0, 'never below 0 (after a detour)');
  assert.equal(routeProgress(-5, 100), 1, 'never above 1');
  assert.equal(routeProgress(NaN, 100), 0, 'distance left unknown');
  assert.equal(routeProgress(10, 0), 0, 'route of unknown length');
  assert.equal(routeProgress(40, 100, true), 1, 'arrived: full bar');
  assert.equal(
    detailLine(['40 m restants · ≈ 1 min', null, 'Rez-de-chaussée', '', undefined, false, 'Accueil']),
    '40 m restants · ≈ 1 min · Rez-de-chaussée · Accueil'
  );
  assert.equal(detailLine([]), '');
});

test('NavCard: icon, distance, action, detail line, progress, then the off-route, arrived and waiting looks', () => {
  const doc = new FakeDocument();
  const elements = doc.build({ root: 'div', icon: 'path', distance: 'span', text: 'span', sub: 'span', progress: 'div' });
  const card = new NavCard(elements);

  card.render({ card: { icon: 'left', distance: '12 m', text: 'Tournez à gauche' }, sub: '40 m restants', remaining: 40 }, 160);
  assert.equal(elements.icon.getAttribute('d'), TURN_ICONS.left);
  assert.equal(elements.distance.textContent, '12 m');
  assert.equal(elements.text.textContent, 'Tournez à gauche');
  assert.equal(elements.sub.textContent, '40 m restants');
  assert.equal(elements.progress.style.width, '75%');
  assert.equal(elements.root.classList.contains('is-arrived'), false);
  assert.equal(elements.root.classList.contains('is-off-route'), false);

  card.render({ card: { icon: 'nowhere', distance: '', text: 'Hors itinéraire — recalcul…' }, remaining: 80, offRoute: true }, 160);
  assert.equal(elements.icon.getAttribute('d'), TURN_ICONS.straight, 'unknown icon: straight arrow');
  assert.equal(elements.sub.textContent, '');
  assert.equal(elements.progress.style.width, '50%');
  assert.ok(elements.root.classList.contains('is-off-route'));

  card.render({ card: { icon: 'arrive', distance: '', text: 'Vous êtes arrivé' }, sub: 'Local B2-05', remaining: 3, arrived: true }, 160);
  assert.equal(elements.icon.getAttribute('d'), TURN_ICONS.arrive);
  assert.equal(elements.progress.style.width, '100%');
  assert.ok(elements.root.classList.contains('is-arrived'));
  assert.equal(elements.root.classList.contains('is-off-route'), false);

  card.wait('Ouverture de la caméra…', 'Tenez le téléphone devant vous');
  assert.equal(elements.text.textContent, 'Ouverture de la caméra…');
  assert.equal(elements.sub.textContent, 'Tenez le téléphone devant vous');
  assert.equal(elements.distance.textContent, '');
  assert.equal(elements.progress.style.width, '0%');
  assert.equal(elements.root.classList.contains('is-arrived'), false);
});

// ===========================================================================
// Mini-map
// ===========================================================================

test('wallSegments: the wall and facade polylines become flat segments', () => {
  const segments = wallSegments({ walls: [[0, 0, 10, 0, 10, 10]], facade: [[100, 100, 110, 100]] });
  assert.ok(segments instanceof Float32Array);
  assert.deepEqual([...segments], [0, 0, 10, 0, 10, 0, 10, 10, 100, 100, 110, 100]);
  assert.equal(wallSegments(null).length, 0);
  assert.equal(wallSegments({ walls: [[1, 2]] }).length, 0, 'a lone point is no wall');
});

test('MiniMap: the walls near the user, the route ahead and the north mark; each floor is flattened once', () => {
  let floorsRead = 0;
  const building = {
    getFloor: (level) => {
      floorsRead++;
      return level === 0 ? { walls: [[0, 0, 10, 0, 10, 10]], facade: [[100, 100, 110, 100]] } : null;
    }
  };
  const miniMap = new MiniMap(building);
  const size = 180;
  const half = size / 2;
  const scale = half / MINIMAP_RADIUS;
  const { canvas, calls } = recordingCanvas(size);

  const drawn = miniMap.draw(canvas, { position: { x: 5, y: 5, level: 0 }, bearing: 0, ahead: [[5, 5], [5, 15], [15, 15]] });
  assert.equal(drawn, 2, 'the facade 100 m away is not drawn');
  // Plan metres → pixels around the user, y up (north)
  assert.ok(calls.some(([name, x, y]) => name === 'moveTo' && x === -5 * scale && y === 5 * scale));
  assert.ok(calls.some(([name, x, y]) => name === 'lineTo' && x === 5 * scale && y === 5 * scale));
  assert.ok(calls.some(([name, x, y]) => name === 'lineTo' && x === 10 * scale && y === -10 * scale), 'route ahead, 10 m east and north');
  const north = calls.find(([name, text]) => name === 'fillText' && text === 'N');
  assert.deepEqual(north.slice(2).map(Math.round), [half, 14], 'facing north: N at the top');
  assert.equal(floorsRead, 1);

  calls.length = 0;
  miniMap.draw(canvas, { position: { x: 5, y: 5, level: 0 }, bearing: 90 });
  assert.equal(floorsRead, 1, 'segments kept for the floor');
  const [, angle] = calls.find(([name]) => name === 'rotate');
  assert.ok(Math.abs(angle + Math.PI / 2) < 1e-9, 'heading up: the plan turns the other way');
  const turned = calls.find(([name, text]) => name === 'fillText' && text === 'N');
  assert.deepEqual(turned.slice(2).map(Math.round), [14, half], 'facing east: N on the left');
  assert.equal(calls.filter(([name]) => name === 'lineTo').length, 2 + 3, 'no route: walls and the user arrow only');

  assert.equal(miniMap.draw(canvas, { position: { x: 0, y: 0, level: 1 }, bearing: 0 }), 0, 'floor without walls');
  miniMap.setBuilding(building);
  miniMap.draw(canvas, { position: { x: 5, y: 5, level: 0 }, bearing: 0 });
  assert.equal(floorsRead, 3, 'another building: the floors are read again');
  assert.equal(new MiniMap().draw(canvas, { position: { x: 0, y: 0, level: 0 }, bearing: 0 }), 0, 'no building yet');
});

// ===========================================================================
// Route card
// ===========================================================================

test('Route card helpers: badges, classes, when the steps are listed, and the hint line above the dock', () => {
  let index = 0;
  const badges = ['start', 'walk', 'door', 'walk', 'stairs', 'walk', 'lift', 'warning', 'arrive'].map((kind) => {
    const badge = stepBadge({ kind }, index);
    index = badge.index;
    return badge.text;
  });
  assert.deepEqual(badges, ['•', '1', '⇥', '2', '▤', '3', '⇅', '!', '★'], 'only the walking steps are numbered');
  assert.deepEqual(stepClasses({ kind: 'walk' }), ['route-step']);
  assert.deepEqual(stepClasses({ kind: 'stairs' }), ['route-step', 'is-connector']);
  assert.deepEqual(stepClasses({ kind: 'lift' }), ['route-step', 'is-connector']);
  assert.deepEqual(stepClasses({ kind: 'warning' }), ['route-step', 'is-warning']);
  assert.deepEqual(stepClasses({ kind: 'door' }), ['route-step', 'is-door']);

  const here = { name: 'Accueil', level: 0, x: 1, y: 2 };
  assert.equal(hasSteps(here, { found: true, distance: 98 }), true);
  assert.equal(hasSteps(null, { found: true, distance: 98 }), false, 'no start yet');
  assert.equal(hasSteps(here, null), false);
  assert.equal(hasSteps(here, { found: false }), false);
  assert.equal(hasSteps(here, { found: true, distance: 0 }), false, 'already there');
  assert.equal(hasSteps(here, { found: true, distance: 0, legs: [{}] }), true, 'zero metres but legs to follow');

  assert.equal(mapHintText({ loaded: false }), 'Chargement du plan…');
  assert.equal(mapHintText({ loaded: true, surveying: true }), 'Relevé : touchez une salle pour la nommer.');
  assert.equal(mapHintText({ loaded: true, surveying: true, passageStarted: true }), 'Relevé : touchez l’autre côté du passage manquant.');
  assert.match(mapHintText({ loaded: true, position: null, route: null }), /^Scannez le QR de départ/);
  assert.equal(mapHintText({ loaded: true, position: here, route: { found: true, distance: 98 } }), 'Suivez la ligne cyan · glissez pour pivoter, pincez pour zoomer.');
  assert.equal(mapHintText({ loaded: true, position: here, route: null }), 'Position : Accueil. Choisissez une destination.');
});

test('RoutePanel: destination, sentence, numbered steps with directions, guidance buttons; hidden before its frame, it stays closed', async () => {
  const doc = new FakeDocument();
  const { panel, title, summary, steps, cameraButton, arButton } = doc.build({
    panel: 'section', title: 'h2', summary: 'p', steps: 'ol', cameraButton: 'button', arButton: 'button'
  });
  panel.hidden = true;
  let layouts = 0;
  const frames = [];
  const levelShort = (level) => (level ? `E${level}` : 'RDC');
  const destination = { id: 'B2-05', name: 'Local B2-05', level: 2 };
  const position = { name: 'Accueil', level: 0, x: 0, y: 0 };
  const route = {
    found: true,
    distance: 98,
    steps: [
      { kind: 'start', text: 'Départ : Accueil' },
      { kind: 'walk', text: 'Marchez 12 m', bearing: 0 },
      { kind: 'stairs', text: 'Montez au 2e étage' },
      { kind: 'walk', text: 'Marchez 30 m', bearing: 90 },
      { kind: 'arrive', text: 'Arrivée : Local B2-05' }
    ]
  };

  await withGlobals({ requestAnimationFrame: (callback) => frames.push(callback) }, () => {
    const routePanel = new RoutePanel({
      panel, title, summary, steps, guidanceButtons: [cameraButton, null, arButton], onLayout: () => layouts++, body: doc.body
    });
    routePanel.render({ destination, position, route, sentence: 'Depuis Accueil : 98 m', levelShort });
    assert.equal(title.textContent, 'Local B2-05 · E2');
    assert.equal(summary.textContent, 'Depuis Accueil : 98 m');
    assert.equal(panel.hidden, false);
    assert.ok(doc.body.classList.contains('has-route-panel'));
    assert.equal(routePanel.isOpen, false, 'slides in on the next frame');
    frames.shift()();
    assert.equal(routePanel.isOpen, true);
    assert.equal(layouts, 1, 'the 3D view is told the card changed height');

    assert.deepEqual(steps.children.map((item) => item.children[0].textContent), ['•', '1', '▤', '2', '★']);
    assert.deepEqual(steps.children.map((item) => item.children[1].textContent), route.steps.map((step) => step.text));
    assert.equal(steps.children[2].className, 'route-step is-connector');
    assert.equal(steps.children[1].children[2].textContent, shortCardinal(0), 'a walking step shows its direction');
    assert.equal(steps.children[3].children[2].textContent, shortCardinal(90));
    assert.equal(steps.children[0].children.length, 2);
    assert.equal(cameraButton.disabled, false);
    assert.equal(arButton.disabled, false);

    // No start yet: the sentence only, guidance off
    routePanel.render({ destination, position: null, route: null, sentence: 'Choisissez votre départ', levelShort });
    assert.equal(steps.children.length, 0);
    assert.equal(cameraButton.disabled, true);
    assert.equal(arButton.disabled, true);

    // Part of the 3D view under the card
    panel.rect = { top: 500, bottom: 800 };
    const canvas = { getBoundingClientRect: () => ({ bottom: 700 }) };
    assert.equal(routePanel.occlusion(canvas), 200);
    assert.equal(routePanel.occlusion(null), 0);

    // Hidden before its slide-in frame ran: the late frame does not reopen it
    routePanel.hide();
    assert.equal(layouts, 2);
    frames.shift()();
    assert.equal(routePanel.isOpen, false);
    assert.equal(panel.hidden, true);
    assert.equal(layouts, 2, 'nothing changed: no layout');
    assert.equal(doc.body.classList.contains('has-route-panel'), false);
    assert.equal(routePanel.occlusion(canvas), 0, 'a hidden card covers nothing');

    // Destination cleared: the card closes
    routePanel.render({ destination, position, route, sentence: '98 m', levelShort });
    frames.shift()();
    routePanel.render({ destination: null });
    assert.equal(panel.hidden, true);
    assert.equal(routePanel.isOpen, false);
  });
});

test('RoutePanel: the way out (« Sortie de secours ») is a red card, the others are not', async () => {
  const doc = new FakeDocument();
  const { panel, title, summary, steps } = doc.build({ panel: 'section', title: 'h2', summary: 'p', steps: 'ol' });
  const levelShort = (level) => (level ? `E${level}` : 'RDC');
  const exit = { id: 'PORTE_B_6', name: 'Entrée Bloc B (nord-est) 6', kind: 'exit', level: 0 };
  const route = { found: true, distance: 48, legs: [{}], steps: [{ kind: 'door', text: 'Sortez par : Entrée Bloc B (nord-est) 6' }] };
  await withGlobals({ requestAnimationFrame: () => {} }, () => {
    const routePanel = new RoutePanel({ panel, title, summary, steps, body: doc.body });
    routePanel.render({ destination: exit, position: { level: 2 }, route, sentence: '48 m', levelShort });
    assert.equal(title.textContent, '🚨 Sortie : Entrée Bloc B (nord-est) 6 · RDC');
    assert.ok(panel.classList.contains('is-emergency'));
    assert.equal(steps.children[0].className, 'route-step is-door');
    // Back to a place (« Annuler »): an ordinary card again
    routePanel.render({ destination: { id: 'B2-05', name: 'Local B2-05', level: 2 }, position: { level: 0 }, route, sentence: '98 m', levelShort });
    assert.equal(title.textContent, 'Local B2-05 · E2');
    assert.equal(panel.classList.contains('is-emergency'), false);
    // Undone to no destination: the card closes, not red any more
    routePanel.render({ destination: exit, position: { level: 2 }, route, sentence: '48 m', levelShort });
    routePanel.render({ destination: null });
    assert.equal(panel.hidden, true);
    assert.equal(panel.classList.contains('is-emergency'), false);
  });
});

test('RoutePanel: the route told by its QR cards and the next card, hidden when there is nothing to walk', async () => {
  const doc = new FakeDocument();
  const { panel, title, summary, steps, outline, nextQr } = doc.build({
    panel: 'section', title: 'h2', summary: 'p', steps: 'ol', outline: 'p', nextQr: 'p'
  });
  outline.hidden = true;
  nextQr.hidden = true;
  const levelShort = (level) => (level ? `E${level}` : 'RDC');
  const destination = { id: 'B2-05', name: 'Local B2-05', level: 2 };
  const route = { found: true, distance: 98, legs: [{}], steps: [{ kind: 'arrive', text: 'Arrivée : Local B2-05' }] };
  const landmarks = {
    outline: ['Accueil', 'Escalier Bloc B (2)', 'Local B2-05'],
    text: 'Accueil → Escalier Bloc B (2) → Local B2-05',
    nextQr: { name: 'Escalier Bloc B (2)', ahead: 14 }
  };
  await withGlobals({ requestAnimationFrame: () => {} }, () => {
    const routePanel = new RoutePanel({ panel, title, summary, steps, outline, nextQr, body: doc.body });
    routePanel.render({ destination, position: { level: 0 }, route, sentence: '98 m', levelShort, landmarks });
    assert.equal(outline.textContent, 'Accueil → Escalier Bloc B (2) → Local B2-05');
    assert.equal(outline.hidden, false);
    assert.equal(nextQr.textContent, 'Prochain QR : Escalier Bloc B (2), dans 14 m', 'the short line on the card');
    assert.equal(nextQr.hidden, false);

    // No card on the way: the outline only
    routePanel.render({ destination, position: { level: 0 }, route, sentence: '98 m', levelShort, landmarks: { ...landmarks, nextQr: null } });
    assert.equal(outline.hidden, false);
    assert.equal(nextQr.hidden, true);
    assert.equal(nextQr.textContent, '');

    // An empty outline (one name) is hidden too
    routePanel.render({ destination, position: { level: 0 }, route, sentence: '98 m', levelShort, landmarks: { outline: ['Local B2-05'], text: '', nextQr: null } });
    assert.equal(outline.hidden, true);

    // No start yet: no route to tell, even with stale landmarks
    routePanel.render({ destination, position: null, route: null, sentence: 'Choisissez votre départ', levelShort, landmarks });
    assert.equal(outline.hidden, true);
    assert.equal(nextQr.hidden, true);

    // Without landmarks (older callers): both lines hidden
    routePanel.render({ destination, position: { level: 0 }, route, sentence: '98 m', levelShort });
    assert.equal(outline.hidden, true);
    assert.equal(nextQr.hidden, true);

    // A card without the two lines still works
    const bare = new RoutePanel({ panel, title, summary, steps, body: doc.body });
    assert.doesNotThrow(() => bare.render({ destination, position: { level: 0 }, route, sentence: '98 m', levelShort, landmarks }));
  });
});

// ===========================================================================
// AR screen
// ===========================================================================

test('AR texts: calibration line, lift card, why AR cannot start, menu badge', () => {
  assert.equal(calibrationText({ calibration: { source: 'map', confidence: 0.82 }, floor: 'detected' }), 'Position calée sur les murs · confiance 82 % · sol détecté');
  assert.equal(calibrationText({ calibration: { source: 'manual', confidence: 1 } }), 'Position alignement manuel · confiance 100 % · recherche du sol…');
  assert.equal(
    calibrationText({ floor: 'estimated', guideArrow: 'calibrating' }),
    'Calibrage… marchez quelques mètres (flèche grise) · Position boussole · confiance 0 % · sol estimé'
  );
  assert.equal(liftText(0), 'Prenez l’ascenseur jusqu’au rez-de-chaussée');
  assert.equal(liftText(2), 'Prenez l’ascenseur jusqu’à l’étage 2');
  assert.match(arUnavailableMessage('webgpu-binding'), /chrome:\/\/flags\/#webxr-webgpu-binding/);
  assert.match(arUnavailableMessage('webgpu'), /^WebGPU indisponible/);
  assert.match(arUnavailableMessage('immersive-ar'), /Google Play Services for AR/);
  assert.match(arUnavailableMessage('webxr'), /^WebXR non disponible/);
  assert.equal(arUnavailableMessage('loading'), 'Vérification de l’AR en cours…');
  assert.equal(arBadgeText({ supported: true }), 'AR : WebGPU prête');
  assert.equal(arBadgeText({ supported: false, reason: 'webgpu-binding' }), 'AR : flag WebGPU-XR');
  assert.equal(arBadgeText({ supported: false, reason: 'loading' }), 'AR : vérification…');
  assert.equal(arBadgeText({ supported: false, reason: 'webxr' }), 'AR : non disponible');
});

test('ArHud: guidance and lift cards, calibration, mini-map, « Je suis à… » refreshed every 2 s keeping the choice', async () => {
  const doc = new FakeDocument();
  let clock = 0;
  let nearby = [
    { place: { id: 'B2-06', name: 'Local B2-06' }, distance: 3.4 },
    { place: { id: 'B2-05', name: 'Local B2-05' }, distance: 8.6 }
  ];
  const card = recordingCard();
  const drawn = [];
  const elements = doc.build({ root: 'div', minimap: 'canvas', calibration: 'p', liftButton: 'button', landmarkSelect: 'select' });
  const select = elements.landmarkSelect;

  await withGlobals({ Option: fakeOption(doc) }, () => {
    const hud = new ArHud({
      elements,
      card,
      miniMap: { draw: (canvas, state) => drawn.push({ canvas, state }) },
      navigation: fakeNavigation({ nearbyPlaces: () => nearby }),
      now: () => clock
    });
    hud.setVisible(true);
    assert.equal(elements.root.hidden, false);
    hud.start();
    assert.deepEqual(card.calls.pop(), { wait: ['Initialisation du suivi…', 'Visez le sol et marchez lentement'] });
    assert.equal(hud.lastState, null);

    const position = { level: 2, x: 3, y: 4 };
    const walking = { position, instruction: { text: 'Tout droit sur 12 m' }, remaining: 40, calibration: { source: 'map', confidence: 0.5 }, floor: 'detected' };
    hud.update(walking);
    assert.equal(hud.lastState, walking);
    let { content, total } = card.calls.pop();
    assert.equal(total, 100);
    assert.deepEqual(content.card, { distance: '12 m', text: 'Tout droit', icon: 'straight' });
    assert.equal(content.sub, '40 m restants · ≈ 1 min · Étage 2 · Local B2-06');
    assert.equal(elements.liftButton.hidden, true);
    assert.equal(elements.calibration.textContent, 'Position calée sur les murs · confiance 50 % · sol détecté');
    assert.equal(drawn.length, 1);
    assert.equal(drawn[0].canvas, elements.minimap);
    assert.deepEqual(select.children.map((option) => option.textContent), ['Je suis à…', 'Local B2-06 (≈ 3 m)', 'Local B2-05 (≈ 9 m)']);
    assert.equal(select.value, '');

    // The user picks a place; the list is not rebuilt within 2 s
    select.value = 'B2-05';
    nearby = [{ place: { id: 'B2-05', name: 'Local B2-05' }, distance: 2 }];
    clock = LANDMARK_REFRESH_MS - 1;
    hud.update({ position, awaitingLift: { toLevel: 0 }, remaining: 40 });
    ({ content } = card.calls.pop());
    assert.equal(content.card.text, 'Prenez l’ascenseur jusqu’au rez-de-chaussée');
    assert.equal(content.card.icon, 'lift');
    assert.equal(content.sub, 'À la sortie, touchez « Je suis sorti de l’ascenseur ».');
    assert.equal(elements.liftButton.hidden, false);
    assert.equal(select.children.length, 3, 'not refreshed yet');

    clock = LANDMARK_REFRESH_MS + 1;
    hud.update({ position, arrived: true, instruction: null, remaining: 0 });
    ({ content } = card.calls.pop());
    assert.equal(content.card.text, 'Vous êtes arrivé');
    assert.equal(content.sub, 'Local B2-05', 'arrived: the name of the destination');
    assert.equal(content.arrived, true);
    assert.equal(elements.liftButton.hidden, true);
    assert.deepEqual(select.children.map((option) => option.value), ['', 'B2-05']);
    assert.equal(select.value, 'B2-05', 'the choice is kept');

    hud.update(null);
    assert.equal(hud.lastState, null, 'session over: no state kept');
    assert.equal(card.calls.length, 0, 'nothing drawn without a state');
    hud.setVisible(false);
    assert.equal(elements.root.hidden, true);
  });
});

// ===========================================================================
// Camera screen
// ===========================================================================

test('Camera texts: sensor hints, « Je suis à l’étage N », heading of the mini-map', () => {
  assert.equal(cameraHint({ hasCompass: false }), 'Pas de boussole : clavier ↑ avancer · ↓ reculer · ← → tourner');
  assert.equal(cameraHint({ hasCompass: true, compassReliable: false }), 'Boussole perturbée : faites un 8 avec le téléphone');
  assert.equal(cameraHint({ hasCompass: true, compassReliable: true, motionSensor: false }), 'Capteur de pas indisponible');
  assert.equal(cameraHint({ hasCompass: true, compassReliable: true, motionSensor: true }), '');
  assert.equal(floorReachedText(0), 'Je suis au rez-de-chaussée');
  assert.equal(floorReachedText(3), 'Je suis à l’étage 3');
  assert.equal(minimapBearing({ heading: 0, targetBearing: 90 }), 0, 'a heading of 0° (north) is a heading');
  assert.equal(minimapBearing({ heading: null, targetBearing: 90 }), 90);
  assert.equal(minimapBearing({ targetBearing: 45 }), 45);
});

test('CameraHud: guidance card, mini-map turned by the compass, floor button and sensor hint', () => {
  const doc = new FakeDocument();
  const card = recordingCard();
  const drawn = [];
  const elements = doc.build({ minimap: 'canvas', floorButton: 'button', hint: 'p' });
  const hud = new CameraHud({ elements, card, miniMap: { draw: (canvas, state) => drawn.push(state) }, navigation: fakeNavigation() });

  hud.start();
  assert.deepEqual(card.calls.pop(), { wait: ['Ouverture de la caméra…', 'Tenez le téléphone devant vous'] });
  assert.equal(elements.floorButton.hidden, true);
  assert.equal(elements.hint.hidden, true);

  const position = { level: 0, x: 10, y: 10 };
  hud.update({ position, instruction: { text: 'Tout droit sur 40 m' }, remaining: 40, heading: null, targetBearing: 270, hasCompass: false });
  const { content, total } = card.calls.pop();
  assert.deepEqual(content.card, { distance: '40 m', text: 'Tout droit', icon: 'straight' });
  assert.equal(content.sub, '40 m restants · ≈ 1 min · Rez-de-chaussée', 'no room here: floor only');
  assert.equal(total, 100);
  assert.equal(drawn.pop().bearing, 270, 'no compass: the route direction is up');
  assert.equal(elements.hint.hidden, false);
  assert.match(elements.hint.textContent, /^Pas de boussole/);
  assert.equal(elements.floorButton.hidden, true);

  hud.update({
    position: { level: 2, x: 1, y: 1 }, instruction: null, remaining: 12, heading: 15, targetBearing: 270,
    hasCompass: true, compassReliable: true, motionSensor: true, awaitingFloorChange: true, nextLevel: 2
  });
  assert.equal(card.calls.pop().content.sub, '12 m restants · ≈ 1 min · Étage 2 · Local B2-06');
  assert.equal(drawn.pop().bearing, 15);
  assert.equal(elements.floorButton.hidden, false);
  assert.equal(elements.floorButton.textContent, 'Je suis à l’étage 2');
  assert.equal(elements.hint.hidden, true);
  assert.equal(elements.hint.textContent, '');

  hud.update({ position, arrived: true, remaining: 0, heading: 15, hasCompass: true, compassReliable: true, motionSensor: true });
  const arrived = card.calls.pop().content;
  assert.equal(arrived.card.text, 'Vous êtes arrivé');
  assert.equal(arrived.sub, 'Local B2-05');
  assert.equal(elements.floorButton.hidden, true);
});

test('CameraHud: the next QR card along the route followed, past the card the user stands at', () => {
  const doc = new FakeDocument();
  const elements = doc.build({ minimap: 'canvas', floorButton: 'button', hint: 'p', qr: 'p' });
  const stairs = { id: 'ESCALIER_B', name: 'Escalier Bloc B', level: 2, x: 25, y: 1 };
  const start = { id: 'B2-01', name: 'Local B2-01', level: 2, x: 0, y: 1 };
  let listed = 0;
  const navigation = fakeNavigation({
    buildingMap: { getPlace: () => null, floorHeight: 3.6 },
    checkpoints: () => { listed++; return [start, stairs]; },
    position: { level: 2, x: 0, y: 0, placeId: 'B2-01' }
  });
  const hud = new CameraHud({ elements, card: recordingCard(), miniMap: { draw: () => {} }, navigation });
  const route = { found: true, distance: 40, legs: [{ level: 2, points: [[0, 0], [40, 0]] }] };
  const state = (x, extra = {}) => ({
    route, position: { level: 2, x, y: 0 }, instruction: { text: 'Tout droit' }, remaining: 40 - x,
    heading: 90, targetBearing: 90, hasCompass: true, compassReliable: true, motionSensor: true, ...extra
  });

  hud.start();
  assert.equal(elements.qr.hidden, true);
  hud.update(state(0));
  assert.equal(elements.qr.textContent, `Prochain QR : Escalier Bloc B, dans 25 m — ${CAMERA_QR_HINT}`, 'not the start card');
  assert.equal(elements.qr.hidden, false);
  hud.update(state(5));
  assert.equal(elements.qr.textContent, `Prochain QR : Escalier Bloc B, dans 20 m — ${CAMERA_QR_HINT}`, 'the walker comes nearer');
  hud.update(state(10));
  assert.equal(listed, 1, 'the cards of the route found once, not 5 times per second');

  // Under the feet (2 m) and past it: no card
  hud.update(state(24));
  assert.equal(elements.qr.hidden, true);
  assert.equal(elements.qr.textContent, '');

  // The card read by the camera: the new start, a new route from it
  navigation.position = { level: 2, x: 25, y: 1, placeId: 'ESCALIER_B' };
  const back = { found: true, distance: 25, legs: [{ level: 2, points: [[25, 0], [0, 0]] }] };
  hud.update({ ...state(25), route: back });
  assert.equal(elements.qr.textContent, `Prochain QR : Local B2-01, dans 25 m — ${CAMERA_QR_HINT}`, 'not the card just read');
  assert.equal(listed, 2);

  // Arrived, or no route followed: no line
  hud.update(state(40, { arrived: true }));
  assert.equal(elements.qr.hidden, true);
  assert.equal(hud.nextQr({ position: { level: 2, x: 0, y: 0 } }), null);
  assert.equal(hud.nextQr(null), null);
});
