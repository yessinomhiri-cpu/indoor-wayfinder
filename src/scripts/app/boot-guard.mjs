/**
 * ==========================================================================
 * Module       : app/boot-guard.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : First module of the page (loaded in <head> before
 *                main.mjs). Shows the recoverable "Application interrompue"
 *                fallback when a module cannot be loaded or the app throws,
 *                and offers a reset (unregisters the Service Worker, clears
 *                the caches, reloads).
 * ==========================================================================
 */

const MESSAGES = {
  module: "Un module de l'application n'a pas pu être chargé. Vérifiez votre connexion, puis réinitialisez.",
  runtime: "Une erreur inattendue a interrompu l'application. Réinitialisez pour repartir sur une version propre.",
  timeout: "Le chargement n'a pas abouti. Vérifiez votre connexion, puis réinitialisez."
};

/** Delay after which a start-up that never reported "ready" shows the fallback. */
const BOOT_TIMEOUT_MS = 30000;

export function showFallback(text) {
  const fallback = document.getElementById('render-fallback');
  const message = document.getElementById('render-fallback-message');
  if (message && text) message.textContent = text;
  if (fallback) fallback.hidden = false;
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

// main.mjs sets document.documentElement.dataset.app = 'ready' once started
setTimeout(() => {
  if (document.documentElement.dataset.app !== 'ready') showFallback(MESSAGES.timeout);
}, BOOT_TIMEOUT_MS);
