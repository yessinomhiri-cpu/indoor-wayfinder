/**
 * ==========================================================================
 * Module       : tests/boot-guard.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of app/boot-guard.mjs with the fake DOM and
 *                mocked timers: a slow start is told without alarm and the
 *                notice goes when the app is ready; a start that never ends
 *                and a real failure show « Application interrompue », and
 *                only the failure stays once the app is ready.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, withGlobals } from './fake-dom.mjs';

let copies = 0;

/** The page's banners and a fresh copy of the guard, on mocked time. */
async function guarded(t, run) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = new FakeDocument();
  for (const id of ['boot-slow', 'render-fallback', 'render-fallback-message', 'render-fallback-reset']) {
    doc.body.append(doc.createElement('div', { id }));
  }
  const $ = doc.getElementById = (id) => doc.body.querySelector(`#${id}`);
  $('boot-slow').hidden = true;
  $('render-fallback').hidden = true;
  doc.documentElement ||= doc.createElement('html');
  const window = new EventTarget();
  const error = console.error;
  console.error = () => {};
  try {
    await withGlobals({ document: doc, window }, async () => {
      const guard = await import(`../app/boot-guard.mjs?copy=${++copies}`);
      await run({ guard, window, shown: () => ['boot-slow', 'render-fallback'].filter((id) => !$(id).hidden), message: () => $('render-fallback-message').textContent });
    });
  } finally {
    console.error = error;
  }
}

test('a quick start: no banner at all', (t) => guarded(t, ({ guard, shown }) => {
  t.mock.timers.tick(guard.SLOW_MS - 1);
  guard.markReady();
  t.mock.timers.tick(guard.BOOT_TIMEOUT_MS);
  assert.deepEqual(shown(), []);
}));

test('a slow start: « Chargement en cours… » without alarm, gone when the app is ready', (t) => guarded(t, ({ guard, shown }) => {
  t.mock.timers.tick(guard.SLOW_MS);
  assert.deepEqual(shown(), ['boot-slow'], 'no « Application interrompue », no reset');
  guard.markReady();
  assert.deepEqual(shown(), []);
  assert.equal(document.documentElement.dataset.app, 'ready');
}));

test('a start that does not end: the reset is offered, and goes if the app is ready after all', (t) => guarded(t, ({ guard, shown, message }) => {
  t.mock.timers.tick(guard.BOOT_TIMEOUT_MS);
  assert.deepEqual(shown(), ['render-fallback']);
  assert.match(message(), /n'a pas abouti/);
  guard.markReady();
  assert.deepEqual(shown(), []);
}));

test('a real failure: shown at once, not covered by the slow notice, still there afterwards', (t) => guarded(t, ({ guard, window, shown, message }) => {
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('test') }));
  assert.deepEqual(shown(), ['render-fallback']);
  assert.match(message(), /erreur inattendue/);
  t.mock.timers.tick(guard.SLOW_MS);
  assert.deepEqual(shown(), ['render-fallback']);
  guard.markReady();
  assert.deepEqual(shown(), ['render-fallback']);
}));
