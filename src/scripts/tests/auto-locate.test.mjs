/**
 * ==========================================================================
 * Module       : tests/auto-locate.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.7.0
 * Description  : Node tests of the door plaque matching (core/auto-locate):
 *                the text read on a plaque → the place of the building,
 *                with the usual reading mistakes, and nothing for text that
 *                is not a place.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { plaqueIndex, matchPlaque } from '../core/auto-locate.mjs';

const index = plaqueIndex(loadTestBuilding().places.values());
const placeOf = (text) => (matchPlaque(text, index) || {}).placeId || null;

test('room codes, however they are written or misread', () => {
  for (const text of ['A2-05', 'A205', 'A2.05', 'Salle A 2-05', 'LOCAL\nA2 O5', 'a2-o5', 'A2-O5 Bureau']) {
    assert.equal(placeOf(text), 'A2-05', text);
  }
  assert.equal(placeOf(['Bureau', 'A2-20']), 'A2-20');
  assert.equal(placeOf('B1-07'), 'B1-07');
  assert.equal(matchPlaque('A2.O5', index).read, 'A2-05');
});

test('named places by their distinctive name; nothing for other text', () => {
  assert.equal(placeOf('Amphithéâtre Ibn Khaldoun'), 'AMPHI_IBN_KHALDOUN');
  assert.equal(placeOf('AMPHI IBN ROCHD'), 'AMPHI_IBN_ROCHD');
  for (const text of ['Sortie de secours', 'Z9-99', 'A9-05', '', 'WC']) assert.equal(placeOf(text), null, text);
});
