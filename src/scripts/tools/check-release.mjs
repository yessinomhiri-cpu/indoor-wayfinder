/**
 * ==========================================================================
 * Module       : tools/check-release.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Checks a release before it is committed (Node only):
 *                  - one version everywhere: package.json (the reference),
 *                    APP_VERSION of the app, of the Service Worker (it names
 *                    the offline cache), of the diagnostic and of the phone
 *                    page (its HTML and its script, compared by
 *                    app/fresh-page.mjs), the README
 *                    badge, the latest CHANGELOG entry, the « Version » line
 *                    of the design notebook, of the technical documentation
 *                    and of the user manual, and the last update of
 *                    ATTRIBUTION.md (the evaluation asks for it each sprint);
 *                  - the latest CHANGELOG entry: x.y.z, a real date that is
 *                    not in the future, above the entry before it;
 *                  - the links of the documents (README, CHANGELOG,
 *                    ATTRIBUTION, every .md of docs/) to files of the
 *                    repository: each file exists.
 *                Used by the tests (tests/release.test.mjs) and by
 *                `npm run check-release`, which prints each problem and
 *                exits with 1 when there is any.
 * ==========================================================================
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localToday } from './check-headers.mjs';

/** The repository's root: package.json, README.md, docs/, src/. */
export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** A release version: x.y.z, numbers only. */
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** The « Version » line that opens a document of docs/. */
const DOC_VERSION = /^\*\*Version :\*\*\s*(\d+\.\d+\.\d+)/m;

/** The documents always checked, besides every .md of docs/. */
const ROOT_DOCUMENTS = Object.freeze(['README.md', 'CHANGELOG.md', 'ATTRIBUTION.md']);

/**
 * Where the version is written and how to read it. The first place,
 * package.json, is the reference the others must give.
 */
