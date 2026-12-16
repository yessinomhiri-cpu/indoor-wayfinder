/**
 * ==========================================================================
 * Module       : tools/check-headers.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Checks the header of every source file of src/ (pages,
 *                style sheets, modules, tests and tools; Node only). The
 *                header is the comment that opens the file (in a page,
 *                right after <!DOCTYPE html>) and gives, in this order:
 *                  Module      – the file's own path (from src/scripts/ for
 *                                the scripts, from src/ for the others),
 *                  Project     – « Indoor Wayfinder – AR Indoor Navigation
 *                                PWA »,
 *                  Team, Authors (or Author),
 *                  Created, Modified – real dates (YYYY-MM-DD),
 *                                Created ≤ Modified ≤ today,
 *                  Version     – x.y.z, then an optional note,
 *                  Description.
 *                Used by the tests (tests/headers.test.mjs) and by
 *                `npm run check-headers`, which prints each problem with
 *                its file and exits with 1 when there is any.
 * ==========================================================================
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** src/ (the web root). */
export const SOURCE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The fields of a header, in their order. */
export const HEADER_FIELDS = Object.freeze(['Module', 'Project', 'Team', 'Authors', 'Created', 'Modified', 'Version', 'Description']);

/** The project line of every header. */
export const PROJECT_NAME = 'Indoor Wayfinder – AR Indoor Navigation PWA';

/** Field names as written, to the names of HEADER_FIELDS ('File' is the old name of Module). */
const FIELD_NAMES = new Map([
  ...HEADER_FIELDS.map((name) => [name, name]),
  ['Author', 'Authors'],
  ['File', 'File']
]);

/** Files that carry a header. */
const SOURCE_FILE = /\.(mjs|html|css)$/;

/**
 * listSourceFiles
 * ---------------
 * @param {string} [root=SOURCE_ROOT]
 * @returns {string[]} Pages, style sheets and modules, relative to the
 *          root, '/' separated, sorted.
 */
export function listSourceFiles(root = SOURCE_ROOT) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (SOURCE_FILE.test(name)) files.push(relative(root, path).split(sep).join('/'));
    }
  };
  walk(root);
  return files;
}

/**
 * expectedModule
 * --------------
 * @param {string} file – Path relative to src/, '/' separated.
 * @returns {string} What the Module field gives: « ui/menu.mjs » for
 *          src/scripts/ui/menu.mjs, « styles/base.css », « index.html ».
 */
export function expectedModule(file) {
  return file.startsWith('scripts/') ? file.slice('scripts/'.length) : file;
}

/**
 * readHeader
 * ----------
 * @param {string} text – A whole source file.
 * @returns {{before:string, fields:Map<string,string>, order:string[]}|null}
 *          The first comment of the file (null without any): what comes
 *          before it, its fields (continuation lines joined) and the
 *          order they come in.
 */
export function readHeader(text) {
  const source = String(text).replace(/^﻿/, '');
  const match = /(\/\*\*?|<!--)([\s\S]*?)(\*\/|-->)/.exec(source);
  if (!match) return null;
  const before = source.slice(0, match.index).trim();
  const fields = new Map();
  const order = [];
  let current = null;
  for (const raw of match[2].split(/\r?\n/)) {
    const line = raw.replace(/^\s*\*?\s?/, '').trimEnd();
    const field = /^\s*([A-Z][A-Za-z]+)\s*:\s?(.*)$/.exec(line);
    if (field && FIELD_NAMES.has(field[1]) && !fields.has(FIELD_NAMES.get(field[1]))) {
      current = FIELD_NAMES.get(field[1]);
      fields.set(current, field[2].trim());
      order.push(current);
    } else if (current && line.trim() && !/^=+$/.test(line.trim())) {
      fields.set(current, `${fields.get(current)} ${line.trim()}`.trim());
    }
  }
  return { before, fields, order };
}

