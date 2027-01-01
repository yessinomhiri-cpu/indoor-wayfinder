/**
 * ==========================================================================
 * Module       : app/boot-guard.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2027-01-02
 * Version      : 5.1.1 (a page left without its own files by a return to an earlier version loads again; a slow start is told without alarm, and the notice goes when the app is ready)
 * Description  : First module of the page (loaded in <head> before
 *                main.mjs). Shows the recoverable "Application interrompue"
 *                fallback when a module cannot be loaded or the app throws,
 *                and offers a reset (unregisters the Service Worker, clears
 *                the caches, reloads). A slow start is only told as such (a
 *                reset would download everything again), and that notice
 *                goes when the app is ready (markReady(), called by main.mjs).
 * ==========================================================================
 */

import { reloadUnstartedPage } from './startup-recovery.mjs';

const MESSAGES = {
  module: "Un module de l'application n'a pas pu être chargé. Vérifiez votre connexion, puis réinitialisez.",
  runtime: "Une erreur inattendue a interrompu l'application. Réinitialisez pour repartir sur une version propre.",
  timeout: "Le chargement n'a pas abouti. Vérifiez votre connexion, puis réinitialisez."
};

/** A start-up this long is slow: said without alarm. */
export const SLOW_MS = 20000;
/** Delay after which a start-up that never reported "ready" shows the fallback. */
export const BOOT_TIMEOUT_MS = 180000;

function setHidden(id, hidden) {
  const element = document.getElementById(id);
  if (element) element.hidden = hidden;
}

export function showFallback(text) {
  const message = document.getElementById('render-fallback-message');
  if (message && text) message.textContent = text;
  setHidden('boot-slow', true);
  setHidden('render-fallback', false);
}

const isReady = () => document.documentElement.dataset.app === 'ready';

// Back to an earlier version: the page starts once its own files are there
reloadUnstartedPage({ isStarted: isReady });

/**
 * markReady
 * ---------
 * The application has started: « Chargement en cours… » goes, and the
 * fallback too when only its delay had passed. A real failure stays.
 */
export function markReady() {
  document.documentElement.dataset.app = 'ready';
  setHidden('boot-slow', true);
  const message = document.getElementById('render-fallback-message');
  if (message && message.textContent === MESSAGES.timeout) setHidden('render-fallback', true);
}

async function resetApplication() {
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch (error) {
    console.error('[Indoor Wayfinder] reset failed:', error);
  }
  window.location.reload();
}

document.getElementById('render-fallback-reset')?.addEventListener('click', resetApplication);

window.addEventListener('error', (event) => {
  if (event.target && event.target.tagName === 'SCRIPT') {
    showFallback(MESSAGES.module);
  } else if (event.error) {
    console.error('[Indoor Wayfinder] runtime error:', event.error);
    showFallback(MESSAGES.runtime);
  }
}, true);

window.addEventListener('unhandledrejection', (event) => {
  console.error('[Indoor Wayfinder] unhandled rejection:', event.reason);
  showFallback(MESSAGES.runtime);
});

setTimeout(() => {
  const failure = document.getElementById('render-fallback');
  if (!isReady() && (!failure || failure.hidden)) setHidden('boot-slow', false);
}, SLOW_MS);
setTimeout(() => {
  if (!isReady()) showFallback(MESSAGES.timeout);
}, BOOT_TIMEOUT_MS);
