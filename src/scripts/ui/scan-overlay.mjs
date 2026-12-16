/**
 * ==========================================================================
 * Module       : ui/scan-overlay.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (a cancel says why: ✕ / Échap or « Choisir mon départ »; split from app/app.mjs; one plaque timer per opening; Échap cancels like ✕)
 * Description  : The « Scanner » screen: camera preview for the QR codes
 *                (sensors/qr-scanner.mjs), door plaques read every 1.2 s
 *                (sensors/plaque-reader.mjs: the same room read twice
 *                within 6 s places the user), a photo of a QR code or of a
 *                plaque, and the camera errors explained on the screen with
 *                « Réessayer » / « Choisir mon départ ».
 *                What was read goes back to the app (onPlaque; the QR codes
 *                reach it through the scanner's observers).
 *                Fixed from v4.7.1: closing and reopening the screen while
 *                the plaque reader was loading started two timers, one of
 *                which never stopped; each opening is now a session.
 * ==========================================================================
 */

import { describeCameraError } from '../sensors/qr-scanner.mjs';

/** Interval between two plaque readings (ms). */
export const PLAQUE_EVERY_MS = 1200;
/** Same room read twice within this time → the user is there (ms). */
export const PLAQUE_CONFIRM_MS = 6000;
/** A camera that opened but sends no image is reported after (ms). */
export const NO_FRAMES_AFTER_MS = 4000;

/** Line under the preview, about the plaques. */
export const PLAQUE_TEXT = Object.freeze({
  LOADING: 'Ou visez la plaque d’une porte (ex. A2-05)…',
  READY: 'Ou visez la plaque d’une porte (ex. A2-05), à 1 m environ',
  UNAVAILABLE: 'Lecture des plaques indisponible (connexion ?) : scannez un QR code',
  seen: (read) => `Plaque lue : ${read}… gardez-la dans le cadre`
});

/**
 * PlaqueConfirmation
 * ------------------
 * One reading can be wrong (a reflection, a 5 read as an S): a room is
 * accepted when it is read twice within the confirmation window.
 */
export class PlaqueConfirmation {
  /** @param {{windowMs?:number}} [options] */
  constructor({ windowMs = PLAQUE_CONFIRM_MS } = {}) {
    this.windowMs = windowMs;
    this.reset();
  }

  reset() {
    this.candidate = null;
  }

  /**
   * offer
   * -----
   * @param {{placeId:string}} match – Room read on a plaque.
   * @param {number} now – ms.
   * @returns {boolean} True when the reading confirms the previous one.
   */
  offer(match, now) {
    const candidate = this.candidate;
    if (candidate && candidate.placeId === match.placeId && now - candidate.at < this.windowMs) {
      this.candidate = null;
      return true;
    }
    this.candidate = { placeId: match.placeId, at: now };
    return false;
  }
}

export class ScanOverlay {
  /**
   * @param {Object} options
   * @param {Object} options.elements – overlay, video, canvas, closeButton,
   *        retryButton, pickStartButton, fileInput, error, errorTitle,
   *        errorText, plaque, trigger.
   * @param {HTMLElement[]} [options.inertWhileOpen]
   * @param {import('../sensors/qr-scanner.mjs').QrScanner} options.scanner
   * @param {import('../sensors/plaque-reader.mjs').PlaqueReader} options.plaqueReader
   * @param {Function} options.matchPlaque – (lines) → {placeId, read}|null.
   * @param {Function} options.onPlaque – (match) a plaque was confirmed.
   * @param {Function} options.onImageCode – (value) QR code found on a photo.
   * @param {Function} [options.onCancel] – (reason) the user closed the screen:
   *        'close' (✕, Échap) or 'pick-start' (« Choisir mon départ »).
   * @param {Function} [options.onPickStart] – « Choisir mon départ ».
   * @param {Function} [options.toast] – (text, ms).
   * @param {Function} [options.now] – Clock (ms).
   */
  constructor({
    elements, inertWhileOpen = [], scanner, plaqueReader, matchPlaque,
    onPlaque, onImageCode, onCancel = () => {}, onPickStart = () => {}, toast = () => {},
    now = () => performance.now()
  }) {
    this.elements = elements;
    this.inertWhileOpen = inertWhileOpen.filter(Boolean);
    this.scanner = scanner;
    this.plaqueReader = plaqueReader;
    this.matchPlaque = matchPlaque;
    this.onPlaque = onPlaque;
    this.onImageCode = onImageCode;
    this.onCancel = onCancel;
    this.onPickStart = onPickStart;
    this.toast = toast;
    this.now = now;
    this.confirmation = new PlaqueConfirmation();
    this.#bind();
  }

  /** Increases on every camera start / close: late answers are ignored. */
  #attempt = 0;
  /** Increases on every opening / closing: a late plaque reader is ignored. */
  #session = 0;
  #plaqueTimer = null;

  /** @returns {boolean} True while the scan screen is open. */
  get isOpen() {
    return Boolean(this.elements.overlay) && this.elements.overlay.classList.contains('is-open');
  }

  /** @returns {boolean} True while the door plaques are being read. */
  get isReadingPlaques() {
    return this.#plaqueTimer !== null;
  }

