// The one place that knows where the sources of a project are. Everything that the site takes
// from a project comes from a checkout of the commit that pins.json names for it.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { ensure, firstOf, stop } from './mistakes.mjs';
import { git } from './processes.mjs';

/** An entry of pins.json. `commit` is the tag's own. `texts` is a later one, if texts of the release were
 * corrected. @typedef {{ repository: string, tag: string, commit: string, texts?: string }} Pin */
/** `checkout` is the commit that the build takes. In a trial, it is not the one in pins.json. `alone` says that
 * it is a commit of a pull request, from which only this section is built. That commit is then `commit` too.
 * @typedef {Pin & { name: string, root: string, checkout: string, trial: boolean, alone?: boolean, local: string|undefined }} Source */
/** What the pages of a project can name. `commit` is the release's own, which a reader checks out.
 * `pinned` is the one that the pages come from, and `files` are its files. `reference` is the address of
 * the project's Rust reference, if the site has one.
 * @typedef {{ name: string, root: string, repository: string, version: string, tag: string, commit: string,
 *   pinned: string, files: Set<string>, reference?: string }} Project */

/** Where the texts of a project stand. Only there can its checkout differ from the release. The tools of
 * the engine's documentation are not in it: the tests run them from the checkout. A project without an
 * entry can only be built at the release itself. @type {Record<string, string|undefined>} */
const textsOf = { engine: 'docs/' };

/** Where the commit of a pull request is built. The pinned checkout stays as it is. @param {string} name */
export const rootAlone = name => `sources/pull-request/${name}`;

/** @param {string} name */
const uncorrected = name => `the texts of ${name} cannot be corrected without a new release`;

const fullCommit = /^[0-9a-f]{40}$/;

/** @param {string} name @param {Partial<Pin>|undefined} pin @returns {Pin} */
export function checkPin(name, pin) {
  const { repository = '', tag = '', commit = '', texts, ...others } = pin ?? {};
  assert(/^[a-z][a-z0-9]*$/.test(name), `pins.json: the name of a project has only small letters and digits, not ${name}`);
  assert(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repository), `pins.json: ${name} needs the address of its repository`);
  assert(/^v\d+\.\d+\.\d+$/.test(tag), `pins.json: ${name} needs a release tag, such as v1.2.3`);
  for (const value of [commit, texts ?? commit]) assert(fullCommit.test(value), `pins.json: ${name} needs a full commit of 40 characters`);
  assert(!texts || textsOf[name], `pins.json: ${uncorrected(name)}`);
  assert(!Object.keys(others).length, `pins.json: ${name} has an unknown field ${Object.keys(others)[0]}`);
  return { repository, tag, commit, ...texts && { texts } };
}

/** The entries of a file like pins.json, which has under 1,000 bytes today. checkPin() looks at each of them.
 * @param {string} file @returns {Record<string, Partial<Pin>|undefined>} */
export function readPins(file) {
  const { size } = statSync(file);
  ensure(size <= 10_000, `${file} has ${size} bytes. At most 10000 are possible`);
  let pins;
  try {
    pins = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    stop([`${file}: ${/** @type {Error} */ (error).message}`]);
  }
  ensure(typeof pins === 'object' && pins !== null && !Array.isArray(pins), `${file} has to be an object with an entry for each project`);
  return pins;
}

const pins = readPins('pins.json');

/** For editing with `npm run dev`, DOCS_SOURCE_ENGINE can name a local checkout of the engine. For a
 * trial build of a correction before it is merged, DOCS_TRIAL_ENGINE can name its commit. section.mjs sets
 * DOCS_SECTION_ENGINE to the commit of a pull request, which it has put into a folder of its own.
 * @param {string} name @returns {Source} */
