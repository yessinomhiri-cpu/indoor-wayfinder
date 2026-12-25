/**
 * ==========================================================================
 * Module       : sensors/qr-scanner.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (closed while its preview starts: a quiet end; watch: QR codes read on a camera image already open — the camera guidance — without a second camera; Observer base class, several observers, repeat filter tested in Node; a photo missed by the native detector is tried with jsQR; QR camera reader, camera retries, explained errors)
 * Description  : Reads QR codes from the device camera. Uses the native
 *                BarcodeDetector API when available (Chrome Android 83+),
 *                and falls back to the jsQR library loaded from jsDelivr.
 *                Observer pattern (core/observable.mjs): subscribe(fn) for
 *                every code read; onDetect(fn) keeps its v4 meaning (one
 *                callback, replaced by the next call). The same code seen
 *                again within 2 s is reported once (DetectionFilter).
 *                watch(video, canvas) reads the codes of a video another
 *                module opened (the camera guidance shows the QR cards on
 *                the way): no getUserMedia, a slower pace and smaller
 *                frames, and stop() leaves that camera running.
 * ==========================================================================
 */

import { Observable } from '../core/observable.mjs';

// ---------------------------------------------------------------------------
// jsQR fallback – loaded from the import map in index.html
// The dynamic import avoids blocking the main thread when
// BarcodeDetector is natively available.
// ---------------------------------------------------------------------------

/** @type {Function|null} Lazy-loaded reference to the jsQR function */
let jsQRFunction = null;

/**
 * loadJsQR
 * --------
 * Dynamically imports the jsQR library from jsDelivr (version pinned in
 * the import map). Called only when BarcodeDetector is unavailable.
 *
 * @returns {Promise<Function>} The jsQR scanning function.
 */
async function loadJsQR() {
  if (jsQRFunction) return jsQRFunction;

  try {
    const module = await import('jsqr');
    jsQRFunction = module.default || module;
    console.log('[scanner] jsQR loaded as fallback');
    return jsQRFunction;
  } catch (error) {
    console.error('[scanner] Failed to load jsQR:', error);
    throw new Error('Cannot load QR scanner library');
  }
}

// ===========================================================================
// Pace of the reading
// ===========================================================================

/** ms between two reads on the scan screen (≈ 6–7 per second). */
export const SCAN_INTERVAL_MS = 150;
/** ms between two reads of the camera guidance's image (its 3D arrow comes first). */
export const WATCH_INTERVAL_MS = 400;
/** Longest side (px) of a frame read while watching: a card held 1–2 m away stays readable. */
export const WATCH_MAX_SIDE = 960;

// ===========================================================================
// Camera start: settings to try, and what to tell the user when it fails
// ===========================================================================

