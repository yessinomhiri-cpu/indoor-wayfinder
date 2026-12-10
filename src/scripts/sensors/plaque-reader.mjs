/**
 * ==========================================================================
 * Module       : sensors/plaque-reader.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.7.0
 * Description  : Reads the text of a door plaque from the Scanner's camera
 *                (or an imported photo), so the user is placed without a QR
 *                code (core/auto-locate.mjs turns the text into a place).
 *                Engine: Chrome's built-in TextDetector (Shape Detection
 *                API) when the phone has it, otherwise Tesseract.js (text
 *                recognition in WebAssembly, run on the phone: no image
 *                leaves it), loaded only then from jsDelivr (~7 MB once).
 *                Tesseract reads nothing on a plaque tilted by more than
 *                ~3° or with letters too big (measured): each attempt is
 *                made on a variant — straightened by ±5° / ±10°, resized —
 *                the camera cycling through them, a photo trying them all.
 * ==========================================================================
 */

const TESSERACT = {
  workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
  corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
  langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int'
};
// Plaque characters only: fewer misreads
const WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-. ';
// Rotation (deg), width of the image read (px), page mode (7: one line, 6: one block)
const VARIANTS = [
  { rotate: 0, width: 480, psm: '7' },
  { rotate: 5, width: 480, psm: '7' },
  { rotate: -5, width: 480, psm: '7' },
  { rotate: 0, width: 640, psm: '6' },
  { rotate: 10, width: 480, psm: '7' },
  { rotate: -10, width: 480, psm: '7' },
  { rotate: 0, width: 320, psm: '7' },
  { rotate: 3, width: 640, psm: '7' },
  { rotate: -3, width: 640, psm: '7' }
];
const NATIVE = [{ rotate: 0, width: 960 }];

export class PlaqueReader {
  constructor() {
    this.engine = null;      // 'TextDetector' | 'Tesseract.js'
    this.loading = null;
    this.busy = false;
    this.cursor = 0;         // next variant for the camera
    this.psm = null;
    this.canvas = document.createElement('canvas');
  }

  get variants() {
    return this.detector ? NATIVE : VARIANTS;
  }

  /** Prepares the engine once (TextDetector, else Tesseract.js). */
  ready(onProgress = () => {}) {
    if (!this.loading) {
      this.loading = this.#init(onProgress).catch((error) => {
        this.loading = null;   // a later try may succeed (network back)
        throw error;
      });
    }
    return this.loading;
  }

  async #init(onProgress) {
    if ('TextDetector' in window) {
      try {
        const detector = new window.TextDetector();
        this.canvas.width = this.canvas.height = 8;
        await detector.detect(this.canvas);
        this.detector = detector;
        this.engine = 'TextDetector';
        return this.engine;
      } catch { /* present but not working: Tesseract.js */ }
    }
    onProgress('Chargement du lecteur de plaques…');
    const module = await import('tesseract.js');
    const { createWorker } = module.default && module.default.createWorker ? module.default : module;
    this.worker = await createWorker('eng', 1, {
      ...TESSERACT,
      logger: (m) => { if (m.status && m.progress != null && m.status.includes('load')) onProgress(`Lecteur de plaques : ${Math.round(m.progress * 100)} %`); }
    });
    await this.worker.setParameters({ tessedit_char_whitelist: WHITELIST });
    this.engine = 'Tesseract.js';
    return this.engine;
  }

  /**
   * One attempt on the centre of the camera image (where the user aims),
   * with the next variant.
   * @param {HTMLVideoElement} video
   * @returns {Promise<string[]|null>} Lines read, or null when busy / no image.
   */
  async readVideo(video) {
    if (this.busy || !this.engine || !video.videoWidth) return null;
    const w = video.videoWidth;
    const h = video.videoHeight;
    // The viewfinder: 80 % of the width, the middle 50 % of the height
    const sw = w * 0.8;
    const sh = h * 0.5;
    const variant = this.variants[this.cursor++ % this.variants.length];
    return this.#read(video, [(w - sw) / 2, (h - sh) / 2, sw, sh], variant);
  }

  /**
   * A photo (imported image): every variant until `match` accepts the text.
   * @param {Blob} file
   * @param {Function} match – (lines) → result or null.
   * @returns {Promise<*>} The first match, or null.
   */
  async findInImage(file, match) {
    await this.ready();
    const bitmap = await createImageBitmap(file);
    try {
      for (const variant of this.variants) {
        const lines = await this.#read(bitmap, [0, 0, bitmap.width, bitmap.height], variant);
        const found = lines && match(lines);
        if (found) return found;
      }
      return null;
    } finally {
      if (bitmap.close) bitmap.close();
    }
  }

  async #read(source, [sx, sy, sw, sh], { rotate, width, psm }) {
    if (this.busy) return null;
    this.busy = true;
    try {
      const scale = Math.min(1, width / sw);
      const canvas = this.canvas;
      canvas.width = Math.max(1, Math.round(sw * scale));
      canvas.height = Math.max(1, Math.round(sh * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = '#808080';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((rotate * Math.PI) / 180);
      context.drawImage(source, sx, sy, sw, sh, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
      if (this.detector) return (await this.detector.detect(canvas)).map((block) => block.rawValue);
      if (psm !== this.psm) {
        await this.worker.setParameters({ tessedit_pageseg_mode: psm });
        this.psm = psm;
      }
      const { data } = await this.worker.recognize(canvas);
      return String(data.text || '').split('\n').filter((line) => line.trim());
    } finally {
      this.busy = false;
    }
  }
}
