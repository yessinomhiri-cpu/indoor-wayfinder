/**
 * ==========================================================================
 * Module       : tests/search-rank.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Node tests of core/search-rank.mjs, the ranking shared by
 *                the search panel and the visit sheet:
 *                - normalisation (accents, same length), words, sound keys,
 *                  slips counted to the start of a word;
 *                - each score tier, from the exact code down to the
 *                  letters in order, on made-up places;
 *                - on the SUP'COM building: room codes without their dash,
 *                  queries of several words, French spelling slips, the
 *                  official places first, nothing for nonsense;
 *                - the highlight of the matched parts (ranges, and the
 *                  <mark> of the search panel on the fake DOM).
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEARCH_SCORE, normalizeSearch, searchWords, soundKey, typoDistance, allowedSlips, slipMatch,
  searchScore, matchRanges, isMainPlace, compareMatches
} from '../core/search-rank.mjs';
import { highlight } from '../ui/search-results.mjs';
import { visitPlaces } from '../ui/visit-sheet.mjs';
import { FakeDocument } from './fake-dom.mjs';
import { loadTestBuilding } from './helpers.mjs';

const building = loadTestBuilding();
const places = building.getPlaces();

/** Places matching a query, best first (the search panel's order without distances). */
function search(query, list = places) {
  const text = normalizeSearch(query.trim());
  return list.map((place) => ({ place, relevance: searchScore(place, text) }))
    .filter((match) => match.relevance > 0)
    .sort((a, b) => compareMatches(a, b) || a.place.name.localeCompare(b.place.name, 'fr', { numeric: true }));
}

test('normalizeSearch: lower case without accents, one character for one, words split on spaces, dashes and apostrophes', () => {
  assert.equal(normalizeSearch('Électronique'), 'electronique');
  assert.equal(normalizeSearch('Entrée principale'), 'entree principale');
  assert.equal(normalizeSearch(null), '');
  assert.equal(normalizeSearch(undefined), '');
  assert.equal(normalizeSearch(0), '0');
  // The highlight relies on the same length, for every name of the building
  for (const place of places) assert.equal(normalizeSearch(place.name).length, place.name.length, place.name);
  assert.deepEqual(searchWords("Bureau d'ordre"), ['bureau', 'd', 'ordre']);
  assert.deepEqual(searchWords('Amphithéâtre IBN-KHALDOUN (2)'), ['amphitheatre', 'ibn', 'khaldoun', '2']);
  assert.deepEqual(searchWords('  '), []);
});

test('slips: French sounds, letters missing, added, changed or swapped, counted to the start of a word', () => {
  assert.equal(soundKey('amphitheatre'), 'amfiteatre');
  assert.equal(soundKey('salle'), 'sale');
  assert.equal(soundKey('physique'), 'fisique');
  assert.equal(soundKey('accueil'), 'acueil');

  assert.equal(typoDistance('administration', 'administration'), 0);
  assert.equal(typoDistance('adminstr', 'administration'), 1, 'a letter missing, the word still being typed');
  assert.equal(typoDistance('acceuil', 'accueil'), 1, 'two letters swapped count once');
  assert.equal(typoDistance('khaldon', 'khaldoun'), 1);
  assert.equal(typoDistance('khawarizmi', 'khawarezmi'), 1);
  assert.equal(typoDistance('ascenceur', 'ascenseur'), 1);
  assert.equal(typoDistance('abc', 'xyz', 2), 3, 'gives up above the limit');
  assert.equal(typoDistance('', 'word'), 0);
  assert.equal(typoDistance('word', ''), 3, 'max + 1 when nothing is near');

  assert.deepEqual([3, 4, 5, 7, 8, 12].map(allowedSlips), [0, 0, 1, 1, 2, 2]);
  assert.equal(slipMatch('amfi', 'amphitheatre'), true, 'as it sounds');
  assert.equal(slipMatch('bloq', 'bloc'), false, '4 letters: no slip forgiven');
  assert.equal(slipMatch('buvete', 'buvette'), true);
  assert.equal(slipMatch('amf', 'amphi'), true, '3 letters as they sound');
  assert.equal(slipMatch('zzzzz', 'buvette'), false);
});

