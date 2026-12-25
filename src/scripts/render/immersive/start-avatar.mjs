/**
 * ==========================================================================
 * Module       : render/immersive/start-avatar.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (it walks: its legs move with the metres walked)
 * Description  : The figure of the phone ↔ PC link, holding a phone. Before
 *                the phone is calibrated it says « stand like me »: it stands
 *                where the user must stand, with a ring under its feet and an
 *                arrow on the floor in the direction to face. The calibration
 *                then anchors exactly on that place and direction, and the
 *                figure walks with the user, seen from outside
 *                (guidance/figure-view.mjs) unless the walk is watched
 *                through its eyes. What a wall or a door hides of it shows
 *                as a flat outline. Built from simple shapes by code (no
 *                model file).
 * ==========================================================================
 */

import * as THREE from 'three';

const BODY = 0x22d3ee;
const DARK = 0x0f2a44;
const OUTLINE = 0x0e8fa8;       // the parts behind a wall
const HIP = 0.78;               // height of the hips
const STEP_LENGTH = 0.7;        // metres walked per step
const SWING = 0.45;             // radians, legs of a brisk walk: forward…
const SWING_BACK = 0.22;        // …and back, never as far as the camera's cut (guidance/figure-view.mjs)
const BRISK = 0.9;              // m/s
const BOUNCE = 0.025;           // metres, up and down with each step

export class StartAvatar {
  constructor() {
    const body = new THREE.MeshStandardMaterial({ color: BODY, emissive: BODY, emissiveIntensity: 0.25, roughness: 0.55 });
    const dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.7 });
    // Drawn over the floor whatever its exact height (outdoor apron, tiles)
    const glow = new THREE.MeshBasicMaterial({ color: BODY, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    // Drawn after the walls and before the figure: only where something stands in front of it
    const hidden = new THREE.MeshBasicMaterial({ color: OUTLINE, depthFunc: THREE.GreaterDepth, depthWrite: false, toneMapped: false });
    this.materials = [body, dark, glow, hidden];
    this.object = new THREE.Group();
    this.object.name = 'start-avatar';
    const part = (geometry, material, x, y, z, rx = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.x = rx;
      this.object.add(mesh);
      return mesh;
    };
    // Facing −Z (the walk camera's forward at yaw 0)
    const leg = new THREE.CapsuleGeometry(0.075, 0.62, 4, 10);
    /** The legs turn about the hips (walk()). */
    this.legs = [-0.1, 0.1].map((x) => {
      const hip = new THREE.Group();
      hip.position.set(x, HIP, 0);
      const mesh = new THREE.Mesh(leg, dark);
      mesh.position.y = 0.4 - HIP;
      hip.add(mesh);
      this.object.add(hip);
      return hip;
    });
    this.swing = 0;
    this.bounce = 0;
    part(new THREE.CapsuleGeometry(0.18, 0.42, 4, 14), body, 0, 1.1, 0);
    part(new THREE.SphereGeometry(0.13, 20, 14), body, 0, 1.58, 0);
    part(new THREE.BoxGeometry(0.16, 0.05, 0.04), dark, 0, 1.6, -0.12);           // eyes: which way it looks
    const arm = new THREE.CapsuleGeometry(0.05, 0.42, 4, 8);
    part(arm, body, -0.2, 1.15, -0.16, -1.1);                                       // arms forward…
    part(arm, body, 0.2, 1.15, -0.16, -1.1);
    part(new THREE.BoxGeometry(0.09, 0.16, 0.012), dark, 0, 1.3, -0.38, -0.35);    // …holding the phone
    // On the floor: where to stand, and the direction to face
    this.ring = part(new THREE.RingGeometry(0.42, 0.52, 40), glow, 0, 0.05, 0, -Math.PI / 2);
    this.ring.renderOrder = 5;
    const arrow = new THREE.Shape();
    arrow.moveTo(-0.28, 0);
    arrow.lineTo(0, 0.55);
    arrow.lineTo(0.28, 0);
    arrow.lineTo(0.1, 0);
    arrow.lineTo(0.1, -0.5);
    arrow.lineTo(-0.1, -0.5);
    arrow.lineTo(-0.1, 0);
    arrow.closePath();
    this.pointer = part(new THREE.ShapeGeometry(arrow), glow, 0, 0.05, -1.9, -Math.PI / 2);
    this.pointer.scale.set(1.5, 1.5, 1);
    this.pointer.renderOrder = 5;
    const solid = [];
    this.object.traverse((child) => { if (child.isMesh && child.material !== glow) solid.push(child); });
    for (const mesh of solid) {
      mesh.renderOrder = 4;
      const outline = new THREE.Mesh(mesh.geometry, hidden);
      outline.renderOrder = 3;
      mesh.add(outline);
    }
    this.object.visible = false;
  }

  /** The marks on the floor, « stand here, facing there »: only before the walk. */
  marks(on) {
    this.ring.visible = on;
    this.pointer.visible = on;
  }

  /**
   * One frame of its walk: the legs swing with the metres walked (one step
   * every STEP_LENGTH), and come to rest when it stops.
   *
   * @param {number} metres – Walked since the start.
   * @param {number} speed – m/s now.
   * @param {number} delta – Seconds since the last frame.
   */
  walk(metres, speed, delta) {
    this.swing += (Math.min(1, speed / BRISK) - this.swing) * Math.min(1, delta * 8);
    const phase = Math.sin((metres / STEP_LENGTH) * Math.PI);
    this.legs.forEach((leg, i) => {
      const side = i ? -phase : phase;
      leg.rotation.x = side * (side > 0 ? SWING : SWING_BACK) * this.swing;
    });
    this.bounce = -Math.abs(phase) * BOUNCE * this.swing;
  }

  /**
   * @param {number} x – Plan x (east).
   * @param {number} y – Plan y (north).
   * @param {number} floor – Height of the floor (scene units).
   * @param {number} yaw – Facing, as the walk camera's yaw.
   */
  place(x, y, floor, yaw) {
    this.object.position.set(x, floor + this.bounce, -y);
    this.object.rotation.y = yaw;
  }

  dispose() {
    this.object.traverse((child) => child.geometry?.dispose());
    for (const material of this.materials) material.dispose();
  }
}
