/**
 * ==========================================================================
 * Module       : xr/image-target.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.3.4
 * Description  : Image repère for WebXR image tracking, drawn by code: a
 *                square card full of contrasted, non-repeating shapes (many
 *                corners and edges, which is what image trackers need), a
 *                thick frame and the words SUP'COM / INDOOR WAYFINDER. The
 *                pattern comes from a fixed seed, so the PC that shows it and
 *                the phone that tracks it draw exactly the same image.
 * ==========================================================================
 */

const SEED = 20261210;

/** Small deterministic random generator (mulberry32). */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COLOURS = ['#0b1f4d', '#e63946', '#f4a261', '#2a9d8f', '#264653', '#e9c46a', '#1d3557', '#8338ec', '#000000', '#06d6a0'];

/**
 * drawImageTarget
 * ---------------
 * @param {HTMLCanvasElement|OffscreenCanvas} canvas – Drawn at its size (square).
 */
export function drawImageTarget(canvas) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = random(SEED);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  const k = size / 1024;

  // Shapes: circles, triangles, rotated rectangles and zigzags of varied sizes
  for (let i = 0; i < 170; i++) {
    const x = (60 + rnd() * 904) * k;
    const y = (60 + rnd() * 904) * k;
    const r = (14 + rnd() * 58) * k;
    ctx.fillStyle = COLOURS[Math.floor(rnd() * COLOURS.length)];
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3 * k;
    const kind = Math.floor(rnd() * 4);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rnd() * Math.PI * 2);
    ctx.beginPath();
    if (kind === 0) {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    } else if (kind === 1) {
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.9, r * 0.7);
      ctx.lineTo(-r * 0.9, r * 0.7);
      ctx.closePath();
    } else if (kind === 2) {
      ctx.rect(-r, -r * 0.45, r * 2, r * 0.9);
    } else {
      ctx.moveTo(-r, 0);
      for (let s = 1; s <= 6; s++) ctx.lineTo(-r + (s * r) / 3, s % 2 ? -r * 0.5 : r * 0.5);
      ctx.lineWidth = 9 * k;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.stroke();
      ctx.restore();
      continue;
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Title band
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(170 * k, 430 * k, 684 * k, 170 * k);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 8 * k;
  ctx.strokeRect(170 * k, 430 * k, 684 * k, 170 * k);
  ctx.fillStyle = '#0b1f4d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${96 * k}px system-ui, sans-serif`;
  ctx.fillText('SUP’COM', 512 * k, 490 * k);
  ctx.fillStyle = '#e63946';
  ctx.font = `800 ${44 * k}px system-ui, sans-serif`;
  ctx.fillText('INDOOR WAYFINDER', 512 * k, 560 * k);

  // Thick frame
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 28 * k;
  ctx.strokeRect(14 * k, 14 * k, size - 28 * k, size - 28 * k);
}
