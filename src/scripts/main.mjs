/**
 * ==========================================================================
 * Module       : main.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (markReady(): the notice of a slow start goes)
 * Description  : Entry point (loaded as a module in <head>). Starts the
 *                application controller and marks the page as ready for
 *                the boot guard. Everything else lives in its own folder:
 *                  core/      building model, router, access states
 *                  render/    WebGPU renderer, animation loop, views
 *                  xr/        WebXR Device API session, camera AR
 *                  guidance/  localisation, route following, voice
 *                  sensors/   compass, GPS, QR scanner
 *                  app/, ui/  controller and screens
 * ==========================================================================
 */

import { startApp } from './app/app.mjs';
import { markReady } from './app/boot-guard.mjs';

await startApp();
markReady();
