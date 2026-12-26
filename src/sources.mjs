// The one place that knows where the sources of a project are. Everything that the site takes
// from a project comes from a checkout of the commit that pins.json names for it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

/** @typedef {{ repository: string, tag: string, commit: string }} Pin */
/** @typedef {Pin & { name: string, root: string, local: string|undefined }} Source */

/** @param {string} root @param {...string} args */
export function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trimEnd();
}

/** @param {string} name @param {Partial<Pin>|undefined} pin @returns {Pin} */
export function checkPin(name, pin) {
  const { repository = '', tag = '', commit = '' } = pin ?? {};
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
export const sources = [engine];

/** @param {string} root @param {string} commit */
export function requireCleanCheckout(root, commit) {
  const where = relative('.', root) || 'this repository';
  const changes = git(root, 'status', '--porcelain=v1', '--untracked-files=all');
  if (changes) throw Error(`A production build needs a clean checkout, and ${where} has changes:\n${changes}`);
  const head = git(root, 'rev-parse', 'HEAD');
  assert.equal(head, commit, `${where} is at ${head}, not at ${commit}`);
}

// The pin has to be the release itself. jscott3201/open-control-engine#1366 will also accept a
// commit that adds only documentation to the tag, and this is where it decides that.
/** @param {string} root @param {Pick<Pin, 'tag'|'commit'>} pin */
export function requireRelease(root, { tag, commit }) {
  const format = '%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end)';
  const released = git(root, 'for-each-ref', `--format=${format}`, `refs/tags/${tag}`);
  assert.equal(released, commit, `pins.json names commit ${commit}, but the tag ${tag} is ${released || 'missing'}`);
}

/** @param {Source} source */
export function requirePinned({ name, root, local, ...pin }) {
  assert(!local, `DOCS_SOURCE_${name.toUpperCase()} is only for npm run dev. A production build takes the commit in pins.json.`);
  requireCleanCheckout(root, pin.commit);
  requireRelease(root, pin);
}