  /** Opens the screen, the camera, then the plaque reader. */
  async open() {
    const { overlay, closeButton, trigger } = this.elements;
    if (!overlay) return;
    for (const element of this.inertWhileOpen) element.inert = true;
    overlay.inert = false;
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    if (closeButton) closeButton.focus();
    const session = ++this.#session;
    await this.startCamera();
    if (session === this.#session && this.isOpen) this.#startPlaqueReading(session);
  }

  /**
   * close
   * -----
   * @param {Object} [options]
   * @param {boolean} [options.cancelled=false] – Closed by the user (✕, Échap).
   * @param {string} [options.reason='close'] – Why, for onCancel: 'close' or 'pick-start'.
   */
  close({ cancelled = false, reason = 'close' } = {}) {
    const { overlay, trigger } = this.elements;
    if (!overlay) return;
    this.#attempt++;
    this.#session++;
    this.hideError();
    this.#stopPlaqueReading();
    this.scanner.stop();
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.inert = true;
    for (const element of this.inertWhileOpen) element.inert = false;
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.focus();
    }
    if (cancelled) this.onCancel(reason);
  }

  /**
   * startCamera
   * -----------
   * A failure is explained ON the scan screen (the toast layer is under
   * it): reason, fix, Réessayer / Choisir mon départ. A camera that opens
   * but sends no image is reported after 4 s.
   */
  async startCamera() {
    const { video, canvas } = this.elements;
    this.hideError();
    const attempt = ++this.#attempt;
    try {
      await this.scanner.start(video, canvas);
    } catch (error) {
      console.warn('[scan] Caméra indisponible :', error);
      if (attempt === this.#attempt && this.isOpen) this.showError(error && error.name);
      return;
    }
    setTimeout(() => {
      const noImage = video.readyState < 2 || !video.videoWidth;
      if (attempt === this.#attempt && this.isOpen && noImage) this.showError('NoFrames');
    }, NO_FRAMES_AFTER_MS);
  }

  /** @param {string} name – Error name (see describeCameraError). */
  showError(name) {
    const { error, errorTitle, errorText, overlay } = this.elements;
    const { title, text } = describeCameraError(name);
    errorTitle.textContent = title;
    errorText.textContent = text;
    error.hidden = false;
    overlay.classList.add('has-camera-error');
  }

  hideError() {
    const { error, overlay } = this.elements;
    if (error) error.hidden = true;
    if (overlay) overlay.classList.remove('has-camera-error');
  }

  /**
   * readImage
   * ---------
   * A photo: its QR code, else a door plaque on it.
   *
   * @param {File} file
   */
  async readImage(file) {
    this.toast('Lecture de l’image…', 2500);
    try {
      const value = await this.scanner.scanImage(file);
      if (value) { this.onImageCode(value); return; }
      // No QR code: a door plaque?
      this.#stopPlaqueReading();
      const match = await this.plaqueReader.findInImage(file, this.matchPlaque);
      if (match) this.onPlaque(match);
      else this.toast('Aucun QR code ni plaque de porte lisible dans cette image', 4500);
    } catch (error) {
      console.error('[scan] QR image decode failed:', error);
      this.toast('Impossible de lire cette image', 4000);
    }
  }

  // ---------------------------------------------------------------- private

  #status(text) {
    if (this.elements.plaque) this.elements.plaque.textContent = text;
  }

  #startPlaqueReading(session) {
    this.#stopPlaqueReading();
    this.#status(PLAQUE_TEXT.LOADING);
    this.plaqueReader.ready((text) => this.#status(text)).then(() => {
      if (session !== this.#session || !this.isOpen) return;
      this.#status(PLAQUE_TEXT.READY);
      this.#plaqueTimer = setInterval(() => this.#readPlaqueFrame(), PLAQUE_EVERY_MS);
    }).catch((error) => {
      console.warn('[plaque] reader unavailable:', error);
      if (session === this.#session) this.#status(PLAQUE_TEXT.UNAVAILABLE);
    });
  }

  #stopPlaqueReading() {
    clearInterval(this.#plaqueTimer);
    this.#plaqueTimer = null;
    this.confirmation.reset();
  }

  async #readPlaqueFrame() {
    let lines = null;
    try {
      lines = await this.plaqueReader.readVideo(this.elements.video);
    } catch (error) {
      console.warn('[plaque] read failed:', error);
    }
    if (!lines || !this.#plaqueTimer) return;
    const match = this.matchPlaque(lines);
    if (!match) return;
    if (this.confirmation.offer(match, this.now())) this.onPlaque(match);
    else this.#status(PLAQUE_TEXT.seen(match.read));
  }

  #bind() {
    const { closeButton, retryButton, pickStartButton, fileInput } = this.elements;
    if (closeButton) closeButton.addEventListener('click', () => this.close({ cancelled: true }));
    if (retryButton) {
      retryButton.addEventListener('click', () => {
        this.scanner.stop();
        this.startCamera();
      });
    }
    if (pickStartButton) {
      pickStartButton.addEventListener('click', () => {
        this.close({ cancelled: true, reason: 'pick-start' });
        this.onPickStart();
      });
    }
    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const [file] = fileInput.files || [];
        if (!file) return;
        try {
          await this.readImage(file);
        } finally {
          fileInput.value = '';
        }
      });
    }
  }
}
