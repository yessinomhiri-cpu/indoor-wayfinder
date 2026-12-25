/**
 * ==========================================================================
 * Module       : tests/scanner.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-18
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (closed while the preview starts; watch: the camera guidance image read without a second camera)
 * Description  : Node tests of sensors/qr-scanner.mjs:
 *                - the camera error messages shown on the scan screen
 *                  (describeCameraError);
 *                - watch(): the QR cards read on the camera guidance's own
 *                  image (fake BarcodeDetector, frames and clock): no
 *                  getUserMedia, smaller frames at a slower pace, and the
 *                  camera left running when the reading stops.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { describeCameraError, QrScanner, WATCH_INTERVAL_MS, WATCH_MAX_SIDE, SCAN_INTERVAL_MS } from '../sensors/qr-scanner.mjs';
import { withGlobals, flush } from './fake-dom.mjs';

test('camera blocked: says how to allow it in Chrome and in Android settings', () => {
  for (const name of ['NotAllowedError', 'SecurityError', 'PermissionDeniedError']) {
    const { title, text } = describeCameraError(name);
    assert.equal(title, 'Caméra bloquée pour ce site');
    assert.match(text, /cadenas/);
    assert.match(text, /Paramètres Android/);
  }
});

test('camera busy, missing, unsupported, silent: each has its own explanation', () => {
  assert.equal(describeCameraError('NotReadableError').title, 'Caméra occupée');
  assert.equal(describeCameraError('AbortError').title, 'Caméra occupée');
  assert.equal(describeCameraError('NotFoundError').title, 'Aucune caméra trouvée');
  assert.equal(describeCameraError('NotSupportedError').title, 'Caméra indisponible dans ce navigateur');
  assert.equal(describeCameraError('NoFrames').title, 'La caméra ne renvoie pas d’image');
  assert.equal(describeCameraError('DecoderError').title, 'Lecteur de QR non chargé');
});

test('unknown errors still give an action and keep the error name for support', () => {
  const { title, text } = describeCameraError('WeirdError');
  assert.equal(title, 'Caméra indisponible');
  assert.match(text, /Réessayez/);
  assert.match(text, /WeirdError/);
  assert.ok(describeCameraError(undefined).text.length > 10);
});

test('closed while the preview was starting: a quiet end, the camera released; a real failure is still explained', async () => {
  const said = [];
  const { log, error } = console;
  console.log = () => {};
  console.error = (...parts) => said.push(parts.join(' '));
  try {
    const track = { stopped: 0, stop() { this.stopped++; } };
    const devices = { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) } };
    await withGlobals({ BarcodeDetector: fakeDetector({ value: '', sources: [] }), navigator: devices, cancelAnimationFrame: () => {} }, async () => {
      const scanner = new QrScanner();
      const canvas = { getContext: () => ({}) };
      let refuse;
      const video = { srcObject: null, play: () => new Promise((_, reject) => { refuse = reject; }) };
      const starting = scanner.start(video, canvas);
      while (!refuse) await flush();
      scanner.stop(); // the browser then rejects play() with an AbortError
      refuse(Object.assign(new Error('interrupted'), { name: 'AbortError' }));
      await starting;
      assert.equal(scanner.isScanning, false);
      assert.ok(track.stopped > 0);
      assert.deepEqual(said, []);

      const broken = { srcObject: null, play: async () => { throw new Error('no codec'); } };
      await assert.rejects(scanner.start(broken, canvas));
      assert.equal(said.length, 1);
    });
  } finally {
    Object.assign(console, { log, error });
  }
});

// ===========================================================================
// watch(): the camera guidance image
// ===========================================================================

/** A BarcodeDetector that sees `value` in every frame it is given. */
function fakeDetector(seen) {
  return class FakeBarcodeDetector {
    static async getSupportedFormats() { return ['qr_code']; }
    async detect(source) {
      seen.sources.push(source);
      return seen.value ? [{ rawValue: seen.value }] : [];
    }
  };
}

