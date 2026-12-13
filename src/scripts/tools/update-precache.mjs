/**
 * ==========================================================================
 * Module       : tools/update-precache.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (the cache is named after a hash of the files)
 * Description  : Rewrites the APP_SHELL list of src/sw.mjs from the files
 *                actually present in src/ (pages, styles, modules except
 *                tests and tools, building data, icons), so the offline
 *                cache never misses a module, and SHELL_VERSION, a hash of
 *                their contents that names the cache: every deployment that
 *                changes a file replaces the installed app's cache.
 *                Run: npm run precache (the tests fail when it was not run).
 * ==========================================================================
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WEB_ROOT, listAppFiles, shellHash } from './precache-list.mjs';

const SW = join(WEB_ROOT, 'sw.mjs');

const files = listAppFiles();
const version = shellHash(files);
const list = ['  SCOPE_URL', ...files.map((file) => `  new URL('${file}', SCOPE_URL).href`)].join(',\n');
const source = await readFile(SW, 'utf8');
if (!/const APP_SHELL = \[[\s\S]*?\n\];/.test(source)) throw new Error('APP_SHELL block not found in sw.mjs');
if (!/const SHELL_VERSION = '[0-9a-f]*';/.test(source)) throw new Error('SHELL_VERSION not found in sw.mjs');
const updated = source
  .replace(/const APP_SHELL = \[[\s\S]*?\n\];/, `const APP_SHELL = [\n${list}\n];`)
  .replace(/const SHELL_VERSION = '[0-9a-f]*';/, `const SHELL_VERSION = '${version}';`);
await writeFile(SW, updated);
console.log(`sw.mjs: ${files.length} files in APP_SHELL, shell version ${version}`);