/** getUserMedia settings, from preferred to most permissive. */
const CAMERA_ATTEMPTS = [
  { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
  { video: { facingMode: { ideal: 'environment' } }, audio: false },
  { video: true, audio: false }
];

/**
 * cameraError
 * -----------
 * @param {string} name – DOMException name of the failure.
 * @param {*} cause – Original error.
 * @returns {Error} Error whose `name` keeps the reason (shown to the user).
 */
function cameraError(name, cause) {
  const error = new Error(describeCameraError(name).title);
  error.name = name || 'Error';
  error.cause = cause;
  return error;
}

/**
 * describeCameraError
 * -------------------
 * What went wrong with the camera, and how to fix it on an Android phone.
 *
 * @param {string} name – Error name (getUserMedia DOMException, or
 *   'PlaybackError' / 'NoFrames' from the scanner).
 * @returns {{title:string, text:string}} French message for the scan screen.
 */
export function describeCameraError(name) {
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return {
        title: 'Caméra bloquée pour ce site',
        text: 'Touchez le cadenas 🔒 à gauche de l’adresse → Autorisations → Caméra → Autoriser, puis « Réessayer ». '
          + 'Si rien ne change : Paramètres Android → Applications → Chrome → Autorisations → Appareil photo → Autoriser.'
      };
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return {
        title: 'Caméra occupée',
        text: 'Une autre application ou un autre onglet utilise la caméra (appareil photo, appel vidéo…). Fermez-le, puis « Réessayer ».'
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return {
        title: 'Aucune caméra trouvée',
        text: 'Importez une image du QR code, ou choisissez votre point de départ dans la liste.'
      };
    case 'NotSupportedError':
    case 'TypeError':
      return {
        title: 'Caméra indisponible dans ce navigateur',
        text: 'Ouvrez le lien de l’application en HTTPS dans Google Chrome.'
      };
    case 'DecoderError':
      return {
        title: 'Lecteur de QR non chargé',
        text: 'Connectez-vous à Internet une fois pour charger le lecteur, puis « Réessayer ». En attendant, choisissez votre départ dans la liste.'
      };
    case 'NoFrames':
    case 'PlaybackError':
      return {
        title: 'La caméra ne renvoie pas d’image',
        text: 'Fermez les autres applications qui utilisent la caméra, puis « Réessayer ». Sinon, fermez et rouvrez Chrome.'
      };
    default:
      return {
        title: 'Caméra indisponible',
        text: `Réessayez, ou importez une image du QR code${name ? ` (${name})` : ''}.`
      };
  }
}

// ===========================================================================
// Repeat filter: the camera sees the same code on many frames in a row
// ===========================================================================

/**
 * DetectionFilter
 * ---------------
 * Lets a code through once, then ignores it while it stays in view: the
 * same value seen again within `cooldownMs` of its last report is dropped.
 * A different code always goes through.
 */
export class DetectionFilter {
  /**
   * @param {Object} [options]
   * @param {number} [options.cooldownMs=2000] – Minimum ms between two reports of the same value.
   * @param {Function} [options.now=Date.now] – Clock (ms), injected by the tests.
   */
  constructor({ cooldownMs = 2000, now = Date.now } = {}) {
    this.cooldownMs = cooldownMs;
    this.now = now;
    this.reset();
  }

  /** Forgets the last value (a new scan session starts). */
  reset() {
    this.lastValue = null;
    this.lastTime = -Infinity;
  }

  /**
   * accept
   * ------
   * @param {string} value – Raw content of the code read.
   * @returns {boolean} True when the value must be reported.
   */
  accept(value) {
    if (typeof value !== 'string' || value === '') return false;
    const time = this.now();
    if (value === this.lastValue && time - this.lastTime < this.cooldownMs) return false;
    this.lastValue = value;
    this.lastTime = time;
    return true;
  }
}

// ===========================================================================
// QrScanner class
// ===========================================================================

/**
 * QrScanner
 * ---------
 * Manages the camera feed and continuously scans frames for QR codes.
 *
 * Usage:
 *   const scanner = new QrScanner();
 *   scanner.subscribe((qrData) => console.log('Scanned:', qrData));
 *   await scanner.start(video, canvas);   // opens camera, begins scanning
 *   scanner.stop();                       // releases camera
 *
 * The scanner avoids reporting the same QR code twice in a row by
 * keeping a short cooldown per code value (DetectionFilter).
 */
export class QrScanner extends Observable {
  // --- DOM elements ---
  /** @type {HTMLVideoElement} Live camera feed (created internally) */
  #videoElement = null;

  /** @type {HTMLCanvasElement} Off-screen canvas for frame analysis */
  #canvasElement = null;

  /** @type {CanvasRenderingContext2D} 2D context of the canvas */
  #canvasContext = null;

  // --- Detection back-end ---
  /** @type {BarcodeDetector|null} Native detector (Chrome Android) */
  #nativeDetector = null;

  /** @type {boolean} True when using jsQR instead of BarcodeDetector */
  #useJsQrFallback = false;

  // --- State ---
  /** @type {boolean} True while the scan loop is active */
  #isScanning = false;

  /** @type {number|null} requestAnimationFrame ID (for cancellation) */
  #animationFrameId = null;

  /** @type {MediaStream|null} Active camera MediaStream */
  #mediaStream = null;

  /** @type {Function|null} Unsubscribes the callback given to onDetect() */
  #onDetectUnsubscribe = null;

  /** @type {DetectionFilter} Same code within 2 s → reported once */
  #filter = new DetectionFilter({ cooldownMs: 2000 });

  /** @type {Promise<void>|null} Backend probe, awaited before start */
  #backendReady = null;

  /** @type {boolean} True while one async detection is in flight */
  #isDetecting = false;

  /** @type {number} Timestamp of the last detection attempt */
  #lastDetectionAt = 0;

  /** @type {number} Generation token used to cancel a pending start */
  #startGeneration = 0;

  /** @type {boolean} False while watching a video another module opened */
  #ownsStream = true;

  /** @type {number} ms between two detection attempts */
  #intervalMs = SCAN_INTERVAL_MS;

  /** @type {number} Longest side (px) of the frames read */
  #maxSide = Infinity;

  // -----------------------------------------------------------------------
  // Constructor
  // -----------------------------------------------------------------------

  /**
   * constructor
   * -----------
   * Detects whether BarcodeDetector is available and prepares the
   * appropriate scanning back-end.
   */
  constructor() {
    super('qr-scanner');
    this.#backendReady = this.#detectBackend();
  }

  // -----------------------------------------------------------------------
  // Back-end detection
  // -----------------------------------------------------------------------

  /**
   * #detectBackend  (private)
   * -------------------------
   * Checks the browser for native BarcodeDetector support.
   * Sets #useJsQrFallback = true if the native API is missing or
   * does not support the 'qr_code' format.
   */
  async #detectBackend() {
    // globalThis, not window: no ReferenceError where there is no window
    const Detector = globalThis.BarcodeDetector;
    if (typeof Detector === 'function') {
      try {
        const formats = await Detector.getSupportedFormats();
        if (formats.includes('qr_code')) {
          this.#nativeDetector = new Detector({
            formats: ['qr_code']
          });
          console.log('[scanner] Using native BarcodeDetector');
          return;
        }
      } catch (error) {
        console.warn('[scanner] BarcodeDetector probe failed:', error);
      }
    }

    this.#useJsQrFallback = true;
    console.log('[scanner] Will use jsQR fallback');
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * onDetect
   * --------
   * Registers THE callback that fires every time a QR code is read: a new
   * call replaces the previous callback (v4 behaviour). Use subscribe() to
   * add observers next to it.
   *
   * @param {Function|null} callback – fn(qrDataString); null removes it.
   * @returns {Function} unsubscribe
   */
  onDetect(callback) {
    if (this.#onDetectUnsubscribe) this.#onDetectUnsubscribe();
    this.#onDetectUnsubscribe = typeof callback === 'function' ? this.subscribe(callback) : null;
    return this.#onDetectUnsubscribe || (() => false);
  }

  /**
   * scanImage
   * ---------
   * Decodes a QR code from an uploaded image file. Useful on desktops without
   * a camera and as a fallback when camera permission is denied.
   *
   * @param {File} file – Image file chosen by the user.
   * @returns {Promise<string|null>} QR payload, or null when none is found.
   */
  async scanImage(file) {
    await this.#backendReady;
    if (this.#useJsQrFallback) {
      await loadJsQR();
    }

    const bitmap = await createImageBitmap(file);
    const maxSide = 1024;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, width, height);
    if (typeof bitmap.close === 'function') bitmap.close();

    if (!this.#useJsQrFallback && this.#nativeDetector) {
      try {
        const barcodes = await this.#nativeDetector.detect(canvas);
        if (barcodes.length > 0) return barcodes[0].rawValue;
      } catch (error) {
        console.warn('[scanner] Native detection failed on the photo:', error);
      }
      // A small, tilted or pale code missed by the native detector: jsQR
      // tries too (one photo, so the extra time does not matter)
      try {
        await loadJsQR();
      } catch {
        return null; // offline and never loaded: the native answer stands
      }
    }

    if (!jsQRFunction) return null;
    const imageData = context.getImageData(0, 0, width, height);
    const result = jsQRFunction(imageData.data, imageData.width, imageData.height);
    return result ? result.data : null;
  }

  /**
   * start
   * -----
   * Opens the rear camera, displays the feed in the given <video>
   * element, and begins the scan loop.
   *
   * @param {HTMLVideoElement} videoElement – Visible video element for
   *        the camera preview.
   * @param {HTMLCanvasElement} canvasElement – Hidden canvas used to
   *        grab pixel data from the video.
   * @throws {Error} If camera access is denied or unavailable.
   */
  async start(videoElement, canvasElement) {
    if (this.#isScanning) return; // already running

    const generation = ++this.#startGeneration;
    this.#ownsStream = true;
    this.#intervalMs = SCAN_INTERVAL_MS;
    this.#maxSide = Infinity;

    this.#videoElement = videoElement;
    this.#canvasElement = canvasElement;
    this.#canvasContext = canvasElement.getContext('2d', {
      willReadFrequently: true
    });
    if (!this.#canvasContext) {
      throw new Error('Contexte canvas 2D indisponible');
    }

    // Wait for the BarcodeDetector probe before choosing a backend
    await this.#backendReady;
    if (generation !== this.#startGeneration) return;

    // Load jsQR (if needed) WHILE the camera opens: on a slow network the
    // preview must not stay black until the library is downloaded.
    let decoderError = null;
    const decoderReady = this.#useJsQrFallback
      ? loadJsQR().catch((error) => { decoderError = error; })
      : Promise.resolve();

    // Request camera access (prefer rear camera). Some phones refuse the
    // preferred settings: retry with simpler ones, except when the user or
    // the browser blocked the camera (retrying would not help).
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw cameraError('NotSupportedError', null);
    }
    let stream = null;
    let lastError = null;
    for (const constraints of CAMERA_ATTEMPTS) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (error) {
        lastError = error;
        console.warn('[scanner] getUserMedia failed:', error && error.name, error && error.message);
        if (error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) break;
      }
    }
    if (!stream) throw cameraError(lastError && lastError.name, lastError);

    // The overlay may have been closed while the permission prompt was open
    if (generation !== this.#startGeneration) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.#mediaStream = stream;

    // Connect stream to video element
    try {
      this.#videoElement.srcObject = stream;
      await this.#videoElement.play();
    } catch (error) {
      this.#releaseMediaStream();
      if (generation !== this.#startGeneration) return; // stop() while the preview was starting: not a failure
      console.error('[scanner] Video playback failed:', error);
      throw cameraError('PlaybackError', error);
    }

    if (generation !== this.#startGeneration) {
      this.#releaseMediaStream();
      return;
    }

    // The preview is visible; now the decoder must be ready to read QR codes
    await decoderReady;
    if (decoderError) {
      this.#releaseMediaStream();
      throw cameraError('DecoderError', decoderError);
    }
    if (generation !== this.#startGeneration) {
      this.#releaseMediaStream();
      return;
    }

    // Start scan loop
    this.#isScanning = true;
    this.#filter.reset();
    this.#lastDetectionAt = 0;
    console.log('[scanner] Scanning started');
    this.#scanLoop();
  }

  /**
   * watch
   * -----
   * Reads the QR codes of a video another module opened and plays (the
   * camera guidance): no second getUserMedia — a phone gives the rear
   * camera to one stream at a time. Reads are slower and frames smaller,
   * so the 3D arrow drawn over the same image keeps its frame rate.
   * stop() ends the reading and leaves that camera running.
   *
   * @param {HTMLVideoElement} videoElement – A playing camera preview.
   * @param {HTMLCanvasElement} canvasElement – Canvas to grab the frames
   *        (may be off-screen).
   * @param {Object} [options]
   * @param {number} [options.intervalMs=WATCH_INTERVAL_MS] – ms between two reads.
   * @param {number} [options.maxSide=WATCH_MAX_SIDE] – Longest side of a frame read (px).
   * @returns {Promise<boolean>} True when the reading started; false when
   *          the scanner is busy, the canvas has no 2D context, the decoder
   *          cannot load, or stop() came first.
   */
  async watch(videoElement, canvasElement, { intervalMs = WATCH_INTERVAL_MS, maxSide = WATCH_MAX_SIDE } = {}) {
    if (this.#isScanning || !videoElement || !canvasElement) return false;
    const generation = ++this.#startGeneration;
    const context = canvasElement.getContext('2d', { willReadFrequently: true });
    if (!context) return false;

    await this.#backendReady;
    if (this.#useJsQrFallback) {
      try {
        await loadJsQR();
      } catch {
        return false;
      }
    }
    if (generation !== this.#startGeneration || this.#isScanning) return false;

    this.#videoElement = videoElement;
    this.#canvasElement = canvasElement;
    this.#canvasContext = context;
    this.#ownsStream = false;
    this.#intervalMs = intervalMs;
    this.#maxSide = maxSide;
    this.#isScanning = true;
    this.#filter.reset();
    this.#lastDetectionAt = 0;
    console.log('[scanner] Watching the camera guidance image');
    this.#scanLoop();
    return true;
  }

  /**
   * stop
   * ----
   * Stops the scan loop and releases the camera (not a watched one).
   */
  stop() {
    this.#startGeneration++;
    this.#isScanning = false;

    // Cancel animation frame
    if (this.#animationFrameId !== null) {
      cancelAnimationFrame(this.#animationFrameId);
      this.#animationFrameId = null;
    }

    this.#releaseMediaStream();

    console.log('[scanner] Scanning stopped');
  }

  /**
   * #releaseMediaStream
   * -------------------
   * Stops every camera track and detaches the video source.
   */
  #releaseMediaStream() {
    if (!this.#ownsStream) return; // watching: the camera belongs to its opener
    if (this.#mediaStream) {
      this.#mediaStream.getTracks().forEach((track) => track.stop());
      this.#mediaStream = null;
    }
    if (this.#videoElement) {
      this.#videoElement.srcObject = null;
    }
  }

  /**
   * isScanning
   * ----------
   * @returns {boolean} True if the scanner is currently active.
   */
  get isScanning() {
    return this.#isScanning;
  }

  // -----------------------------------------------------------------------
  // Private – scan loop
  // -----------------------------------------------------------------------

  /**
   * #scanLoop  (private)
   * ---------------------
   * Runs on each animation frame. Draws the current video frame onto
   * the off-screen canvas and attempts to detect a QR code.
   */
  #scanLoop() {
    if (!this.#isScanning) return;

    this.#animationFrameId = requestAnimationFrame(() => this.#scanLoop());

    // Skip if video is not ready
    if (this.#videoElement.readyState < this.#videoElement.HAVE_ENOUGH_DATA) {
      return;
    }

    const videoWidth = this.#videoElement.videoWidth;
    const videoHeight = this.#videoElement.videoHeight;
    if (!videoWidth || !videoHeight) return;

    // Detect at the reading pace (≈ 6-7 fps on the scan screen), not on
    // every display frame
    const now = performance.now();
    if (this.#isDetecting || now - this.#lastDetectionAt < this.#intervalMs) {
      return;
    }
    this.#lastDetectionAt = now;

    // Draw the current video frame onto the hidden canvas (scaled down
    // while watching the camera guidance)
    const scale = Math.min(1, this.#maxSide / Math.max(videoWidth, videoHeight));
    const width = Math.round(videoWidth * scale);
    const height = Math.round(videoHeight * scale);
    if (this.#canvasElement.width !== width) {
      this.#canvasElement.width = width;
    }
    if (this.#canvasElement.height !== height) {
      this.#canvasElement.height = height;
    }
    this.#canvasContext.drawImage(this.#videoElement, 0, 0, width, height);

    this.#detectQrCode();
  }

  /**
   * #detectQrCode  (private)
   * -------------------------
   * Tries to find a QR code in the current canvas content.
   * Uses BarcodeDetector if available, otherwise jsQR.
   */
  async #detectQrCode() {
    if (this.#isDetecting) return;
    this.#isDetecting = true;

    let detectedValue = null;

    try {
      if (!this.#useJsQrFallback && this.#nativeDetector) {
        // --- Native BarcodeDetector path ---
        const barcodes = await this.#nativeDetector.detect(
          this.#canvasElement
        );
        if (barcodes.length > 0) {
          detectedValue = barcodes[0].rawValue;
        }
      } else if (jsQRFunction) {
        // --- jsQR fallback path ---
        const imageData = this.#canvasContext.getImageData(
          0,
          0,
          this.#canvasElement.width,
          this.#canvasElement.height
        );
        const result = jsQRFunction(
          imageData.data,
          imageData.width,
          imageData.height
        );
        if (result) {
          detectedValue = result.data;
        }
      }
    } catch (error) {
      // Detection errors are non-fatal — just skip this frame
    } finally {
      this.#isDetecting = false;
    }

    // If the overlay was closed while detection was in flight, ignore the result
    if (!this.#isScanning) return;

    // If a QR code was found, check cooldown and notify
    if (detectedValue) {
      this.#handleDetection(detectedValue);
    }
  }

  /**
   * #handleDetection  (private)
   * ----------------------------
   * Handles a newly detected QR value. The repeat filter avoids notifying
   * the observers dozens of times for the same code.
   *
   * @param {string} value – The raw QR code content.
   */
  #handleDetection(value) {
    if (!this.#filter.accept(value)) return;
    console.log('[scanner] QR detected:', value);
    this.notify(value);
  }
}