test('watch: the QR cards on the camera guidance image, without a second camera, left running at the end', async () => {
  const seen = { value: 'ESCALIER_B2', sources: [] };
  const frames = [];
  let clock = 10000;
  const track = { stopped: false, stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track] };
  const video = { readyState: 4, HAVE_ENOUGH_DATA: 4, videoWidth: 1280, videoHeight: 720, srcObject: stream };
  const draws = [];
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: (source, ...box) => draws.push(box) }) };
  const log = console.log;
  console.log = () => {};
  try {
    await withGlobals({
      BarcodeDetector: fakeDetector(seen),
      requestAnimationFrame: (callback) => frames.push(callback),
      cancelAnimationFrame: () => {},
      performance: { now: () => clock }
    }, async () => {
      const scanner = new QrScanner();
      const read = [];
      scanner.subscribe((value) => read.push(value));
      assert.equal(await scanner.watch(video, canvas), true);
      assert.equal(scanner.isScanning, true);
      assert.equal(await scanner.watch(video, canvas), false, 'already watching');
      await flush();
      assert.deepEqual(read, ['ESCALIER_B2'], 'read at once');
      assert.equal(seen.sources[0], canvas);
      assert.deepEqual([canvas.width, canvas.height], [WATCH_MAX_SIDE, 540], 'a smaller frame: the 3D arrow keeps its pace');
      assert.deepEqual(draws[0], [0, 0, WATCH_MAX_SIDE, 540]);

      // The next display frames: no read before the watch interval
      frames.shift()();
      clock += WATCH_INTERVAL_MS - 1;
      frames.shift()();
      await flush();
      assert.equal(seen.sources.length, 1, `slower than the scan screen (${SCAN_INTERVAL_MS} ms)`);
      clock += 1;
      seen.value = 'ACCUEIL';
      frames.shift()();
      await flush();
      assert.deepEqual(read, ['ESCALIER_B2', 'ACCUEIL'], 'another card on the way');

      // Stopped: the reading ends, the camera of the guidance goes on
      scanner.stop();
      assert.equal(scanner.isScanning, false);
      assert.equal(track.stopped, false, 'the guidance still films');
      assert.equal(video.srcObject, stream);
      clock += 1000;
      while (frames.length) frames.shift()();
      await flush();
      assert.equal(seen.sources.length, 2, 'no read after stop');

      // Watched again later: it reads again
      assert.equal(await scanner.watch(video, canvas), true);
      await flush();
      assert.deepEqual(read, ['ESCALIER_B2', 'ACCUEIL', 'ACCUEIL'], 'a new reading forgets the last card');
      scanner.stop();
    });
  } finally {
    console.log = log;
  }
});

test('watch: nothing to read from — no canvas context, a stop during the start, a video not ready', async () => {
  const seen = { value: 'B2-05', sources: [] };
  const frames = [];
  const log = console.log;
  console.log = () => {};
  try {
    await withGlobals({
      BarcodeDetector: fakeDetector(seen),
      requestAnimationFrame: (callback) => frames.push(callback),
      cancelAnimationFrame: () => {},
      performance: { now: () => 10000 }
    }, async () => {
      const scanner = new QrScanner();
      const video = { readyState: 4, HAVE_ENOUGH_DATA: 4, videoWidth: 640, videoHeight: 480, srcObject: null };
      assert.equal(await scanner.watch(video, { getContext: () => null }), false, 'no 2D context');
      assert.equal(await scanner.watch(null, null), false);

      const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => {} }) };
      const pending = scanner.watch(video, canvas);
      scanner.stop(); // the camera mode closed before the decoder was ready
      assert.equal(await pending, false);
      assert.equal(scanner.isScanning, false);

      // A video still opening: nothing read until it has a frame
      const opening = { readyState: 1, HAVE_ENOUGH_DATA: 4, videoWidth: 0, videoHeight: 0 };
      assert.equal(await scanner.watch(opening, canvas), true);
      await flush();
      assert.equal(seen.sources.length, 0);
      Object.assign(opening, { readyState: 4, videoWidth: 640, videoHeight: 480 });
      frames.shift()();
      await flush();
      assert.equal(seen.sources.length, 1, 'read once it plays');
      assert.deepEqual([canvas.width, canvas.height], [640, 480], 'small enough: not scaled');
      scanner.stop();
    });
  } finally {
    console.log = log;
  }
});