export const VERSION_SOURCES = Object.freeze([
  { file: 'package.json', label: 'package.json « version »', pattern: /"version"\s*:\s*"([^"]+)"/ },
  { file: 'src/scripts/app/app.mjs', label: 'APP_VERSION of the app', pattern: /\bconst APP_VERSION = '([^']+)'/ },
  { file: 'src/sw.mjs', label: 'APP_VERSION of the Service Worker (cache name)', pattern: /\bconst APP_VERSION = '([^']+)'/ },
  { file: 'src/scripts/diagnostic/diagnostic.mjs', label: 'APP_VERSION of the diagnostic', pattern: /\bconst APP_VERSION = '([^']+)'/ },
  { file: 'src/phone.html', label: 'data-version of the phone page', pattern: /<html[^>]*\bdata-version="([^"]+)"/ },
  { file: 'src/scripts/xr/phone-companion.mjs', label: 'APP_VERSION of the phone page', pattern: /\bconst APP_VERSION = '([^']+)'/ },
  { file: 'README.md', label: 'README badge', pattern: /\[\*\*Live demo\*\*\]\([^)]*\)\s*·\s*`v([^`]+)`/ },
  { file: 'CHANGELOG.md', label: 'latest CHANGELOG entry', pattern: /^## \[([^\]]+)\]/m },
  { file: 'docs/design-notebook.md', label: 'design notebook « Version »', pattern: DOC_VERSION },
  { file: 'docs/technical.md', label: 'technical documentation « Version »', pattern: DOC_VERSION },
  { file: 'docs/user-manual.md', label: 'user manual « Version »', pattern: DOC_VERSION },
  { file: 'ATTRIBUTION.md', label: 'ATTRIBUTION.md « Dernière mise à jour »', pattern: /^\*\*Dernière mise à jour :\*\*[^\n]*\(v(\d+\.\d+\.\d+)\)/m }
]);

/** @returns {string|null} The text of a file of the repository, null when it is missing. */
function readText(root, file) {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

/**
 * compareVersions
 * ---------------
 * @param {string} a – x.y.z
 * @param {string} b – x.y.z
 * @returns {number} Below 0 when a is older than b, 0 when they are the
 *          same, above 0 when a is newer; NaN when one is not x.y.z.
 *          Numbers, not text: 4.10.0 is newer than 4.9.9.
 */
export function compareVersions(a, b) {
  const left = SEMVER.exec(a ?? '');
  const right = SEMVER.exec(b ?? '');
  if (!left || !right) return NaN;
  for (let part = 1; part <= 3; part++) {
    const difference = Number(left[part]) - Number(right[part]);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * readVersions
 * ------------
 * @param {Object} [options]
 * @param {string} [options.root=REPO_ROOT]
 * @param {Function} [options.readFile] – (file relative to the root) →
 *        its text, or null when it is missing.
 * @returns {Array<{file:string, label:string, version:(string|null)}>}
 *          One line per place of VERSION_SOURCES, in the same order;
 *          version is null when the place gives none.
 */
export function readVersions({ root = REPO_ROOT, readFile = (file) => readText(root, file) } = {}) {
  return VERSION_SOURCES.map(({ file, label, pattern }) => {
    const text = readFile(file);
    const match = text === null || text === undefined ? null : pattern.exec(text);
    return { file, label, version: match ? match[1] : null };
  });
}

/**
 * versionProblems
 * ---------------
 * @param {Array<{file:string, label:string, version:(string|null)}>} versions
 *        – readVersions(), the reference first.
 * @returns {string[]} The reference without a version x.y.z, then each
 *          place that gives no version or another one.
 */
export function versionProblems(versions) {
  const [reference, ...others] = versions;
  if (!reference || !SEMVER.test(reference.version ?? '')) {
    return [`${reference?.file ?? 'package.json'}: no version x.y.z`];
  }
  const problems = [];
  for (const { file, label, version } of others) {
    if (version === null) problems.push(`${file}: ${label} not found`);
    else if (version !== reference.version) problems.push(`${file}: ${label} is ${version}, package.json says ${reference.version}`);
  }
  return problems;
}

/**
 * changelogEntries
 * ----------------
 * @param {string} text – CHANGELOG.md.
 * @returns {Array<{version:string, date:(string|null), line:number}>} The
 *          entries « ## [x.y.z] - YYYY-MM-DD » as written (newest first),
 *          with their line number.
 */
export function changelogEntries(text) {
  const entries = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const match = /^## \[([^\]]+)\](?:\s*-\s*(\S+))?/.exec(line);
    if (match) entries.push({ version: match[1], date: match[2] ?? null, line: index + 1 });
  });
  return entries;
}

/** @returns {boolean} True for a date YYYY-MM-DD of the calendar (no 30 February). */
function isRealDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * changelogProblems
 * -----------------
 * @param {string} text – CHANGELOG.md.
 * @param {Object} [options]
 * @param {string} [options.today=localToday()] – Latest date allowed.
 * @returns {string[]} What is wrong with the latest entry: no entry, a
 *          version that is not x.y.z, a date that is not real or is in the
 *          future, a version not above the entry before it, a date before it.
 */
export function changelogProblems(text, { today = localToday() } = {}) {
  const [latest, previous] = changelogEntries(text);
  if (!latest) return ['CHANGELOG.md: no entry « ## [x.y.z] - YYYY-MM-DD »'];
  const where = `CHANGELOG.md:${latest.line}`;
  const problems = [];
  if (!SEMVER.test(latest.version)) problems.push(`${where}: version ${latest.version} is not x.y.z`);
  if (!isRealDate(latest.date)) problems.push(`${where}: date ${latest.date ?? '(none)'} is not a real YYYY-MM-DD`);
  else if (latest.date > today) problems.push(`${where}: date ${latest.date} is after today (${today})`);
  if (previous) {
    if (!(compareVersions(latest.version, previous.version) > 0)) {
      problems.push(`${where}: ${latest.version} is not above the entry before it (${previous.version})`);
    }
    if (isRealDate(latest.date) && isRealDate(previous.date) && latest.date < previous.date) {
      problems.push(`${where}: dated ${latest.date}, before the entry before it (${previous.date})`);
    }
  }
  return problems;
}

/** @returns {string} A link target with its %xx decoded (kept as written when it is not valid). */
function decodeTarget(target) {
  try {
    return decodeURI(target);
  } catch {
    return target;
  }
}

/**
 * markdownLinks
 * -------------
 * @param {string} text – A Markdown document.
 * @returns {Array<{target:string, line:number}>} Its links to files of the
 *          repository – [text](target) and ![image](target) – without the
 *          web and mail links (any « scheme: »), the anchors of the same
 *          page, and what is code (``` blocks, `spans`). The « #part » and
 *          « ?query » of a target are dropped, %20 is decoded.
 */