function source(name) {
  const local = process.env[`DOCS_SOURCE_${name.toUpperCase()}`] || undefined;
  const trial = process.env[`DOCS_TRIAL_${name.toUpperCase()}`] || undefined;
  assert(!trial || fullCommit.test(trial) && !process.env.CI, `DOCS_TRIAL_${name.toUpperCase()} takes a full commit, for a trial on one's own machine and never in CI`);
  const alone = process.env[`DOCS_SECTION_${name.toUpperCase()}`] || undefined;
  assert(!alone || fullCommit.test(alone) && !local && !trial, `DOCS_SECTION_${name.toUpperCase()} takes a full commit, without a trial or a local checkout. Run: node section.mjs ${name} <folder>`);
  const pin = checkPin(name, pins[name]);
  if (alone) return { name, repository: pin.repository, tag: pin.tag, commit: alone, checkout: alone, trial: false, alone: true, local, root: resolve(rootAlone(name)) };
  return { name, ...pin, checkout: trial ?? pin.texts ?? pin.commit, trial: !!trial, alone: false, local, root: resolve(local ?? `sources/${name}`) };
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
export function projectOf({ name, root, repository, tag, commit, checkout, local }) {
  assert(existsSync(join(root, '.git')), `No sources of ${name}. ${local ? `Check DOCS_SOURCE_${name.toUpperCase()}` : 'Run: npm run sources'}`);
  const pinned = local ? git(root, 'rev-parse', 'HEAD') : checkout;
  // For a page that is still being written, a new file counts and a deleted one does not. The build
  // refuses both later.
  const files = git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0')
    .filter(file => file && lstatSync(join(root, file), { throwIfNoEntry: false }));
  return { name, root, repository, tag, version: tag.slice(1), pinned, files: new Set(files),
    commit: local ? pinned : commit };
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

/** Does Git look at every file of a checkout? It can be told to leave some out, with `--assume-unchanged` or
 * `--skip-worktree`. Then it calls a checkout clean although such a file is changed. @param {string} root */
export function requireEveryFile(root) {
  // H stands before a file that Git compares, S before one that it skips, and a small letter before one that it takes for unchanged.
  const left = git(root, 'ls-files', '-v', '-z').split('\0').filter(line => line && !line.startsWith('H ')).map(line => line.slice(2));
  ensure(!left.length, `Git does not look for changes of these files in ${relative('.', root) || 'this repository'}: ${firstOf(left)}. Start from a new clone`);
}

/** The branch of a project that has the corrections of a release. It is protected, so its commits stay. @param {string} tag */
export const branchOf = tag => `site/${tag}`;
/** Where a checkout keeps the state of that branch. @param {string} tag */
export const branchRef = tag => `refs/remotes/origin/${branchOf(tag)}`;

/** Is a commit in the history of another? Git hides the parents of a commit where the fetched history
 * ends, so they are read from the commit itself. @param {string} root @param {string} from @param {string} wanted */
function follows(root, from, wanted) {
  const history = new Set([from]);
  for (const next of history) {
    if (next === wanted) return true;
    let text = '';
    try {
      text = git(root, 'cat-file', 'commit', next);
    } catch { /* It was not fetched, because it is older than the release. */ }
    for (const [, parent] of text.split('\n\n', 1)[0].matchAll(/^parent ([0-9a-f]{40})$/gm)) history.add(parent);
  }
  return false;
}

/** The files that differ between two commits, each with its mode before and after, or nothing where it
 * is not there. A renamed file is one that is gone and one that is new, whatever a developer's settings
 * are. @param {string} root @param {string} from @param {string} to */
export function changesSince(root, from, to) {
  const fields = git(root, 'diff-tree', '-r', '-z', '--raw', from, to).split('\0');
  const changes = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [before, after] = fields[i].slice(1).split(' ').map(mode => mode === '000000' ? undefined : mode);
    changes.push({ path: fields[i + 1], before, after });
  }
  return changes;
}

/** What a later commit cannot have changed since the release, each file with the reason.
 * @param {string} root @param {string} released @param {string} later @param {string} texts */
function forbiddenChanges(root, released, later, texts) {
  /** @type {Record<string, string>} */
  const kinds = { 100755: 'a program', 120000: 'a link', 160000: 'another repository' };
  const problems = [];
  for (const { path, before, after } of changesSince(root, released, later)) {
    if (!path.startsWith(texts)) problems.push(`${path} is not in ${texts}`);
    else if (!after) continue;
    else if (after !== '100644') problems.push(`${path} is ${kinds[after] ?? `of the kind ${after}`}, not a plain file`);
    else if (before && before !== after) problems.push(`${path} was ${kinds[before] ?? `of the kind ${before}`} in the release`);
  }
  return problems;
}

/** The checkout has to be the release, or a later commit that corrects texts and does nothing else.
 * @param {string} root @param {Pick<Source, 'name'|'tag'|'commit'|'checkout'|'trial'>} source */
export function requireRelease(root, { name, tag, commit, checkout, trial }) {
  const released = commitOf(root, `refs/tags/${tag}`);
  assert(released === commit, `pins.json names commit ${commit} for the tag ${tag} of ${name}, but the tag is ${released || 'missing'}`);
  if (checkout === commit) return;
  const texts = textsOf[name];
  const later = `the commit ${checkout} of ${name}`;
  assert(texts, `${later} is not that of the release ${tag}, and ${uncorrected(name)}`);
  assert(follows(root, checkout, commit), `${later} does not come after the release ${tag}`);
  const problems = forbiddenChanges(root, commit, checkout, texts);
  const shown = problems.slice(0, 20);
  if (problems.length > shown.length) shown.push(`and ${problems.length - shown.length} more`);
  if (shown.length) stop(shown, `${later} can only change plain files in ${texts} after the release ${tag}:`);
  // Without the list, the build would take the files that it knows, and check none of them.
  const list = `${texts}site.json`;
  assert(git(root, 'ls-tree', checkout, '--', list), `${later} has no ${list}, which a corrected text needs`);
  // Nothing else keeps a commit: that of a pull request can be gone one day, and the site with it.
  assert(trial || follows(root, commitOf(root, branchRef(tag)), checkout),
    `${later} is not on the branch ${branchOf(tag)}. Merge the correction there first, and name the commit that it has then`);
}

/** @param {Source} source */
export function requirePinned(source) {
  const { name, root, local, checkout, alone } = source;
  assert(!local, `DOCS_SOURCE_${name.toUpperCase()} is only for npm run dev. A production build takes the commit in pins.json.`);
  requireOwnFolder(root);
  requireCleanCheckout(root, checkout);
  // A pull request can change everything, and is no release yet.
  if (!alone) requireRelease(root, source);
}
