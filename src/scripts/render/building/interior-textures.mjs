/**
 * ==========================================================================
 * Module       : render/building/interior-textures.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Procedural canvas textures of the interiors (no image
 *                file): floor tiles, painted walls with a skirting board,
 *                suspended ceiling tiles with light panels (+ emissive map),
 *                and the texture atlas of the door name plates.
 * ==========================================================================
 */

import * as THREE from 'three';

/** Real size of one floor / ceiling texture tile (m). */
export const FLOOR_TILE = 1.2;
export const CEILING_TILE = 2.4;
export const WALL_TILE = 2.0;

function canvas(width, height) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return { element, ctx: element.getContext('2d') };
}

function texture(element, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(element);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function noise(ctx, w, h, amount, seed = 1) {
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < (w * h) / 40; i++) {
    const v = Math.floor(rand() * 255);
    ctx.fillStyle = `rgba(${v},${v},${v},${amount})`;
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }
}

/** 2 × 2 light terrazzo tiles with thin grout (white: tinted per room by vertex colours). */
export function createFloorTexture() {
  const size = 512;
  const { element, ctx } = canvas(size, size);
  const half = size / 2;
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * half;
    const y = Math.floor(i / 2) * half;
    const shade = 236 + (i % 3) * 5;
    ctx.fillStyle = `rgb(${shade},${shade},${shade - 2})`;
    ctx.fillRect(x, y, half, half);
  }
  noise(ctx, size, size, 0.07, 7);
  ctx.strokeStyle = 'rgba(120,120,120,0.55)';
  ctx.lineWidth = 3;
  for (const p of [0, half, size]) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }
  return texture(element);
}

/** Painted plaster with a dark skirting board at the bottom (v = 0 floor, 1 top). */
export function createWallTexture() {
  const { element, ctx } = canvas(256, 512);
  ctx.fillStyle = '#eeebe4';
  ctx.fillRect(0, 0, 256, 512);
  noise(ctx, 256, 512, 0.05, 3);
  // Dado line and skirting (bottom of the canvas = floor, flipY)
  ctx.fillStyle = '#d8d2c5';
  ctx.fillRect(0, 512 - 190, 256, 4);
  ctx.fillStyle = '#5b5f66';
  ctx.fillRect(0, 512 - 20, 256, 20);
  return texture(element);
}

/**
 * Suspended ceiling: 4 × 4 tiles (2.4 m) with one LED panel; returns the
 * colour map and the emissive map (only the panel glows).
 */
export function createCeilingTextures() {
  const size = 512;
  const base = canvas(size, size);
  const glow = canvas(size, size);
  const n = 4;
  const step = size / n;
  base.ctx.fillStyle = '#f2f1ec';
  base.ctx.fillRect(0, 0, size, size);
  noise(base.ctx, size, size, 0.05, 11);
  base.ctx.strokeStyle = 'rgba(150,150,150,0.6)';
  base.ctx.lineWidth = 4;
  for (let k = 0; k <= n; k++) {
    base.ctx.beginPath(); base.ctx.moveTo(k * step, 0); base.ctx.lineTo(k * step, size); base.ctx.stroke();
    base.ctx.beginPath(); base.ctx.moveTo(0, k * step); base.ctx.lineTo(size, k * step); base.ctx.stroke();
  }
  glow.ctx.fillStyle = '#000';
  glow.ctx.fillRect(0, 0, size, size);
  // LED panels on two tiles of the pattern
  for (const [i, j] of [[1, 1], [3, 3]]) {
    base.ctx.fillStyle = '#ffffff';
    base.ctx.fillRect(i * step + 8, j * step + 8, step - 16, step - 16);
    glow.ctx.fillStyle = '#fff8e8';
    glow.ctx.fillRect(i * step + 8, j * step + 8, step - 16, step - 16);
  }
  return { map: texture(base.element), emissiveMap: texture(glow.element) };
}

/**
 * Atlas of door name plates: one cell per name.
 * @param {string[]} names
 * @returns {{texture: THREE.Texture, uv: Function, aspect: number}}
 */
export function createPlateAtlas(names) {
  const cols = 8;
  const cellW = 256;
  const cellH = 80;
  const rows = Math.max(1, Math.ceil(names.length / cols));
  const { element, ctx } = canvas(cols * cellW, rows * cellH);
  names.forEach((name, i) => {
    const x = (i % cols) * cellW;
    const y = Math.floor(i / cols) * cellH;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 4, y + 4, cellW - 8, cellH - 8);
    let size = 40;
    do {
      ctx.font = `700 ${size}px "Segoe UI", system-ui, sans-serif`;
      size -= 2;
    } while (ctx.measureText(name).width > cellW - 24 && size > 14);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x + cellW / 2, y + cellH / 2 + 2);
  });
  const t = texture(element, { repeat: false });
  const uv = (i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    // flipY: canvas row 0 is the top of the texture (v = 1)
    return [col / cols, 1 - (row + 1) / rows, (col + 1) / cols, 1 - row / rows];
  };
  return { texture: t, uv, aspect: cellW / cellH };
}
