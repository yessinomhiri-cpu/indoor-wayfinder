/**
 * ==========================================================================
 * Module       : render/building/doors.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (open from inside during an evacuation)
 * Description  : The entrances of the building in 3D (any building: the
 *                openings come from the plan data): a metal frame, two
 *                sliding glass leaves and a status light per opening. The
 *                leaves slide open or shut when the access state changes
 *                (animated by the animation loop: update()), the light is
 *                green when open, red when closed. Instanced meshes: four
 *                draw calls for every door of the building.
 * ==========================================================================
 */

import * as THREE from 'three';
import { Soup } from './mesh-soup.mjs';
import { DOOR_MAX_WIDTH } from './exterior.mjs';

const HEIGHT = 2.35;       // leaf height (m)
const LINTEL = 2.5;        // frame top (m)
const BASE = 0.12;         // above the forecourt paving
const SPEED = 1.6;         // open/close progress per second (≈ 0.6 s)
const OPEN_COLOR = new THREE.Color(0x22c55e);
const CLOSED_COLOR = new THREE.Color(0xef4444);

export class DoorsLayer {
  /**
   * @param {import('../../core/building.mjs').BuildingMap} buildingMap
   */
  constructor(buildingMap) {
    this.buildingMap = buildingMap;
    this.group = new THREE.Group();
    this.group.name = 'doors';
    /** One entry per opening: { door, x, y, angle, width, progress, target } */
    this.openings = [];
    for (const door of buildingMap.doors) {
      for (const opening of door.openings || [{ x: door.x, y: door.y, angle: 0, width: 1.2 }]) {
        this.openings.push({ door, ...opening, progress: 1, target: 1 });
      }
    }
    this.animating = false;
    if (this.openings.length) this.#build();
  }

  #build() {
    const height = (level) => level * this.buildingMap.floorHeight + BASE;
    // Static frames (posts + lintel), merged
    const frames = new Soup();
    for (const o of this.openings) {
      const dx = Math.cos(o.angle);
      const dy = Math.sin(o.angle);
      const half = Math.min(o.width, DOOR_MAX_WIDTH) / 2; // same door as the gap in the façade
      const y0 = height(o.door.level);
      const a = [o.x - dx * half, o.y - dy * half];
      const b = [o.x + dx * half, o.y + dy * half];
      const post = 0.09;
      frames.box([a[0] - dx * post, a[1] - dy * post], a, 0.16, y0, y0 + LINTEL);
      frames.box(b, [b[0] + dx * post, b[1] + dy * post], 0.16, y0, y0 + LINTEL);
      frames.box(a, b, 0.16, y0 + HEIGHT, y0 + LINTEL);
    }
    const frameMesh = new THREE.Mesh(frames.geometry(), new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.4, metalness: 0.7, side: THREE.DoubleSide }));
    frameMesh.castShadow = true;

    // Two sliding leaves per opening
    const count = this.openings.length;
    this.leaves = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, HEIGHT, 0.05).translate(0, HEIGHT / 2, 0),
      new THREE.MeshStandardMaterial({ color: 0x8fb8d8, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.55 }),
      count * 2
    );
    // Status lights above each opening
    this.lights = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.11, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      count
    );
    const matrix = new THREE.Matrix4();
    this.openings.forEach((o, i) => {
      matrix.makeTranslation(o.x, height(o.door.level) + LINTEL + 0.15, -o.y);
      this.lights.setMatrixAt(i, matrix);
    });
    this.lights.instanceMatrix.needsUpdate = true;
    this.#placeLeaves();
    this.#colorLights();
    this.group.add(frameMesh, this.leaves, this.lights);
  }

  /** Leaf matrices from each opening's progress (0 = shut, 1 = open). */
  #placeLeaves() {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const axis = new THREE.Vector3(0, 1, 0);
    const position = new THREE.Vector3();
    this.openings.forEach((o, i) => {
      const leaf = Math.min(DOOR_MAX_WIDTH, o.width) / 2; // two leaves fill the door
      const slide = leaf * 0.92 * o.progress;
      rotation.setFromAxisAngle(axis, o.angle); // local x along the opening
      scale.set(leaf, 1, 1);
      const y = o.door.level * this.buildingMap.floorHeight + BASE;
      for (const side of [-1, 1]) {
        const offset = side * (leaf / 2 + slide);
        position.set(o.x + Math.cos(o.angle) * offset, y, -(o.y + Math.sin(o.angle) * offset));
        matrix.compose(position, rotation, scale);
        this.leaves.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), matrix);
      }
    });
    this.leaves.instanceMatrix.needsUpdate = true;
  }

  #colorLights() {
    this.openings.forEach((o, i) => this.lights.setColorAt(i, o.target > 0.5 ? OPEN_COLOR : CLOSED_COLOR));
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;
  }

  /**
   * setAccess
   * ---------
   * @param {import('../../core/access.mjs').AccessControl} access – New targets (open / shut).
   * @param {Object} [options]
   * @param {boolean} [options.emergency=false] – See AccessControl.isDoorOpen().
   */
  setAccess(access, { emergency = false } = {}) {
    if (!this.openings.length) return;
    for (const o of this.openings) o.target = access.isDoorOpen(o.door.id, { emergency }) ? 1 : 0;
    this.#colorLights();
    this.animating = true;
  }

  /** @returns {boolean} True while leaves are sliding (the loop renders at full rate). */
  get isAnimating() {
    return this.animating;
  }

  /** Animation loop system: slides the leaves toward their targets. */
  update({ delta }) {
    if (!this.animating) return;
    let moving = false;
    for (const o of this.openings) {
      if (o.progress === o.target) continue;
      const step = SPEED * delta;
      o.progress = o.target > o.progress ? Math.min(o.target, o.progress + step) : Math.max(o.target, o.progress - step);
      moving = true;
    }
    if (moving) this.#placeLeaves();
    this.animating = moving;
  }
}
