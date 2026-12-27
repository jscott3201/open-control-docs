// The one place that knows where the sources of a project are. Everything that the site takes
// from a project comes from a checkout of the commit that pins.json names for it.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { stop } from './mistakes.mjs';
import { git } from './processes.mjs';

/** @typedef {{ repository: string, tag: string, commit: string }} Pin */
/** @typedef {Pin & { name: string, root: string, local: string|undefined }} Source */
/** What the pages of a project can name. `commit` is the release's own, which a reader checks out.
 * `pinned` is the one that the pages come from, and `files` are its files. `reference` is the address of
 * the project's Rust reference, if the site has one.
 * @typedef {{ name: string, root: string, repository: string, version: string, tag: string, commit: string,
 *   pinned: string, files: Set<string>, reference?: string }} Project */

/** @param {string} name @param {Partial<Pin>|undefined} pin @returns {Pin} */
export function checkPin(name, pin) {
  const { repository = '', tag = '', commit = '' } = pin ?? {};
  assert(/^[a-z][a-z0-9]*$/.test(name), `pins.json: the name of a project has only small letters and digits, not ${name}`);
  assert(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repository), `pins.json: ${name} needs the address of its repository`);
  assert(/^v\d+\.\d+\.\d+$/.test(tag), `pins.json: ${name} needs a release tag, such as v1.2.3`);
  assert(/^[0-9a-f]{40}$/.test(commit), `pins.json: ${name} needs a full commit of 40 characters`);
  return { repository, tag, commit };
}

const pins = JSON.parse(readFileSync('pins.json', 'utf8'));

/** For editing with `npm run dev`, DOCS_SOURCE_ENGINE can name a local checkout of the engine.
 * @param {string} name @returns {Source} */
function source(name) {
  const local = process.env[`DOCS_SOURCE_${name.toUpperCase()}`] || undefined;
  return { name, ...checkPin(name, pins[name]), local, root: resolve(local ?? `sources/${name}`) };
}

export const engine = source('engine');
// A project without a section here gives only the names that pages of another project use, such as
// {{library.tag}}.
export const sources = [engine, ...Object.keys(pins).filter(name => name !== 'engine').map(source)];

// The fetch and the build write into the checkout. Through a link they would change someone's clone.
/** @param {string} root */
export function requireOwnFolder(root) {
  for (const path of [dirname(root), root, join(root, '.git')]) {
    const found = lstatSync(path, { throwIfNoEntry: false });
    assert(!found || found.isDirectory(), `${relative('.', path)} has to be a folder of its own, not a link or a file. Move it away and run: npm run sources`);
  }
}

