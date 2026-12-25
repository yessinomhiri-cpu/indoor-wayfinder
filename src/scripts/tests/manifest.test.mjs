/**
 * ==========================================================================
 * Module       : tests/manifest.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (the cache name whatever the line endings)
 * Description  : Node tests of the PWA installation files: the web app
 *                manifest (required members, every icon and screenshot
 *                present at its declared size and type, screenshots fit for
 *                Chrome's install dialog, the home-screen shortcuts and
 *                their parameters applied once), the install entry and the
 *                « Hors ligne » tag hidden until needed, and
 *                the Service Worker's
 *                precache list (every file exists, every runtime module is
 *                listed, nothing from tests/, tools/ or screenshots/, the
 *                cache named after the files' hash) and its strategies;
 *                the two hosts (GitHub Pages, Vercel) publish src/ as it
 *                is, the tests first.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { imageSize, parseSizes } from '../tools/image-size.mjs';
import { WEB_ROOT, listAppFiles, shellHash, readPrecache } from '../tools/precache-list.mjs';
import { LAUNCH_PARAMS } from '../app/pwa.mjs';
const manifest = JSON.parse(readFileSync(join(WEB_ROOT, 'manifest.webmanifest'), 'utf8'));

/** Reads a file named relative to src/. */
const readWebFile = (path) => readFileSync(join(WEB_ROOT, path));

test('image sizes: PNG and JPEG headers, manifest size lists', () => {
  const png = new Uint8Array(32);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(png.buffer).setUint32(16, 412);
  new DataView(png.buffer).setUint32(20, 915);
  assert.deepEqual(imageSize(png), { width: 412, height: 915, type: 'image/png' });

  // SOI, an APP0 segment of 16 bytes, then SOF0 (height 565, width 261)
  const jpeg = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0),
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x35, 0x01, 0x05, 0x03, ...new Array(10).fill(0)
  ]);
  assert.deepEqual(imageSize(jpeg), { width: 261, height: 565, type: 'image/jpeg' });
  assert.equal(imageSize(new Uint8Array(40)), null);
  assert.equal(imageSize(null), null);

  assert.deepEqual(parseSizes('192x192'), [{ width: 192, height: 192 }]);
  assert.deepEqual(parseSizes('48x48 96x96'), [{ width: 48, height: 48 }, { width: 96, height: 96 }]);
  assert.deepEqual(parseSizes('any'), []);
});

test('manifest: members needed to install the PWA', () => {
  for (const key of ['id', 'name', 'short_name', 'start_url', 'scope', 'display', 'theme_color', 'background_color', 'lang']) {
    assert.ok(manifest[key], `missing "${key}"`);
  }
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'fr');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  // start_url inside the scope
  const base = 'https://example.org/app/';
  const scope = new URL(manifest.scope, base).href;
  assert.ok(new URL(manifest.start_url, base).href.startsWith(scope));
  // 192 and 512 px icons, both "any" and "maskable"
  for (const purpose of ['any', 'maskable']) {
    for (const size of ['192x192', '512x512']) {
      assert.ok(manifest.icons.some((icon) => icon.sizes === size && (icon.purpose || 'any').split(' ').includes(purpose)), `${purpose} ${size}`);
    }
  }
});

test('manifest: every icon and screenshot exists at its declared size and type', () => {
  const images = [...manifest.icons, ...(manifest.screenshots || [])];
  assert.ok(images.length >= 6);
  for (const image of images) {
    assert.ok(existsSync(join(WEB_ROOT, image.src)), `${image.src} is missing`);
    const size = imageSize(readWebFile(image.src));
    assert.ok(size, `${image.src}: unknown format`);
    assert.equal(size.type, image.type, `${image.src}: type`);
    const [declared] = parseSizes(image.sizes);
    assert.deepEqual({ width: size.width, height: size.height }, declared, `${image.src}: size`);
  }
});

test('manifest: screenshots fit the richer install dialog (narrow, 320–3840 px, ratio ≤ 2.3)', () => {
  const screenshots = manifest.screenshots || [];
  assert.ok(screenshots.length >= 2);
  for (const shot of screenshots) {
    const [{ width, height }] = parseSizes(shot.sizes);
    assert.equal(shot.form_factor, 'narrow');
    assert.ok(height > width, `${shot.src} is portrait`);
    for (const side of [width, height]) assert.ok(side >= 320 && side <= 3840, `${shot.src}: ${side} px`);
    assert.ok(height / width <= 2.3, `${shot.src}: ratio ${(height / width).toFixed(2)}`);
    assert.ok(shot.label && shot.label.length > 10, `${shot.src}: label`);
  }
});

