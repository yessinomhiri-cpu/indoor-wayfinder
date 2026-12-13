/**
 * ==========================================================================
 * Module       : tools/image-size.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Pixel size of a PNG or JPEG file read from its header
 *                (PNG IHDR chunk, JPEG SOFn segment), with no image library.
 *                Used by the tests to check that the icons and screenshots
 *                named in manifest.webmanifest exist at the declared sizes
 *                (v4.7.1 named two screenshots that were never shipped).
 * ==========================================================================
 */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** JPEG start-of-frame markers that carry the size (not DHT, JPG, DAC). */
const isStartOfFrame = (marker) => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/**
 * imageSize
 * ---------
 * @param {Uint8Array} bytes – Whole file, or at least its header.
 * @returns {{width:number, height:number, type:'image/png'|'image/jpeg'}|null}
 *          null when the format is not recognised or the header is cut.
 */
export function imageSize(bytes) {
  if (!bytes || bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
    // The first chunk is IHDR: width and height, big-endian 32 bits
    return { width: view.getUint32(16), height: view.getUint32(20), type: 'image/png' };
  }

  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset++; continue; }
      const marker = bytes[offset + 1];
      // Padding bytes and markers without a length
      if (marker === 0xff) { offset++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
      const length = view.getUint16(offset + 2);
      if (isStartOfFrame(marker)) {
        return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5), type: 'image/jpeg' };
      }
      offset += 2 + length;
    }
  }
  return null;
}

/**
 * Parses a manifest `sizes` value ("192x192", or several separated by spaces).
 * @param {string} sizes
 * @returns {{width:number, height:number}[]}
 */
export function parseSizes(sizes) {
  return String(sizes || '')
    .trim()
    .split(/\s+/)
    .map((entry) => /^(\d+)x(\d+)$/i.exec(entry))
    .filter(Boolean)
    .map(([, width, height]) => ({ width: Number(width), height: Number(height) }));
}
