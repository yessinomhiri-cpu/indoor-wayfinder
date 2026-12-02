/**
 * ==========================================================================
 * Module       : tools/update-precache.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Rewrites the APP_SHELL list of src/sw.mjs from the files
 *                actually present in src/ (pages, styles, modules except
 *                tests and tools, building data, icons), so the offline
 *                cache never misses a module. Run: npm run precache
 * ==========================================================================
 */

import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { join, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SW = join(WEB_ROOT, 'sw.mjs');
const SKIP_DIRS = new Set(['tests', 'tools']);
const KEEP = /\.(html|webmanifest|css|mjs|json|png|svg|webp)$/;

async function walk(dir) {
  const files = [];
  for (const name of (await readdir(dir)).sort()) {
    const path = join(dir, name);
    if ((await stat(path)).isDirectory()) {
      if (!SKIP_DIRS.has(name)) files.push(...(await walk(path)));
    } else if (KEEP.test(name) && path !== SW && !name.startsWith('corrections')) {
      files.push(relative(WEB_ROOT, path).split(sep).join('/'));
    }
  }
  return files;
}

const files = await walk(WEB_ROOT);
const list = ['  SCOPE_URL', ...files.map((file) => `  new URL('${file}', SCOPE_URL).href`)].join(',\n');
const source = await readFile(SW, 'utf8');
const updated = source.replace(/const APP_SHELL = \[[\s\S]*?\n\];/, `const APP_SHELL = [\n${list}\n];`);
if (updated === source && !source.includes(list)) throw new Error('APP_SHELL block not found in sw.mjs');
await writeFile(SW, updated);
console.log(`sw.mjs: ${files.length} files in APP_SHELL`);