test('searchScore: each tier, from the exact code down to the letters in order', () => {
  const room = { id: 'B2-05', code: 'B2-05', name: 'Local B2-05' };
  const amphi = { id: 'AMPHI_IBN_KHALDOUN', code: 'A0-22', name: 'Amphithéâtre IBN KHALDOUN' };
  const office = { id: 'BUREAU_D_ORDRE', name: "Bureau d'ordre" };
  const q = (text) => normalizeSearch(text.trim());

  assert.equal(searchScore(room, ''), 1, 'no query: every place');
  assert.equal(searchScore(room, q('B2-05')), SEARCH_SCORE.EXACT);
  assert.equal(searchScore(room, q('b205')), SEARCH_SCORE.EXACT, 'the dash is not needed');
  assert.equal(searchScore(room, q('b2 05')), SEARCH_SCORE.EXACT);
  assert.equal(searchScore(room, q('local b2-05')), SEARCH_SCORE.EXACT, 'the name');
  assert.equal(searchScore(room, q('b2')), SEARCH_SCORE.CODE_START);
  assert.equal(searchScore(room, q('b20')), SEARCH_SCORE.CODE_START, 'start of the code without its dash');
  assert.equal(searchScore(amphi, q('amphi')), SEARCH_SCORE.NAME_START);
  assert.equal(searchScore(amphi, q('khal')), SEARCH_SCORE.WORD_START);
  assert.equal(searchScore(amphi, q('amphi khal')), SEARCH_SCORE.ALL_WORDS);
  assert.equal(searchScore(office, q('ureau')), SEARCH_SCORE.IN_NAME);
  assert.equal(searchScore(office, q('u_d_o')), SEARCH_SCORE.IN_CODE, 'the id stands for a missing code');
  assert.equal(searchScore(amphi, q('amfi')), SEARCH_SCORE.SLIP);
  assert.equal(searchScore(amphi, q('khaldon')), SEARCH_SCORE.SLIP);
  assert.equal(searchScore(amphi, q('amfi khaldon')), SEARCH_SCORE.SLIP, 'every word, slips allowed');
  assert.equal(searchScore(amphi, q('kldn')), SEARCH_SCORE.LETTERS);
  assert.equal(searchScore(amphi, q('kl')), SEARCH_SCORE.NONE, 'letters in order: 3 at least');
  assert.equal(searchScore(amphi, q('amphi zzz')), SEARCH_SCORE.NONE, 'a word found nowhere');
  assert.equal(searchScore(room, q('#')), SEARCH_SCORE.NONE);
  assert.equal(searchScore(room, q('-')), SEARCH_SCORE.IN_NAME, 'a dash is in the name');
  assert.equal(searchScore(room, q('l20')), SEARCH_SCORE.NONE, 'letters in order: never for a code');
  // Tiers strictly ordered
  const tiers = Object.values(SEARCH_SCORE);
  assert.deepEqual([...tiers].sort((a, b) => b - a), tiers);
});

test('on the building: codes without their dash, several words, spelling slips, nothing for nonsense', () => {
  const first = (query) => search(query)[0];
  for (const query of ['b205', 'B2 05', 'b2-05', 'B2-05 ']) {
    assert.equal(first(query).place.code, 'B2-05', query);
    assert.equal(first(query).relevance, SEARCH_SCORE.EXACT, query);
  }
  const a20 = search('a2-0');
  assert.ok(a20.length >= 5, 'the rooms A2-01…');
  for (const match of a20) {
    assert.ok(match.place.code.startsWith('A2-0') && match.relevance === SEARCH_SCORE.CODE_START, `${match.place.name}: no stray room`);
  }
  assert.deepEqual(search('a20').map((match) => match.place.id), a20.map((match) => match.place.id), 'same places without the dash');

  assert.equal(first('amphi khal').place.id, 'AMPHI_IBN_KHALDOUN');
  assert.equal(first('khaldon').place.id, 'AMPHI_IBN_KHALDOUN');
  assert.equal(first('khawarizmi').place.id, 'AMPHI_KHAWAREZMI');
  assert.equal(first('acceuil').place.id, 'ACCUEIL', 'the usual misspelling');
  assert.equal(first('buvete').place.id, 'BUVETTE');
  assert.equal(first('kldn').place.id, 'AMPHI_IBN_KHALDOUN');
  assert.deepEqual(search('ascenceur').map((match) => match.place.id), ['ASCENSEUR_A', 'ASCENSEUR_B']);
  assert.deepEqual(search('amfi').map((match) => match.place.id).sort(), [
    'AMPHI_IBN_EL_HAITHEM', 'AMPHI_IBN_KHALDOUN', 'AMPHI_IBN_ROCHD', 'AMPHI_KHAWAREZMI'
  ]);
  assert.deepEqual(search('zzzz'), []);
  assert.deepEqual(search('xqw'), []);

  // A real match always outranks a slip: « escalier » lists the staircases only
  const stairs = search('escalier');
  assert.ok(stairs.length === 5 && stairs.every((match) => match.place.kind === 'stairs'));
  // Each place is found first by its own name or code
  for (const place of places.filter(isMainPlace)) {
    assert.equal(searchScore(place, normalizeSearch(place.name)), SEARCH_SCORE.EXACT, place.name);
    assert.equal(first(place.name).relevance, SEARCH_SCORE.EXACT, place.name);
  }
});

