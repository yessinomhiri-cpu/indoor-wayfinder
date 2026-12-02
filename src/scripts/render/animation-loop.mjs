/**
 * ==========================================================================
 * Module       : render/animation-loop.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : THE animation loop (boucle d'animation) of the WebGPU
 *                renderer. Every frame of the app goes through tick():
 *
 *                  renderer.setAnimationLoop(tick)      ← browser / WebXR
 *                    1. time    : delta and elapsed time (THREE.Timer)
 *                    2. update  : every registered "system" animates
 *                                 (camera easing, route chevrons, guide
 *                                 runner, doors, beacon…)
 *                    3. budget  : the view says how often it must redraw
 *                                 (full speed while something moves, a few
 *                                 frames per second when idle: battery)
 *                    4. render  : view.render(renderer) → WebGPU draw calls
 *                    5. stats   : frames per second and frame time
 *
 *                In WebXR the same loop receives the XRFrame (pose of the
 *                phone) and renders at the headset / camera rate. The loop
 *                must be installed BEFORE renderer.xr.setSession() (r187).
 * ==========================================================================
 */

import * as THREE from 'three';

/** Window (ms) over which the frame statistics are averaged. */
const STATS_WINDOW_MS = 1000;

export class AnimationLoop {
  /**
   * @param {THREE.WebGPURenderer} renderer
   * @param {Object} [options]
   * @param {string} [options.name] – For the statistics / debugging.
   */
  constructor(renderer, { name = 'loop' } = {}) {
    this.renderer = renderer;
    this.name = name;
    this.timer = new THREE.Timer();
    /** @type {Set<{update: Function}>} animated parts, updated every frame */
    this.systems = new Set();
    /** @type {{render: Function, frameInterval?: Function}|null} what is drawn */
    this.view = null;
    this.running = false;
    this.lastRender = 0;
    this.stats = { fps: 0, frameMs: 0, rendered: 0, skipped: 0, calls: 0, triangles: 0 };
    this.#window = { start: 0, frames: 0, busy: 0 };
    this.tick = this.tick.bind(this);
  }

  #window;

  /** Adds an animated part: system.update({ delta, elapsed, xrFrame }). */
  add(system) {
    this.systems.add(system);
    return system;
  }

  remove(system) {
    this.systems.delete(system);
  }

  /** Sets the view drawn every frame (map, immersive walk, AR scene…). */
  setView(view) {
    this.view = view;
    this.lastRender = 0; // draw the new view at once
  }

  /** Starts the loop (WebXR: call before renderer.xr.setSession). */
  start() {
    if (this.running) return;
    this.running = true;
    this.timer.reset?.();
    this.renderer.setAnimationLoop(this.tick);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  /**
   * tick
   * ----
   * One frame. Called by the renderer (requestAnimationFrame, or the XR
   * session's frame loop with the XRFrame as second argument).
   */
  tick(timestamp, xrFrame = null) {
    const start = performance.now();
    this.timer.update(timestamp);
    const delta = Math.min(this.timer.getDelta(), 0.1); // a hidden tab must not jump
    const elapsed = this.timer.getElapsed();
    // timestamp: performance.now(); frameTime: the browser / XR frame time
    const time = { delta, elapsed, xrFrame, timestamp: start, frameTime: timestamp };

    // 1–2. animate every system
    for (const system of this.systems) system.update(time);

    // 3. frame budget (always render in XR: the compositor needs every frame)
    const view = this.view;
    if (!view) return;
    const interval = xrFrame ? 0 : (view.frameInterval ? view.frameInterval(time) : 0);
    if (start - this.lastRender < interval - 2) {
      this.stats.skipped++;
      return;
    }
    this.lastRender = start;

    // 4. render
    view.render(this.renderer, time);

    // 5. statistics
    this.stats.rendered++;
    const info = this.renderer.info && this.renderer.info.render;
    if (info) {
      this.stats.calls = info.drawCalls ?? info.calls ?? 0;
      this.stats.triangles = info.triangles ?? 0;
    }
    const w = this.#window;
    if (!w.start) w.start = start;
    w.frames++;
    w.busy += performance.now() - start;
    if (start - w.start >= STATS_WINDOW_MS) {
      this.stats.fps = Math.round((w.frames * 1000) / (start - w.start));
      this.stats.frameMs = Math.round((w.busy / w.frames) * 10) / 10;
      this.#window = { start, frames: 0, busy: 0 };
    }
  }
}