/** @returns {boolean} A real calendar date written YYYY-MM-DD. */
function isDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * localToday
 * ----------
 * @param {Date} [now]
 * @returns {string} The local date, YYYY-MM-DD (the dates of the headers
 *          are written in local time).
 */
export function localToday(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * checkHeader
 * -----------
 * @param {string} file – Path relative to src/.
 * @param {string} text – Its content.
 * @param {Object} [options]
 * @param {string} [options.today=localToday()] – Latest date allowed.
 * @returns {string[]} The problems of its header ([] when it is right).
 */
export function checkHeader(file, text, { today = localToday() } = {}) {
  const header = readHeader(text);
  if (!header) return ['no header comment'];
  const problems = [];
  const { fields, order } = header;
  if (file.endsWith('.html')) {
    if (!/^<!DOCTYPE html>$/i.test(header.before)) problems.push('a page opens with <!DOCTYPE html>, then its header');
  } else if (header.before) {
    problems.push('the header must open the file');
  }
  if (fields.has('File')) problems.push('« File » is the old name: write « Module »');
  const missing = HEADER_FIELDS.filter((name) => !fields.has(name) && !(name === 'Module' && fields.has('File')));
  if (missing.length) problems.push(`missing: ${missing.join(', ')}`);
  const present = order.filter((name) => HEADER_FIELDS.includes(name));
  const expectedOrder = HEADER_FIELDS.filter((name) => present.includes(name));
  if (present.join() !== expectedOrder.join()) problems.push(`fields out of order: ${present.join(', ')}`);

  const module = fields.get('Module') ?? fields.get('File');
  if (module !== undefined) {
    const named = module.split(/\s+\(/)[0].trim();
    const expected = expectedModule(file);
    if (named !== expected) problems.push(`Module names « ${named} », the file is « ${expected} »`);
  }
  if (fields.has('Project') && fields.get('Project') !== PROJECT_NAME) problems.push(`Project: « ${fields.get('Project')} »`);
  for (const name of ['Team', 'Authors', 'Description']) {
    if (fields.has(name) && !fields.get(name)) problems.push(`${name} is empty`);
  }
  const created = fields.get('Created');
  const modified = fields.get('Modified');
  for (const [name, value] of [['Created', created], ['Modified', modified]]) {
    if (value === undefined) continue;
    if (!isDate(value)) problems.push(`${name}: « ${value} » is not a date (YYYY-MM-DD)`);
    else if (value > today) problems.push(`${name}: ${value} is after today (${today})`);
  }
  if (isDate(created ?? '') && isDate(modified ?? '') && created > modified) {
    problems.push(`Created ${created} is after Modified ${modified}`);
  }
  if (fields.has('Version') && !/^\d+\.\d+\.\d+(\s|$)/.test(fields.get('Version'))) {
    problems.push(`Version: « ${fields.get('Version').slice(0, 30)} » does not start with x.y.z`);
  }
  return problems;
}

/**
 * checkHeaders
 * ------------
 * @param {Object} [options]
 * @param {string} [options.root=SOURCE_ROOT]
 * @param {string} [options.today=localToday()]
 * @returns {{files:number, problems:Array<{file:string, problem:string}>}}
 */
export function checkHeaders({ root = SOURCE_ROOT, today = localToday() } = {}) {
  const files = listSourceFiles(root);
  const problems = [];
  for (const file of files) {
    for (const problem of checkHeader(file, readFileSync(join(root, file), 'utf8'), { today })) {
      problems.push({ file, problem });
    }
  }
  return { files: files.length, problems };
}

// Command line: npm run check-headers
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { files, problems } = checkHeaders();
  for (const { file, problem } of problems) console.log(`src/${file}: ${problem}`);
  console.log(problems.length
    ? `${problems.length} header problem(s) in ${new Set(problems.map((p) => p.file)).size} of ${files} files`
    : `${files} file headers checked: all right`);
  process.exitCode = problems.length ? 1 : 0;
}
