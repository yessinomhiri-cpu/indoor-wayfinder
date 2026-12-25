/**
 * ==========================================================================
 * Module       : tests/qr-cards.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the printable QR cards (Sprint 11):
 *                - core/qr-cards.mjs on the real SUP'COM building: its 15
 *                  cards floor by floor, links the app's scanner reads back
 *                  to the same place, chosen places (`?lieux=`), 6 cards per
 *                  A4 page, the summary line;
 *                - ui/qr-cards-page.mjs (fake DOM): the pages, each card's
 *                  QR of its link, name, floor, hint and id; « Imprimer »;
 *                  the unknown places named; no card, no printing;
 *                - qr-cards.html: the elements the page module needs, the
 *                  pinned generator, the menu link of the app.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTestBuilding } from './helpers.mjs';
import { FakeDocument, fire } from './fake-dom.mjs';
import { qrCards, cardPages, cardsSummary, CARDS_PER_PAGE, QR_CARD_HINT } from '../core/qr-cards.mjs';
import { readPlaceQr } from '../core/place-link.mjs';
import { QrCardsPage } from '../ui/qr-cards-page.mjs';

const buildingMap = loadTestBuilding();
const BASE = 'https://example.org/indoor-wayfinder/qr-cards.html?lieux=X';

test('qrCards: the building’s 15 cards, floor by floor then by name, each link read back to its place by the app’s scanner', () => {
  const { cards, unknown } = qrCards(buildingMap, { base: BASE });
  const profile = JSON.parse(readFileSync(new URL('../../assets/buildings/supcom/building.json', import.meta.url), 'utf8'));
  assert.equal(cards.length, 15);
  assert.deepEqual(unknown, []);
  assert.deepEqual(cards.map((card) => card.id).sort(), [...profile.qrCodes].sort());
  for (let i = 1; i < cards.length; i++) {
    const a = buildingMap.levels.indexOf(cards[i - 1].level);
    const b = buildingMap.levels.indexOf(cards[i].level);
    assert.ok(a < b || (a === b && cards[i - 1].name.localeCompare(cards[i].name, 'fr', { numeric: true }) <= 0), `${cards[i - 1].name} before ${cards[i].name}`);
  }
  for (const card of cards) {
    const place = buildingMap.getPlace(card.id);
    assert.equal(card.name, place.name);
    assert.equal(card.levelName, buildingMap.levelName(place.level));
    assert.equal(card.link, `https://example.org/indoor-wayfinder/?depart=${encodeURIComponent(card.id)}`, 'the app next to the page, its query dropped');
    assert.deepEqual(readPlaceQr(card.link), { placeId: card.id, destinationId: null });
  }
});

test('qrCards: chosen places (any place, each once), the unknown ones named; 6 cards per A4 page; the summary', () => {
  const { cards, unknown } = qrCards(buildingMap, { base: BASE, ids: ['B2-05', ' ACCUEIL ', 'NOPE', 'B2-05', 'ESCALIER_A'] });
  assert.deepEqual(cards.map((card) => card.id), ['ACCUEIL', 'ESCALIER_A', 'B2-05'], 'ground floor first');
  assert.deepEqual(unknown, ['NOPE']);
  assert.deepEqual(qrCards(buildingMap, { base: BASE, ids: [] }).cards.length, 15, 'no choice: the building’s cards');

  assert.equal(CARDS_PER_PAGE, 6);
  const fifteen = Array.from({ length: 15 }, (_, i) => i);
  assert.deepEqual(cardPages(fifteen).map((page) => page.length), [6, 6, 3]);
  assert.deepEqual(cardPages(fifteen, 4).map((page) => page.length), [4, 4, 4, 3]);
  assert.deepEqual(cardPages([]), []);
  assert.deepEqual(cardPages([1, 2], 0).map((page) => page.length), [1, 1], 'at least one card per page');
  assert.equal(cardsSummary(15, 3, 'SUP’COM'), '15 cartes QR · SUP’COM · 3 pages A4');
  assert.equal(cardsSummary(1, 1, 'SUP’COM'), '1 carte QR · SUP’COM · 1 page A4');
  assert.equal(cardsSummary(0, 0, 'SUP’COM'), 'Aucune carte QR à imprimer · SUP’COM');
});

test('QrCardsPage: the A4 pages, each card’s QR of its link with name, floor, hint and id; « Imprimer »; unknown places named', () => {
  const doc = new FakeDocument();
  const elements = doc.build({ root: 'main', summary: 'p', printButton: 'button', warning: 'p' });
  const encoded = [];
  let printed = 0;
  const page = new QrCardsPage({
    elements,
    qrSvg: (text) => { encoded.push(text); return `<svg data-text="${text}"></svg>`; },
    print: () => { printed++; },
    document: doc
  });
  const { cards } = qrCards(buildingMap, { base: BASE });
  page.render({ cards, unknown: ['NOPE'], buildingName: 'SUP’COM' });
  assert.equal(elements.summary.textContent, '15 cartes QR · SUP’COM · 3 pages A4');
  assert.equal(elements.warning.textContent, 'Lieux inconnus, ignorés : NOPE');
  assert.equal(elements.warning.hidden, false);
  const pages = elements.root.querySelectorAll('section.qr-page');
  assert.deepEqual(pages.map((section) => section.querySelectorAll('article.qr-card').length), [6, 6, 3]);
  assert.equal(pages[2].getAttribute('aria-label'), 'Page 3 sur 3');
  assert.deepEqual(encoded, cards.map((card) => card.link));

  const first = pages[0].querySelector('article.qr-card');
  assert.equal(first.querySelector('.qr-card-brand').textContent, 'Indoor Wayfinder · SUP’COM');
  assert.equal(first.querySelector('.qr-card-code').innerHTML, `<svg data-text="${cards[0].link}"></svg>`);
  assert.equal(first.querySelector('.qr-card-code').getAttribute('aria-label'), `QR code : ${cards[0].name}`);
  assert.equal(first.querySelector('.qr-card-name').textContent, cards[0].name);
  assert.equal(first.querySelector('.qr-card-level').textContent, cards[0].levelName);
  assert.equal(first.querySelector('.qr-card-hint').textContent, QR_CARD_HINT);
  assert.equal(first.querySelector('.qr-card-id').textContent, cards[0].id);
  assert.equal(elements.printButton.disabled, false);
  fire(elements.printButton, 'click');
  assert.equal(printed, 1);

  // Again with nothing to print: no page, no printing, no warning
  page.render({ cards, buildingName: 'SUP’COM', address: '⚠ localhost' });
  assert.equal(elements.warning.hidden, false);
  assert.equal(elements.warning.textContent, '⚠ localhost', 'cards that would lead a phone nowhere');
  page.render({ cards: [], buildingName: 'SUP’COM' });
  assert.equal(elements.root.querySelectorAll('section.qr-page').length, 0);
  assert.equal(elements.printButton.disabled, true);
  assert.equal(elements.warning.hidden, true);
  assert.equal(elements.summary.textContent, 'Aucune carte QR à imprimer · SUP’COM');
});

test('qr-cards.html: the elements of the page module, the pinned generator, and the app’s menu link to it', () => {
  const html = readFileSync(new URL('../../qr-cards.html', import.meta.url), 'utf8');
  for (const id of ['qr-cards', 'qr-cards-summary', 'qr-cards-warning', 'btn-print-cards']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /"qrcode-generator": "https:\/\/cdn\.jsdelivr\.net\/npm\/qrcode-generator@1\.4\.4\/\+esm"/);
  assert.match(html, /<script type="module" src="scripts\/ui\/qr-cards-page\.mjs"><\/script>/);
  assert.match(html, /href="styles\/qr-cards\.css"/);
  const app = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(app, /<a id="btn-qr-cards" class="menu-item" href="qr-cards\.html" role="menuitem">/);
  const sw = readFileSync(new URL('../../sw.mjs', import.meta.url), 'utf8');
  for (const file of ['qr-cards.html', 'scripts/ui/qr-cards-page.mjs', 'scripts/core/qr-cards.mjs', 'styles/qr-cards.css']) {
    assert.ok(sw.includes(`new URL('${file}', SCOPE_URL)`), `${file} cached for offline printing`);
  }
});
