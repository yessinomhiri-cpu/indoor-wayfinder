/**
 * ==========================================================================
 * Module       : render/labels.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Text labels drawn on a canvas texture (room names, places,
 *                connectors), shared by the map view and the first-person
 *                walk.
 * ==========================================================================
 */

import * as THREE from 'three';

/**
 * Camera-facing text label drawn on a canvas texture: opaque pill, white
 * bold text with a dark outline, drawn at high resolution so it stays sharp
 * on phones and readable over the daylight model (no fog, no tone mapping).
 */
export function createLabelSprite(text, { scale = 1.5, accent = false, muted = false, color = '#ffffff', depthTest = false } = {}) {
  const fontSize = 84;
  const pad = Math.round(fontSize * 0.55);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const font = `700 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width) + pad * 2;
  canvas.height = Math.round(fontSize * 1.45);
  context.font = font;
  context.fillStyle = accent ? 'rgb(0, 132, 180)' : muted ? 'rgba(30, 41, 59, 0.96)' : 'rgba(8, 15, 35, 0.97)';
  context.strokeStyle = accent ? 'rgb(186, 230, 253)' : muted ? 'rgba(203, 213, 225, 0.85)' : 'rgba(125, 211, 252, 0.9)';
  context.lineWidth = 6;
  const r = (canvas.height - 6) / 2;
  context.beginPath();
  context.moveTo(3 + r, 3);
  context.lineTo(canvas.width - 3 - r, 3);
  context.arc(canvas.width - 3 - r, 3 + r, r, -Math.PI / 2, Math.PI / 2);
  context.lineTo(3 + r, canvas.height - 3);
  context.arc(3 + r, 3 + r, r, Math.PI / 2, Math.PI * 1.5);
  context.closePath();
  context.fill();
  context.stroke();
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  context.lineWidth = 8;
  context.strokeStyle = 'rgba(2, 6, 23, 0.9)';
  context.strokeText(text, canvas.width / 2, canvas.height / 2 + 3);
  context.fillStyle = accent ? '#ffffff' : color;
  context.fillText(text, canvas.width / 2, canvas.height / 2 + 3);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest,
    fog: false,
    toneMapped: false
  }));
  sprite.renderOrder = 10;
  sprite.userData.keepOpacity = true;
  sprite.scale.set(scale * (canvas.width / canvas.height), scale, 1);
  sprite.userData.baseScale = sprite.scale.clone(); // MapView shrinks labels near the camera
  return sprite;
}
