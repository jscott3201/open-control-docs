// What the build takes from a project is the pinned commit, or nothing. A small repository stands in
// for the project, so that each wrong pin and each changed file can be tried.
import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchSource } from '../fetch-sources.mjs';
import { checkPin, git, requireCleanCheckout, requirePinned } from '../src/sources.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'site-sources-'));
const upstream = join(scratch, 'upstream');
const text = join(scratch, 'checkout/text.md');

/** @param {string} content */
function commit(content) {
  writeFileSync(join(upstream, 'text.md'), content);
  git(upstream, 'add', 'text.md');
  identified('commit', '--quiet', '--message', content);
  return git(upstream, 'rev-parse', 'HEAD');
}

/** @param {string[]} args */
function identified(...args) {
  git(upstream, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args);
}

try {
  git(scratch, 'init', '--quiet', upstream);
  git(upstream, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  commit('before');
  const released = commit('released');
  identified('tag', '--annotate', 'v1.2.3', '--message', 'release');
  const later = commit('later');
  identified('tag', '--annotate', 'v1.2.4', '--message', 'next release');

  const source = { name: 'engine', repository: pathToFileURL(upstream).href, tag: 'v1.2.3', commit: released,
    root: join(scratch, 'checkout'), local: undefined };
  const { root } = source;
  const head = () => git(root, 'rev-parse', 'HEAD');
  fetchSource(source);
  assert.equal(head(), released);
  assert.equal(git(root, 'rev-list', '--count', '--all'), '1', 'Only the pinned commit is fetched');

  assert.throws(() => fetchSource({ ...source, commit: later }), /the tag v1\.2\.3 is/);
  assert.throws(() => fetchSource({ ...source, commit: '0'.repeat(40) }), /did not give the tag v1\.2\.3 and the commit 0{40}/);
  assert.throws(() => fetchSource({ ...source, tag: 'v9.9.9' }), /tag v9\.9\.9 is missing/);
  assert.equal(head(), released, 'A refused pin leaves the checkout alone');
  assert.throws(() => requirePinned({ ...source, commit: later }), /is at .* not at/);
  assert.throws(() => requirePinned({ ...source, local: root }), /DOCS_SOURCE_ENGINE is only for npm run dev/);
  assert.throws(() => fetchSource({ ...source, local: root }), /DOCS_SOURCE_ENGINE is only for npm run dev/);
  console.log('Pins: fetched one commit; refused another commit, an unknown commit, an unknown tag and a local checkout');

  // The rest needs no network: move the project out of the way.
  renameSync(upstream, `${upstream}-away`);
  fetchSource(source);
  const check = () => fetchSource(source);
  writeFileSync(text, 'edited');
  assert.throws(check, /has changes:\n M text\.md/);
  git(root, 'add', 'text.md');
  assert.throws(check, /has changes:\nM {2}text\.md/);
  git(root, 'restore', '--source=HEAD', '--staged', '--worktree', 'text.md');
  check();
  writeFileSync(join(root, 'new.md'), 'untracked');
  assert.throws(check, /has changes:\n\?\? new\.md/);
  rmSync(join(root, 'new.md'));
  assert.throws(() => requireCleanCheckout(root, later), /is at .* not at/);
  git(root, 'update-ref', '-d', 'refs/tags/v1.2.3');
  assert.throws(check, /tag v1\.2\.3 is missing/);
  renameSync(`${upstream}-away`, upstream);
  console.log('Checkout: clean accepted; an edited, a staged and an untracked file, another commit and a missing tag refused');

  // A new pin moves the checkout, but never over someone's edit.
  const next = { ...source, tag: 'v1.2.4', commit: later };
  writeFileSync(text, 'edited');
  assert.throws(() => fetchSource(next), /text\.md/);
  git(root, 'restore', 'text.md');
  fetchSource(next);
  assert.equal(head(), later);
  console.log('A new pin moves a clean checkout and leaves an edited one alone');

  const pin = { repository: 'https://github.com/owner/project', tag: 'v1.2.3', commit: released };
  assert.deepEqual(checkPin('engine', pin), pin);
  assert.throws(() => checkPin('engine', undefined), /engine needs the address/);
  for (const patch of [{ repository: upstream }, { repository: 'https://example.org/owner/project' }, { tag: 'main' },
    { tag: '--upload-pack=x' }, { tag: '1.2.3' }, { commit: released.slice(0, 8) }, { commit: 'main' }, { commit: '' }]) {
    assert.throws(() => checkPin('engine', { ...pin, ...patch }), /pins\.json: engine needs/);
  }
  console.log('Pin syntax: another host, a branch, a short commit and missing values refused');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
