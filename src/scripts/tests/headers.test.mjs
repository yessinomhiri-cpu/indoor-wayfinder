/**
 * ==========================================================================
 * Module       : tests/headers.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Node tests of tools/check-headers.mjs, and the headers of
 *                the whole of src/ checked by it: each page, style sheet,
 *                module, test and tool opens with its header (a page right
 *                after <!DOCTYPE html>), its fields in order, its Module
 *                field naming the file itself, real dates (Created ≤
 *                Modified ≤ today), a version x.y.z.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  HEADER_FIELDS, PROJECT_NAME, SOURCE_ROOT, listSourceFiles, expectedModule, readHeader, checkHeader, checkHeaders, localToday
} from '../tools/check-headers.mjs';

/** A right header for a file, as a module writes it. */
function moduleHeader(module, { created = '2026-12-01', modified = '2026-12-10', version = '5.0.0 (a note)' } = {}) {
  return [
    '/**',
    ' * ==========================================================================',
    ` * Module       : ${module}`,
    ` * Project      : ${PROJECT_NAME}`,
    " * Team         : SUP'COM SIA – Indoor Wayfinder",
    ' * Authors      : Amin, Yassine, Oussema',
    ` * Created      : ${created}`,
    ` * Modified     : ${modified}`,
    ` * Version      : ${version}`,
    ' * Description  : What it does,',
    ' *                on two lines.',
    ' * ==========================================================================',
    ' */',
    '',
    'export const x = 1;'
  ].join('\n');
}

const OPTIONS = { today: '2026-12-16' };

test('every source file of src/ has a right header (npm run check-headers)', () => {
  const { files, problems } = checkHeaders();
  assert.ok(files > 150, `files checked: ${files}`);
  assert.deepEqual(problems.map(({ file, problem }) => `${file}: ${problem}`), [], 'header problems');
  // Every kind of file is checked
  const listed = listSourceFiles();
  for (const file of ['index.html', 'offline.html', 'sw.mjs', 'styles/base.css', 'scripts/main.mjs', 'scripts/tests/headers.test.mjs', 'scripts/tools/check-headers.mjs']) {
    assert.ok(listed.includes(file), file);
  }
  assert.ok(!listed.some((file) => file.endsWith('.json')), 'data files carry no header');
  const scripts = JSON.parse(readFileSync(join(SOURCE_ROOT, '..', 'package.json'), 'utf8')).scripts;
  assert.equal(scripts['check-headers'], 'node src/scripts/tools/check-headers.mjs');
});

test('readHeader: the fields of the first comment, continuation lines joined, in their order; pages and style sheets too', () => {
  const header = readHeader(moduleHeader('core/x.mjs'));
  assert.equal(header.before, '');
  assert.deepEqual(header.order, HEADER_FIELDS);
  assert.equal(header.fields.get('Module'), 'core/x.mjs');
  assert.equal(header.fields.get('Description'), 'What it does, on two lines.');

  const page = readHeader(readFileSync(join(SOURCE_ROOT, 'index.html'), 'utf8'));
  assert.equal(page.before, '<!DOCTYPE html>');
  assert.equal(page.fields.get('Module'), 'index.html');
  assert.match(page.fields.get('Description'), /Application shell/);
  const sheet = readHeader(readFileSync(join(SOURCE_ROOT, 'styles', 'route-card.css'), 'utf8'));
  assert.equal(sheet.fields.get('Module'), 'styles/route-card.css');
  assert.equal(sheet.fields.get('Created'), '2026-11-28');

  const single = readHeader(moduleHeader('core/x.mjs').replace(' * Authors      :', ' * Author       :'));
  assert.equal(single.fields.get('Authors'), 'Amin, Yassine, Oussema', '« Author » for one author');
  assert.equal(readHeader('export const x = 1;'), null);
  assert.equal(readHeader('﻿/** Module : a */').before, '', 'a byte-order mark is not text');
});

test('checkHeader: a right header passes; each fault is named', () => {
  assert.equal(expectedModule('scripts/ui/menu.mjs'), 'ui/menu.mjs');
  assert.equal(expectedModule('styles/base.css'), 'styles/base.css');
  assert.equal(expectedModule('sw.mjs'), 'sw.mjs');
  assert.deepEqual(checkHeader('scripts/core/x.mjs', moduleHeader('core/x.mjs'), OPTIONS), []);
  assert.deepEqual(checkHeader('sw.mjs', moduleHeader('sw.mjs (module Service Worker)'), OPTIONS), [], 'a note after the name');

  const faults = (text, file = 'scripts/core/x.mjs') => checkHeader(file, text, OPTIONS);
  assert.deepEqual(faults('export const x = 1;'), ['no header comment']);
  assert.deepEqual(faults(moduleHeader('view3d.js')), ['Module names « view3d.js », the file is « core/x.mjs »']);
  assert.deepEqual(faults(`// a line first\n${moduleHeader('core/x.mjs')}`), ['the header must open the file']);
  assert.match(faults(moduleHeader('core/x.mjs').replace(/ \* Team .*\n/, '')).join(), /missing: Team/);
  assert.match(faults(moduleHeader('core/x.mjs').replace(' * Module       :', ' * File         :')).join(), /old name/);
  assert.match(faults(moduleHeader('core/x.mjs', { created: '2026-02-30' })).join(), /Created: « 2026-02-30 » is not a date/);
  assert.match(faults(moduleHeader('core/x.mjs', { modified: '16/12/2026' })).join(), /Modified: « 16\/12\/2026 » is not a date/);
  assert.match(faults(moduleHeader('core/x.mjs', { created: '2026-12-12', modified: '2026-12-10' })).join(), /Created 2026-12-12 is after Modified 2026-12-10/);
  assert.match(faults(moduleHeader('core/x.mjs', { modified: '2026-12-17' })).join(), /after today/);
  assert.match(faults(moduleHeader('core/x.mjs', { version: 'v5' })).join(), /does not start with x\.y\.z/);
  assert.match(faults(moduleHeader('core/x.mjs').replace(`Project      : ${PROJECT_NAME}`, 'Project      : Other')).join(), /Project: « Other »/);
  assert.match(faults(moduleHeader('core/x.mjs').replace('Description  : What it does,', 'Description  :').replace(' *                on two lines.\n', '')).join(), /Description is empty/);
  const swapped = moduleHeader('core/x.mjs').replace(/( \* Created .*)\n( \* Modified .*)/, '$2\n$1');
  assert.match(faults(swapped).join(), /fields out of order/);

  // Pages: <!DOCTYPE html>, then the header
  const pageHeader = moduleHeader('page.html').replace('/**', '<!--').replace(' */', '-->');
  assert.deepEqual(checkHeader('page.html', `<!DOCTYPE html>\n${pageHeader}`, OPTIONS), []);
  assert.deepEqual(checkHeader('page.html', pageHeader, OPTIONS), ['a page opens with <!DOCTYPE html>, then its header']);
});

test('localToday: the local calendar date, the one the headers are written in', () => {
  assert.equal(localToday(new Date(2026, 11, 16, 23, 59)), '2026-12-16');
  assert.equal(localToday(new Date(2027, 0, 1, 0, 1)), '2027-01-01');
  assert.match(localToday(), /^\d{4}-\d{2}-\d{2}$/);
});