test('manifest: the « Sortie de secours » shortcut opens the way out (?urgence=1), in the scope, its icon present', () => {
  const shortcuts = manifest.shortcuts || [];
  const emergency = shortcuts.find((shortcut) => /[?&]urgence=1\b/.test(shortcut.url));
  assert.ok(emergency, 'a long press on the icon offers the way out');
  assert.equal(emergency.name, 'Sortie de secours');
  assert.ok(emergency.short_name && emergency.short_name.length <= 12, 'short label under the icon');
  const base = 'https://example.org/app/';
  const scope = new URL(manifest.scope, base).href;
  for (const shortcut of shortcuts) {
    assert.ok(shortcut.name && shortcut.url, 'name and url');
    assert.ok(new URL(shortcut.url, base).href.startsWith(scope), `${shortcut.url}: in the scope`);
    for (const icon of shortcut.icons || []) {
      const size = imageSize(readWebFile(icon.src));
      assert.ok(size, `${icon.src}: unknown format`);
      assert.deepEqual({ width: size.width, height: size.height }, parseSizes(icon.sizes)[0], `${icon.src}: size`);
      assert.equal(size.type, icon.type);
    }
  }
  // The app reads the parameter once the plan is loaded
  assert.match(readWebFile('scripts/app/app.mjs').toString('utf8'), /params\.has\('urgence'\)/);
});

test('manifest: the « Scanner » shortcut opens the scanner (?scan=1); each shortcut parameter is applied once', () => {
  const shortcuts = manifest.shortcuts || [];
  const scanner = shortcuts.find((shortcut) => /[?&]scan=1\b/.test(shortcut.url));
  assert.ok(scanner, 'a long press on the icon offers the scanner');
  assert.equal(scanner.short_name, 'Scanner');
  assert.ok(scanner.description && scanner.icons && scanner.icons.length);
  assert.equal(new Set(shortcuts.map((shortcut) => shortcut.url)).size, shortcuts.length, 'one address per shortcut');
  const base = 'https://example.org/app/';
  for (const shortcut of shortcuts) {
    for (const key of new URL(shortcut.url, base).searchParams.keys()) {
      assert.ok(LAUNCH_PARAMS.includes(key), `${shortcut.url}: ${key} leaves the address once applied (a reload repeats nothing)`);
    }
  }
  const app = readWebFile('scripts/app/app.mjs').toString('utf8');
  assert.match(app, /params\.has\('scan'\)\) openScan\(\)/);
  assert.match(app, /withoutLaunchParams\(window\.location\.href\)/);
  assert.match(app, /window\.history\.replaceState/, 'the browser history, not the CommandHistory');
});

