// The one place that knows where the sources of a project are. Everything that the site takes
// from a project comes from a checkout of the commit that pins.json names for it.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { git } from './processes.mjs';

/** @typedef {{ repository: string, tag: string, commit: string }} Pin */
/** @typedef {Pin & { name: string, root: string, local: string|undefined }} Source */
/** What the pages of a project can name. `commit` is the release's own, which a reader checks out.
 * `pinned` is the one that the pages come from, and `files` are its files.
 * @typedef {{ name: string, root: string, repository: string, version: string, tag: string, commit: string,
 *   pinned: string, files: Set<string> }} Project */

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

// The pin has to be the release itself. jscott3201/open-control-engine#1366 will also accept a
// commit that adds only documentation to the tag, and this is where it decides that.
/** @param {string} root @param {Pick<Pin, 'tag'|'commit'>} pin */
export function requireRelease(root, { tag, commit }) {
  const released = commitOf(root, `refs/tags/${tag}`);
  assert.equal(released, commit, `pins.json names commit ${commit}, but the tag ${tag} is ${released || 'missing'}`);
}

/** @param {Source} source */
export function requirePinned({ name, root, local, ...pin }) {
  assert(!local, `DOCS_SOURCE_${name.toUpperCase()} is only for npm run dev. A production build takes the commit in pins.json.`);
  requireOwnFolder(root);
  requireCleanCheckout(root, pin.commit);
  requireRelease(root, pin);
}
