/**
 * ==========================================================================
 * Module       : tools/precache-list.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (the hash does not count the line endings)
 * Description  : What the Service Worker precaches, computed from the files
 *                actually present in src/ (Node only): the app-shell list,
 *                and a short SHA-256 of their contents that names the
 *                cache. Any changed file gives a new cache name, so an
 *                installed app never mixes modules of two deployments, even
 *                when the version number was not bumped. Shared by
 *                tools/update-precache.mjs (writes sw.mjs) and the tests
 *                (check that sw.mjs is up to date).
 * ==========================================================================
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** src/ (the web root served by Vercel and GitHub Pages). */
export const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Folders never precached: Node-only code, and install-dialog screenshots. */
export const SKIP_DIRS = new Set(['tests', 'tools', 'screenshots']);

/** File types of the app shell. */
const KEEP = /\.(html|webmanifest|css|mjs|json|png|svg|webp|gltf)$/;

/** The ones that are not text: hashed byte for byte. */
const BINARY = /\.(png|webp)$/;

/**
 * listAppFiles
 * ------------
 * @param {string} [root] – Web root.
 * @returns {string[]} Paths relative to the root, '/' separated, sorted.
 */
export function listAppFiles(root = WEB_ROOT) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(path);
      } else if (KEEP.test(name) && name !== 'sw.mjs' && !name.startsWith('corrections')) {
        files.push(relative(root, path).split(sep).join('/'));
      }
    }
  };
  walk(root);
  return files;
}

/**
 * shellHash
 * ---------
 * The line endings of the text files do not count: Git stores LF, a working
 * copy on Windows may hold CRLF, and both must name the same cache.
 * @param {string[]} files – From listAppFiles().
 * @param {string} [root]
 * @returns {string} 10 hexadecimal digits of the SHA-256 of names + contents.
 */
export function shellHash(files, root = WEB_ROOT) {
  const hash = createHash('sha256');
  for (const file of files) {
    const content = readFileSync(join(root, file));
    hash.update(file);
    hash.update('\0');
    hash.update(BINARY.test(file) ? content : content.toString('utf8').replaceAll('\r\n', '\n'));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 10);
}

/**
 * readPrecache
 * ------------
 * What sw.mjs holds now.
 * @param {string} source – Text of sw.mjs.
 * @returns {{files: string[], version: string|null}}
 */
export function readPrecache(source) {
  const block = /const APP_SHELL = \[([\s\S]*?)\n\];/.exec(source);
  const files = block ? [...block[1].matchAll(/new URL\('([^']+)', SCOPE_URL\)/g)].map((match) => match[1]) : [];
  const version = /const SHELL_VERSION = '([0-9a-f]+)';/.exec(source);
  return { files, version: version ? version[1] : null };
}
