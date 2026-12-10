/**
 * ==========================================================================
 * Module       : tests/place-link.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.5.0
 * Description  : Node tests of the « QR du départ » content
 *                (core/place-link): the link that opens the app at a place,
 *                and reading back a scanned link or a printed place id.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { placeLink, readPlaceQr } from '../core/place-link.mjs';

test('place link: the app at that place, current query dropped, destination carried', () => {
  assert.equal(placeLink('A2-05', 'https://example.org/app/index.html?debug&depart=B1-01#x'), 'https://example.org/app/?depart=A2-05');
  assert.equal(placeLink('A2-05', 'https://example.org/app/', 'A2-20'), 'https://example.org/app/?depart=A2-05&destination=A2-20');
});

test('scanned QR: a place link or a printed place id', () => {
  assert.deepEqual(readPlaceQr(placeLink('A2-05', 'https://example.org/', 'A2-20')), { placeId: 'A2-05', destinationId: 'A2-20' });
  assert.deepEqual(readPlaceQr('https://example.org/?depart=AMPHI_IBN_ROCHD'), { placeId: 'AMPHI_IBN_ROCHD', destinationId: null });
  assert.deepEqual(readPlaceQr('  ENTREE_PRINCIPALE \n'), { placeId: 'ENTREE_PRINCIPALE', destinationId: null });
  // A link without a start stays as it is (reported as an unknown QR code)
  assert.equal(readPlaceQr('https://example.org/other').placeId, 'https://example.org/other');
});
