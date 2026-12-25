/**
 * ==========================================================================
 * Module       : tests/place-link.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the « QR du départ » content
 *                (core/place-link): the link that opens the app at a place,
 *                reading back a scanned link or a printed place id, and the
 *                warning when a phone cannot use the page's address.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { placeLink, readPlaceQr, addressWarning } from '../core/place-link.mjs';

test('address warning: « localhost » leads a phone nowhere, http refuses it the camera; https says nothing', () => {
  assert.equal(addressWarning('https://example.org/app/?depart=ACCUEIL'), '');
  for (const address of ['http://localhost:8123/', 'https://localhost/', 'http://127.0.0.1:8080/index.html', 'http://[::1]:8080/', 'http://app.localhost/']) {
    assert.match(addressWarning(address), /« localhost »/, address);
  }
  assert.match(addressWarning('http://192.168.1.20:8123/'), /pas en https/);
  assert.equal(addressWarning('https://localhost.example.org/'), '', 'only the whole name');
});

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