export function markdownLinks(text) {
  const links = [];
  let inFence = false;
  text.split(/\r?\n/).forEach((raw, index) => {
    if (/^\s*```/.test(raw)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const line = raw.replace(/`[^`]*`/g, '');
    for (const match of line.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const target = match[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue;
      const path = decodeTarget(target.replace(/[?#].*$/, ''));
      if (path) links.push({ target: path, line: index + 1 });
    }
  });
  return links;
}

/**
 * listDocuments
 * -------------
 * @param {string} [root=REPO_ROOT]
 * @returns {string[]} README.md, CHANGELOG.md and ATTRIBUTION.md, then
 *          every .md under docs/, relative to the root, '/' separated.
 */
export function listDocuments(root = REPO_ROOT) {
  const files = ROOT_DOCUMENTS.filter((file) => existsSync(join(root, file)));
  const walk = (folder) => {
    for (const name of readdirSync(join(root, folder)).sort()) {
      const path = `${folder}/${name}`;
      if (statSync(join(root, path)).isDirectory()) walk(path);
      else if (name.endsWith('.md')) files.push(path);
    }
  };
  if (existsSync(join(root, 'docs'))) walk('docs');
  return files;
}

/**
 * brokenLinks
 * -----------
 * @param {Object} [options]
 * @param {string} [options.root=REPO_ROOT]
 * @param {string[]} [options.files=listDocuments(root)] – Documents to read.
 * @returns {Array<{file:string, line:number, target:string}>} The links
 *          whose file or folder does not exist. A target is read from its
 *          document's folder; one starting with « / » from the root.
 */
export function brokenLinks({ root = REPO_ROOT, files = listDocuments(root) } = {}) {
  const broken = [];
  for (const file of files) {
    for (const { target, line } of markdownLinks(readFileSync(join(root, file), 'utf8'))) {
      const path = target.startsWith('/') ? join(root, target) : join(root, dirname(file), target);
      if (!existsSync(path)) broken.push({ file, line, target });
    }
  }
  return broken;
}

/**
 * checkRelease
 * ------------
 * @param {Object} [options]
 * @param {string} [options.root=REPO_ROOT]
 * @param {string} [options.today=localToday()]
 * @returns {{version:(string|null), problems:string[]}} The version of
 *          package.json and every problem of the versions, the CHANGELOG
 *          and the document links.
 */
export function checkRelease({ root = REPO_ROOT, today = localToday() } = {}) {
  const versions = readVersions({ root });
  const problems = versionProblems(versions);
  const changelog = readText(root, 'CHANGELOG.md');
  if (changelog !== null) problems.push(...changelogProblems(changelog, { today }));
  for (const { file, line, target } of brokenLinks({ root })) {
    problems.push(`${file}:${line}: link to a missing file: ${target}`);
  }
  return { version: versions[0].version, problems };
}

// Command line: npm run check-release
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { version, problems } = checkRelease();
  for (const problem of problems) console.log(problem);
  console.log(problems.length
    ? `${problems.length} release problem(s)`
    : `Release ${version}: one version everywhere, CHANGELOG and document links all right`);
  process.exitCode = problems.length ? 1 : 0;
}