test('compareMatches: the best score first, then the official or surveyed places', () => {
  const official = { id: 'A', official: true };
  const surveyed = { id: 'B', surveyed: true };
  const plain = { id: 'C' };
  assert.equal(isMainPlace(official), true);
  assert.equal(isMainPlace(surveyed), true);
  assert.equal(isMainPlace(plain), false);
  assert.equal(isMainPlace(null), false);
  const sorted = [
    { place: plain, relevance: 65 },
    { place: official, relevance: 50 },
    { place: surveyed, relevance: 65 }
  ].sort(compareMatches);
  assert.deepEqual(sorted.map((match) => match.place.id), ['B', 'C', 'A']);

  // The visit sheet ranks the same way (dash-less code, slips)
  const listed = visitPlaces(places, 'b205', { limit: 3 });
  assert.equal(listed.places[0].code, 'B2-05');
  assert.equal(visitPlaces(places, 'khaldon').places[0].id, 'AMPHI_IBN_KHALDOUN');
});

test('highlight: the query in the name, else the start of each word it begins; the <mark> of the search panel', () => {
  assert.deepEqual(matchRanges('Entrée principale', 'entree'), [[0, 6]], 'accents keep the indexes');
  assert.deepEqual(matchRanges('Amphithéâtre IBN KHALDOUN', 'amphi khal'), [[0, 5], [17, 21]]);
  assert.deepEqual(matchRanges('Amphithéâtre IBN KHALDOUN', 'khal amphi'), [[0, 5], [17, 21]], 'sorted');
  assert.deepEqual(matchRanges('Escalier Bloc A (2)', 'bloc 2'), [[9, 13], [17, 18]]);
  assert.deepEqual(matchRanges('Buvette', 'buvete'), [], 'a slip: nothing marked');
  assert.deepEqual(matchRanges('Local B2-05', 'b205'), [[6, 11]], 'a code without its dash: the code, dash included');
  assert.deepEqual(matchRanges('Local B2-05', 'b2 05'), [[6, 11]]);
  assert.deepEqual(matchRanges('Local A2-05', 'a20'), [[6, 10]]);
  assert.deepEqual(matchRanges('Local A2-05', 'b20'), [], 'not in the name');
  assert.deepEqual(matchRanges('Buvette', ''), []);
  assert.deepEqual(matchRanges('', 'x'), []);
  assert.deepEqual(matchRanges('Bloc Bloc', 'bloc b'), [[0, 6]], 'the query itself, spaces included');
  assert.deepEqual(matchRanges('Bloc A Bloc B', 'bloc bloc'), [[0, 4], [7, 11]], 'one word marked once');

  const doc = new FakeDocument();
  const name = doc.createElement('div');
  highlight(name, 'Amphithéâtre IBN KHALDOUN', 'amphi khal', doc);
  assert.equal(name.textContent, 'Amphithéâtre IBN KHALDOUN', 'the name unchanged');
  assert.deepEqual(name.children.filter((child) => child.tagName === 'MARK').map((mark) => mark.textContent), ['Amphi', 'KHAL']);
  const plain = doc.createElement('div');
  highlight(plain, 'Buvette', 'buvete', doc);
  assert.equal(plain.textContent, 'Buvette');
  assert.equal(plain.children.length, 0);
});
