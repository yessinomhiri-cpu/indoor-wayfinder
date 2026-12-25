/**
 * ==========================================================================
 * Module       : render/immersive/route-ribbon.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (the light columns in a group of their own)
 * Description  : The route drawn on the floor for the first-person walk and
 *                AR: a glowing ribbon whose arrows flow toward the
 *                destination (texture offset animated by the animation
 *                loop), light columns at the stairs / lifts, and a beacon
 *                with a pulsing ring at the destination.
 * ==========================================================================
 */

import * as THREE from 'three';
import { Soup, UP } from '../building/mesh-soup.mjs';

const WIDTH = 0.85;            // ribbon width (m)
const ARROW_SPACING = 1.2;     // one arrow every … m
const FLOW_SPEED = 1.4;        // arrows per second

/** Canvas texture: one arrow (chevron) pointing along +u. */
function createArrowTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const css = `#${new THREE.Color(color).getHexString()}`;
  // soft band
  const band = ctx.createLinearGradient(0, 0, 0, 128);
  band.addColorStop(0, 'rgba(255,255,255,0)');
  band.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  band.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, 128, 128);
  // chevron
  ctx.strokeStyle = css;
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = css;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(40, 22);
  ctx.lineTo(86, 64);
  ctx.lineTo(40, 106);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Unit normal (right of the walking direction) of a → b, or null. */
function normalOf(a, b) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length > 1e-6 ? [(b.y - a.y) / length, -(b.x - a.x) / length] : null;
}

export class RouteRibbon {
  /**
   * @param {import('../../guidance/route-path.mjs').RoutePath} path
   * @param {Object} [options]
   * @param {number} [options.color]
   * @param {number|null} [options.level] – Only this floor (AR: the floor
   *        the user is on), else every floor.
   */
  constructor(path, { color = 0x22d3ee, level = null } = {}) {
    this.object = new THREE.Group();
    this.object.name = 'route-ribbon';
    this.texture = createArrowTexture(color);
    this.time = 0;
    this.level = level;
    this.#build(path, color);
  }

  #build(path, color) {
    const soup = new Soup();
    const points = path.points;
    // One continuous strip per walking run (between stairs / lifts), with
    // mitred joints so the ribbon does not overlap itself at the turns.
    let run = [];
    const flush = () => {
      if (run.length >= 2) this.#strip(soup, path, run);
      run = [];
    };
    for (let i = 0; i < points.length; i++) {
      if (this.level !== null && points[i].level !== this.level) { flush(); continue; }
      run.push(i);
      if (points[i].connector) flush();
    }
    flush();
    if (!soup.empty) {
      const ribbon = new THREE.Mesh(soup.geometry(), new THREE.MeshBasicMaterial({
        map: this.texture,
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide
      }));
      ribbon.renderOrder = 2;
      this.object.add(ribbon);
    }

    // Light columns where the route changes floor
    this.columns = new THREE.Group();
    this.object.add(this.columns);
    const columnMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, toneMapped: false });
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (!a.connector) continue;
      if (this.level !== null && a.level !== this.level && b.level !== this.level) continue;
      const bottom = Math.min(a.h, b.h);
      const height = Math.abs(b.h - a.h) + 2.4;
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, height, 24, 1, true), columnMaterial);
      column.position.set((a.x + b.x) / 2, bottom + height / 2, -(a.y + b.y) / 2);
      this.columns.add(column);
    }

    // Destination beacon
    const end = points[points.length - 1];
    if (end && (this.level === null || end.level === this.level)) {
      this.beacon = new THREE.Group();
      this.beacon.position.set(end.x, end.h, -end.y);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.35, 3, 20, 1, true).translate(0, 1.5, 0),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false })
      );
      this.beaconRing = new THREE.Mesh(
        new THREE.RingGeometry(0.4, 0.55, 40).rotateX(-Math.PI / 2).translate(0, 0.04, 0),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })
      );
      this.beacon.add(beam, this.beaconRing);
      this.object.add(this.beacon);
    }
  }

  /** Strip along points[indices] (same floor), u = distance / arrow spacing. */
  #strip(soup, path, indices) {
    const pts = indices.map((i) => path.points[i]).filter((p, k, all) => k === 0 || Math.hypot(p.x - all[k - 1].x, p.y - all[k - 1].y) > 0.01);
    if (pts.length < 2) return;
    const half = WIDTH / 2;
    const normals = pts.map((p, k) => {
      const prev = pts[Math.max(0, k - 1)];
      const next = pts[Math.min(pts.length - 1, k + 1)];
      const n1 = normalOf(prev, p) || normalOf(p, next);
      const n2 = normalOf(p, next) || n1;
      let mx = n1[0] + n2[0];
      let my = n1[1] + n2[1];
      const length = Math.hypot(mx, my) || 1;
      mx /= length;
      my /= length;
      const scale = 1 / Math.max(0.5, mx * n2[0] + my * n2[1]); // mitre, capped
      return [mx * scale * half, my * scale * half];
    });
    let distance = path.cumulative[indices[0]];
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const step = Math.hypot(b.x - a.x, b.y - a.y);
      const u0 = distance / ARROW_SPACING;
      const u1 = (distance + step) / ARROW_SPACING;
      distance += step;
      const [ax, ay] = normals[k];
      const [bx, by] = normals[k + 1];
      const h = a.h + 0.03;
      soup.quad(
        [a.x - ax, h, -(a.y - ay)], [b.x - bx, h, -(b.y - by)],
        [b.x + bx, h, -(b.y + by)], [a.x + ax, h, -(a.y + ay)],
        [UP, UP], [u0, 1, u1, 0]
      );
    }
  }

  /** Animation loop system: arrows flow toward the destination, the beacon pulses. */
  update({ delta }) {
    this.time += delta;
    this.texture.offset.x -= delta * FLOW_SPEED;
    if (this.beaconRing) {
      const pulse = (this.time * 0.9) % 1;
      this.beaconRing.scale.setScalar(1 + pulse * 1.5);
      this.beaconRing.material.opacity = 0.8 * (1 - pulse);
    }
  }

  dispose() {
    this.texture.dispose();
    this.object.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    });
  }
}