test('pages: the install entry and the « Hors ligne » tag start hidden, and the CSS keeps them hidden', () => {
  const html = readWebFile('index.html').toString('utf8');
  assert.match(html, /<button id="btn-install" class="menu-item"[^>]*\bhidden>/);
  assert.match(html, /id="install-label"/);
  assert.match(html, /id="install-hint"/);
  assert.match(html, /<span id="network-offline-tag" class="offline-tag"[^>]*\bhidden>Hors ligne<\/span>/);
  // .menu-item sets display: flex, which beats the browser's own [hidden]
  const css = readWebFile('styles/shell.css').toString('utf8');
  assert.match(css, /\.menu-item\[hidden\]\s*\{\s*display: none;/);
  assert.match(css, /\.offline-tag\[hidden\]\s*\{\s*display: none;/);
});

test('pages: the app links the manifest; every page has the theme colour and a mobile viewport', () => {
  // phone.html is opened once from a room QR code: it is not an install entry point
  assert.match(readWebFile('index.html').toString('utf8'), /<link rel="manifest" href="manifest\.webmanifest"/);
  for (const page of ['index.html', 'phone.html', 'diagnostic.html', 'xr-lab.html', 'qr-cards.html']) {
    const html = readWebFile(page).toString('utf8');
    assert.match(html, new RegExp(`<meta name="theme-color" content="${manifest.theme_color}"`), page);
    assert.match(html, /<meta name="viewport" content="width=device-width/, page);
    assert.match(html, /<html lang="fr"[ >]/, page); // phone.html also carries its version there
  }
});

test('service worker: the precache list and the cache name match the files of the app (npm run precache)', () => {
  const source = readWebFile('sw.mjs').toString('utf8');
  const { files: listed, version } = readPrecache(source);
  assert.ok(listed.length > 50, 'APP_SHELL block');
  for (const file of listed) assert.ok(existsSync(join(WEB_ROOT, file)), `precached but missing: ${file}`);
  const files = listAppFiles();
  assert.deepEqual(files.filter((file) => !listed.includes(file)), [], 'not precached: run `npm run precache`');
  assert.ok(!listed.some((file) => /(^|\/)(tests|tools|screenshots)\//.test(file)));
  // A changed file must name a new cache, or installed apps keep old modules
  assert.equal(version, shellHash(files), 'SHELL_VERSION is stale: run `npm run precache`');
  assert.match(source, /cache: 'reload'/, 'install bypasses the HTTP cache');
});

test('service worker: the same files name the same cache on Windows (CRLF) and on GitHub (LF)', () => {
  const root = mkdtempSync(join(tmpdir(), 'iw-cache-'));
  const hashOf = (file, content) => {
    writeFileSync(join(root, file), content);
    return shellHash([file], root);
  };
  try {
    assert.equal(hashOf('a.css', 'a {\r\n  top: 0;\r\n}\r\n'), hashOf('a.css', 'a {\n  top: 0;\n}\n'));
    assert.notEqual(hashOf('a.css', 'a {\n  top: 1px;\n}\n'), hashOf('a.css', 'a {\n  top: 0;\n}\n'), 'a changed file');
    // An image is not text: each of its bytes counts
    assert.notEqual(hashOf('a.png', Buffer.from([137, 13, 10])), hashOf('a.png', Buffer.from([137, 10])));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('service worker: cache-first assets, network-first pages (design notebook)', () => {
  const source = readWebFile('sw.mjs').toString('utf8');
  assert.match(source, /request\.mode === 'navigate'[\s\S]*handleNavigation/);
  // Navigation: the network first, the cache when offline
  assert.match(source, /async function handleNavigation[\s\S]*?await fetch\(request\)[\s\S]*?catch[\s\S]*?caches\.match/);
  // Assets: the cache first, then the network
  assert.match(source, /async function handleAsset[\s\S]*?caches\.match\(request\)[\s\S]*?await fetch\(request\)/);
  // Old caches go on activation
  assert.match(source, /cacheName !== CACHE_NAME[\s\S]*caches\.delete/);
});

test('publishing: GitHub Pages and Vercel serve src/ as it is (HTTPS), GitHub Pages after the tests', () => {
  const repository = join(WEB_ROOT, '..');
  const vercel = JSON.parse(readFileSync(join(repository, 'vercel.json'), 'utf8'));
  assert.equal(vercel.outputDirectory, 'src', 'Vercel: the same folder, no build');
  const workflow = readFileSync(join(repository, '.github', 'workflows', 'pages.yml'), 'utf8');
  assert.match(workflow, /on:\s*\n\s*push:\s*\n\s*branches: \[main\]/, 'on each push to main');
  assert.match(workflow, /pages: write/);
  assert.match(workflow, /id-token: write/);
  assert.match(workflow, /- run: npm test/, 'the tests run first');
  assert.match(workflow, /deploy:\s*\n\s*needs: test/, 'nothing published when a test fails');
  assert.match(workflow, /if: needs\.test\.outputs\.pages == 'true'/, 'skipped, not failed, while GitHub Pages is off');
  assert.match(workflow, /upload-pages-artifact@v\d+\s*\n\s*with:\s*\n\s*path: src\s*$/m, 'src/ published as it is');
  const actions = [...workflow.matchAll(/uses: ([\w-]+\/[\w-]+)@(\S+)/g)];
  assert.ok(actions.length >= 5);
  for (const [, name, version] of actions) assert.match(version, /^v\d+$/, `${name}: a pinned major version`);
  assert.ok(!/npm (ci|install)/.test(workflow), 'no dependency to install: the libraries come from jsDelivr');
});
