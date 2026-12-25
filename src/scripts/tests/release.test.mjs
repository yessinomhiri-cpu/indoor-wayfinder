/**
 * ==========================================================================
 * Module       : tests/release.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of tools/check-release.mjs, then of the release
 *                itself: one version everywhere (package.json, the app, the
 *                Service Worker, the diagnostic, the README, the CHANGELOG,
 *                the documents, ATTRIBUTION.md), a right latest CHANGELOG
 *                entry, and documents that link only to files that exist.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  VERSION_SOURCES, compareVersions, readVersions, versionProblems, changelogEntries, changelogProblems,
  markdownLinks, listDocuments, brokenLinks, checkRelease
} from '../tools/check-release.mjs';

/** Every place of a release at one version, as readVersions reads them. */
function releaseFiles(version = '5.0.0') {
  return {
    'package.json': `{ "name": "indoor-wayfinder", "version": "${version}" }`,
    'src/scripts/app/app.mjs': `const APP_VERSION = '${version}';`,
    'src/sw.mjs': `const APP_VERSION = '${version}';\nconst SHELL_VERSION = 'abc';`,
    'src/scripts/diagnostic/diagnostic.mjs': `export const APP_VERSION = '${version}';`,
    'src/phone.html': `<html lang="fr" data-version="${version}">`,
    'src/scripts/xr/phone-companion.mjs': `const APP_VERSION = '${version}';`,
    'README.md': `[**Live demo**](https://example.org) · \`v${version}\` ·\n[Changelog](CHANGELOG.md)`,
    'CHANGELOG.md': `# Changelog\n\n## [${version}] - 2026-12-16\n\n## [4.7.1] - 2026-12-10\n`,
    'docs/design-notebook.md': `# Design notebook\n\n**Version :** ${version}\n`,
    'docs/technical.md': `# Documentation technique\n\n**Version :** ${version} — notes\n`,
    'docs/user-manual.md': `# Manuel utilisateur\n\n**Version :** ${version}\n`,
    'ATTRIBUTION.md': `**Version :** 2.8\n**Dernière mise à jour :** 16 décembre 2026 (v${version})\n`
  };
}

test('compareVersions orders x.y.z by numbers, not as text', () => {
  assert.ok(compareVersions('5.0.0', '4.7.1') > 0);
  assert.ok(compareVersions('4.10.0', '4.9.9') > 0, '4.10.0 is newer than 4.9.9');
  assert.ok(compareVersions('4.7.0', '4.7.1') < 0);
  assert.equal(compareVersions('4.7.1', '4.7.1'), 0);
  assert.ok(Number.isNaN(compareVersions('5.0', '4.7.1')));
  assert.ok(Number.isNaN(compareVersions('5.0.0-beta', '4.7.1')));
});

test('readVersions reads every place, and versionProblems names each one that disagrees', () => {
  const same = releaseFiles();
  const versions = readVersions({ readFile: (file) => same[file] ?? null });
  assert.equal(versions.length, VERSION_SOURCES.length);
  assert.ok(versions.every(({ version }) => version === '5.0.0'), JSON.stringify(versions));
  assert.deepEqual(versionProblems(versions), []);

  const mixed = { ...releaseFiles(), 'src/sw.mjs': "const APP_VERSION = '4.7.1';", 'docs/user-manual.md': '# Manuel\n' };
  const problems = versionProblems(readVersions({ readFile: (file) => mixed[file] ?? null }));
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^src\/sw\.mjs: APP_VERSION of the Service Worker \(cache name\) is 4\.7\.1, package\.json says 5\.0\.0$/);
  assert.match(problems[1], /^docs\/user-manual\.md: user manual « Version » not found$/);

  const noReference = { ...releaseFiles(), 'package.json': '{ "name": "indoor-wayfinder" }' };
  assert.deepEqual(versionProblems(readVersions({ readFile: (file) => noReference[file] ?? null })), ['package.json: no version x.y.z']);
});

test('changelogProblems: the latest entry is x.y.z, dated, not in the future, above the one before', () => {
  const good = '# Changelog\n\n## [5.0.0] - 2026-12-16\n\ntext\n\n## [4.7.1] - 2026-12-10\n';
  assert.deepEqual(changelogEntries(good), [
    { version: '5.0.0', date: '2026-12-16', line: 3 },
    { version: '4.7.1', date: '2026-12-10', line: 7 }
  ]);
  assert.deepEqual(changelogProblems(good, { today: '2026-12-16' }), []);
  assert.match(changelogProblems(good, { today: '2026-12-15' })[0], /^CHANGELOG\.md:3: date 2026-12-16 is after today \(2026-12-15\)$/);
  assert.match(changelogProblems('## [4.7.0] - 2026-12-16\n## [4.7.1] - 2026-12-10\n', { today: '2026-12-16' })[0], /4\.7\.0 is not above the entry before it \(4\.7\.1\)/);
  assert.match(changelogProblems('## [5.0.0] - 2026-12-01\n## [4.7.1] - 2026-12-10\n', { today: '2026-12-16' })[0], /before the entry before it/);
  assert.match(changelogProblems('## [5.0.0] - 2026-02-30\n', { today: '2026-12-16' })[0], /2026-02-30 is not a real YYYY-MM-DD/);
  assert.match(changelogProblems('## [Unreleased]\n', { today: '2026-12-16' })[0], /Unreleased is not x\.y\.z/);
  assert.deepEqual(changelogProblems('# Changelog\n', { today: '2026-12-16' }), ['CHANGELOG.md: no entry « ## [x.y.z] - YYYY-MM-DD »']);
});

test('markdownLinks keeps the links to files, not the web, anchors or code', () => {
  const text = [
    '[Changelog](CHANGELOG.md) · [site](https://example.org) · [top](#top)',
    '![shot](docs/screenshots/a%20b.png "title") · [part](docs/technical.md#5-routage)',
    'Run `[not](a-link.md)` here',
    '```',
    '[inside](a-block.md)',
    '```',
    '[mail](mailto:team@example.org) [board](docs/qr-codes.html?level=2) [`cards`](docs/qr-codes/)'
  ].join('\n');
  assert.deepEqual(markdownLinks(text), [
    { target: 'CHANGELOG.md', line: 1 },
    { target: 'docs/screenshots/a b.png', line: 2 },
    { target: 'docs/technical.md', line: 2 },
    { target: 'docs/qr-codes.html', line: 7 },
    { target: 'docs/qr-codes/', line: 7 }
  ]);
});

test('brokenLinks reads each link from its document’s folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'iw-release-'));
  try {
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'README.md'), '[doc](docs/a.md) [gone](docs/gone.md) [folder](docs/)\n');
    writeFileSync(join(root, 'docs', 'a.md'), '# A\n\n[up](../README.md) [here](a.md) [root](/README.md) [no](b.md)\n');
    assert.deepEqual(listDocuments(root), ['README.md', 'docs/a.md']);
    assert.deepEqual(brokenLinks({ root }), [
      { file: 'README.md', line: 1, target: 'docs/gone.md' },
      { file: 'docs/a.md', line: 3, target: 'b.md' }
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the release: one version everywhere, a right CHANGELOG, every document link to a file that exists', () => {
  const documents = listDocuments();
  for (const file of ['README.md', 'CHANGELOG.md', 'ATTRIBUTION.md', 'docs/technical.md', 'docs/user-manual.md', 'docs/design-notebook.md']) {
    assert.ok(documents.includes(file), `${file} is checked`);
  }
  const { version, problems } = checkRelease();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(problems, []);
});
