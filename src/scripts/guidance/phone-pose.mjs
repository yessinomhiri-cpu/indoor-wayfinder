/**
 * ==========================================================================
 * Module       : guidance/phone-pose.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.4.0
 * Description  : From the phone's WebXR pose (metres in its AR space) to a
 *                position on the building's plan, for the PC's 3D view.
 *                Calibration: the user stands at the start place (known on
 *                the plan) and taps « Je suis au départ »; the phone's
 *                compass heading then (or, without a compass, the route's
 *                first direction the user was asked to face) gives the turn
 *                between the AR space and the plan. After that every step and
 *                turn of the phone moves the walker on the plan; the floor
 *                follows the height change (± one floor every 3.6 m).
 *                « Recaler » re-aligns the heading on the route without
 *                moving the walker. Plan: x east, y north; AR space: x right,
 *                y up, −z ahead at the start. Pure maths, tested in Node.
 * ==========================================================================
 */

const DEG = Math.PI / 180;

/** Heading (degrees, clockwise) of an orientation quaternion in its AR space. */
export function headingOfQuaternion([x, y, z, w]) {
  const fx = -2 * (x * z + w * y);
  const fz = -(1 - 2 * (x * x + y * y));
  return ((Math.atan2(fx, -fz) / DEG) + 360) % 360;
}

/** Pitch (radians, positive = looking up) of an orientation quaternion. */
export function pitchOfQuaternion([x, y, z, w]) {
  return Math.asin(Math.max(-1, Math.min(1, 2 * (w * x - y * z))));
}

/** Rotates the AR ground vector (x, −z) clockwise by `degrees` onto the plan. */
function toPlan(dx, dz, degrees) {
  const a = degrees * DEG;
  const X = dx;
  const Y = -dz;
  return [X * Math.cos(a) + Y * Math.sin(a), -X * Math.sin(a) + Y * Math.cos(a)];
}

export class PhoneCalibration {
  /**
   * @param {Object} start – { x, y, level } on the plan.
   * @param {number} floorHeight – metres between floors.
   */
  constructor(start, floorHeight) {
    this.start = { ...start };
    this.floorHeight = floorHeight;
    this.ready = false;
  }

  /**
   * calibrate
   * ---------
   * @param {{p: number[], q: number[]}} pose – Phone pose at the start place.
   * @param {number|null} compassHeading – True-north heading of the phone (deg), or null.
   * @param {number} fallbackBearing – Bearing the user was asked to face (deg).
   */
  calibrate(pose, compassHeading, fallbackBearing = 0) {
    this.origin = [...pose.p];
    const heading = typeof compassHeading === 'number' && Number.isFinite(compassHeading) ? compassHeading : fallbackBearing;
    this.offset = heading - headingOfQuaternion(pose.q);
    this.source = heading === compassHeading ? 'boussole' : 'direction du trajet';
    this.ready = true;
  }

  /**
   * Re-aligns the heading on `bearing` (the direction the user faces now),
   * keeping the walker where it is on the plan.
   */
  align(pose, bearing) {
    if (!this.ready) return;
    const here = this.toBuilding(pose);
    this.start = { x: here.x, y: here.y, level: here.level };
    this.origin = [...pose.p];
    this.offset = bearing - headingOfQuaternion(pose.q);
    this.source = 'recalé sur le trajet';
  }

  /**
   * @param {{p: number[], q: number[]}} pose
   * @returns {{x: number, y: number, level: number, bearing: number, yaw: number, pitch: number}}
   */
  toBuilding(pose) {
    const [dx, dy, dz] = [pose.p[0] - this.origin[0], pose.p[1] - this.origin[1], pose.p[2] - this.origin[2]];
    const [px, py] = toPlan(dx, dz, this.offset);
    const bearing = (((headingOfQuaternion(pose.q) + this.offset) % 360) + 360) % 360;
    return {
      x: this.start.x + px,
      y: this.start.y + py,
      level: this.start.level + Math.round(dy / this.floorHeight),
      bearing,
      yaw: -bearing * DEG,        // the walk camera's yaw (0 = north, turning left is positive)
      pitch: pitchOfQuaternion(pose.q)
    };
  }
}
