/**
 * ==========================================================================
 * Module       : render/immersive/start-avatar.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.4.1
 * Description  : The « stand like me » figure of the phone ↔ PC link. Before
 *                the phone is calibrated, the PC's walk shows, in third
 *                person, a figure holding a phone where the user must stand,
 *                with a ring under its feet and an arrow on the floor in the
 *                direction to face. The calibration then anchors exactly on
 *                that place and direction, and the view enters the figure's
 *                eyes. Built from simple shapes by code (no model file).
 * ==========================================================================
 */

import * as THREE from 'three';

const BODY = 0x22d3ee;
const DARK = 0x0f2a44;

export class StartAvatar {
  constructor() {
    const body = new THREE.MeshStandardMaterial({ color: BODY, emissive: BODY, emissiveIntensity: 0.25, roughness: 0.55 });
    const dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.7 });
    // Drawn over the floor whatever its exact height (outdoor apron, tiles)
    const glow = new THREE.MeshBasicMaterial({ color: BODY, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    this.materials = [body, dark, glow];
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
    part(leg, dark, -0.1, 0.4, 0);
    part(leg, dark, 0.1, 0.4, 0);
    part(new THREE.CapsuleGeometry(0.18, 0.42, 4, 14), body, 0, 1.1, 0);
    part(new THREE.SphereGeometry(0.13, 20, 14), body, 0, 1.58, 0);
    part(new THREE.BoxGeometry(0.16, 0.05, 0.04), dark, 0, 1.6, -0.12);           // eyes: which way it looks
    const arm = new THREE.CapsuleGeometry(0.05, 0.42, 4, 8);
    part(arm, body, -0.2, 1.15, -0.16, -1.1);                                       // arms forward…
    part(arm, body, 0.2, 1.15, -0.16, -1.1);
    part(new THREE.BoxGeometry(0.09, 0.16, 0.012), dark, 0, 1.3, -0.38, -0.35);    // …holding the phone
    // On the floor: where to stand, and the direction to face
    const ring = part(new THREE.RingGeometry(0.42, 0.52, 40), glow, 0, 0.05, 0, -Math.PI / 2);
    ring.renderOrder = 5;
    const arrow = new THREE.Shape();
    arrow.moveTo(-0.28, 0);
    arrow.lineTo(0, 0.55);
    arrow.lineTo(0.28, 0);
    arrow.lineTo(0.1, 0);
    arrow.lineTo(0.1, -0.5);
    arrow.lineTo(-0.1, -0.5);
    arrow.lineTo(-0.1, 0);
    arrow.closePath();
    const pointer = part(new THREE.ShapeGeometry(arrow), glow, 0, 0.05, -1.9, -Math.PI / 2);
    pointer.scale.set(1.5, 1.5, 1);
    pointer.renderOrder = 5;
    this.object.visible = false;
  }

  /**
   * @param {number} x – Plan x (east).
   * @param {number} y – Plan y (north).
   * @param {number} floor – Height of the floor (scene units).
   * @param {number} yaw – Facing, as the walk camera's yaw.
   */
  place(x, y, floor, yaw) {
    this.object.position.set(x, floor, -y);
    this.object.rotation.y = yaw;
  }

  dispose() {
    this.object.traverse((child) => child.geometry?.dispose());
    for (const material of this.materials) material.dispose();
  }
}