/** The commit that a name stands for, or nothing. @param {string} root @param {string} name */
export function commitOf(root, name) {
  try {
    return git(root, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`);
  } catch {
    return '';
  }
}

/** Read what the pages can name from a checkout. @param {Source} source @returns {Project} */
export function projectOf({ name, root, repository, tag, commit, local }) {
  assert(existsSync(join(root, '.git')), `No sources of ${name}. ${local ? `Check DOCS_SOURCE_${name.toUpperCase()}` : 'Run: npm run sources'}`);
  const pinned = local ? git(root, 'rev-parse', 'HEAD') : commit;
  // For a page that is still being written, a new file counts and a deleted one does not. The build
  // refuses both later.
  const files = git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0')
    .filter(file => file && lstatSync(join(root, file), { throwIfNoEntry: false }));
  return { name, root, repository, tag, version: tag.slice(1), pinned, files: new Set(files),
    commit: local ? pinned : commitOf(root, `refs/tags/${tag}`) };
}

// Only the .gitignore at the root can excuse a file, because every checkout has the same one. A
// list of the developer's own, or a .gitignore further down, would hide a page that is built here
// and missing everywhere else.
/** @param {string} root @param {string} commit */
export function requireCleanCheckout(root, commit) {
  const where = relative('.', root) || 'this repository';
  const changes = [
    git(root, 'status', '--porcelain=v1', '--untracked-files=no'),
    git(root, 'ls-files', '--others', '--exclude-from=.gitignore').replace(/^(?=.)/gm, '?? '),
  ].filter(Boolean).join('\n');
  if (changes) throw Error(`A production build needs a clean checkout, and ${where} has changes:\n${changes}`);
  const head = git(root, 'rev-parse', 'HEAD');
  assert.equal(head, commit, `${where} is at ${head}, not at ${commit}`);
}

/** Where the texts of a project stand. Only there can a pinned commit differ from its release. The tools
 * of the engine's documentation are not in it: this build runs them from the pinned commit. A project
 * without an entry is pinned at the release itself. @type {Record<string, string|undefined>} */
const textsOf = { engine: 'docs/' };

/** Did a commit come after the release? Git hides the parents of a commit where the fetched history
 * ends, so they are read from the commit itself. @param {string} root @param {string} commit @param {string} released */
function follows(root, commit, released) {
  const history = new Set([commit]);
  for (const next of history) {
    if (next === released) return true;
    let text = '';
    try {
      text = git(root, 'cat-file', 'commit', next);
    } catch { /* It was not fetched, because it is older than the release. */ }
    for (const [, parent] of text.split('\n\n', 1)[0].matchAll(/^parent ([0-9a-f]{40})$/gm)) history.add(parent);
  }
  return false;
}

/** Files that a pinned commit cannot have changed since the release, each with the reason.
 * @param {string} root @param {string} released @param {string} commit @param {string} texts */
function forbiddenChanges(root, released, commit, texts) {
  /** @type {Record<string, string>} */
  const kinds = { 100755: 'a program', 120000: 'a link', 160000: 'another repository' };
  // For each file, this command names the mode before and after, and 000000 where there is none. A
  // renamed file is one that is gone and one that is new, whatever a developer's settings are.
  const changes = git(root, 'diff-tree', '-r', '-z', '--raw', released, commit).split('\0');
  const problems = [];
  for (let i = 0; i + 1 < changes.length; i += 2) {
    const [before, after] = changes[i].slice(1).split(' ');
    const path = changes[i + 1];
    if (!path.startsWith(texts)) problems.push(`${path} is not in ${texts}`);
    else if (after !== '000000' && after !== '100644') problems.push(`${path} is ${kinds[after] ?? `of the kind ${after}`}, not a plain file`);
    else if (after !== '000000' && before !== '000000' && before !== after) problems.push(`${path} was ${kinds[before] ?? `of the kind ${before}`} in the release`);
  }
  return problems;
}

/** The pin has to be the release, or a later commit that changes texts and nothing else.
 * @param {string} root @param {Pick<Source, 'name'|'tag'|'commit'>} source */
export function requireRelease(root, { name, tag, commit }) {
  const released = commitOf(root, `refs/tags/${tag}`);
  if (released === commit) return;
  const texts = textsOf[name];
  const pin = `pins.json names commit ${commit} of ${name}`;
  assert(released, `${pin}, but the tag ${tag} is missing`);
  assert(texts, `${pin}, but the tag ${tag} is ${released}`);
  assert(follows(root, commit, released), `${pin}, which is no later commit of the tag ${tag}`);
  const problems = forbiddenChanges(root, released, commit, texts);
  if (!problems.length) return;
  const shown = problems.slice(0, 20);
  if (problems.length > shown.length) shown.push(`and ${problems.length - shown.length} more`);
  stop(shown, `${pin}. After the release ${tag}, a commit can only change plain files in ${texts}:`);
}

/** @param {Source} source */
export function requirePinned(source) {
  const { name, root, local, commit } = source;
  assert(!local, `DOCS_SOURCE_${name.toUpperCase()} is only for npm run dev. A production build takes the commit in pins.json.`);
  requireOwnFolder(root);
  requireCleanCheckout(root, commit);
  requireRelease(root, source);
}
