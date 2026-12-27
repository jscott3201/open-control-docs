// List each text that was corrected since the release, with its page and with what the branch
// development does not have of it. docs/how-the-site-is-built.md says how to read the list.
import { base, guide } from './src/guide.mjs';
import { listFile } from './src/list.mjs';
import { logLine } from './src/mistakes.mjs';
import { git } from './src/processes.mjs';
import { changesSince, engine } from './src/sources.mjs';

/** A changed file. `missing` says what development lacks: nothing, a sentence, or lines that start with + or -.
 * @typedef {{ path: string, state: 'new'|'changed'|'deleted', missing: string[] }} Difference */

/** @param {string} text */
const linesOf = text => new Set(text.split('\n').map(line => line.trim()).filter(Boolean));

/** @param {string} root @param {string} released @param {string} later @param {string} development @returns {Difference[]} */
export function differences(root, released, later, development) {
  const there = new Set(git(root, 'ls-tree', '-r', '-z', '--name-only', development).split('\0'));
  /** @param {string} commit @param {string} path */
  const textAt = (commit, path) => git(root, 'cat-file', 'blob', `${commit}:${path}`);
  return changesSince(root, released, later).map(({ path, before, after }) => {
    if (!after) return { path, state: 'deleted', missing: there.has(path) ? ['development still has this file'] : [] };
    const state = before ? 'changed' : 'new';
    if (!there.has(path)) return { path, state, missing: ['development does not have this file'] };
    const [now, other] = [textAt(later, path), textAt(development, path)];
    if (now === other) return { path, state, missing: [] };
    const [old, lines, others] = [before ? textAt(released, path) : '', now, other].map(linesOf);
    const added = [...lines].filter(line => !old.has(line));
    const removed = [...old].filter(line => !lines.has(line));
    if (!added.length && !removed.length) return { path, state, missing: ['the same lines as in the release, in another order or number. Compare the file yourself'] };
    return { path, state, missing: [
      ...added.filter(line => !others.has(line)).map(line => `+ ${line}`),
      ...removed.filter(line => others.has(line)).map(line => `- ${line}`),
    ] };
  });
}

if (import.meta.main) {
  const { root, repository, tag, commit, checkout } = engine;
  if (!guide || checkout === commit) {
    console.log(`The texts of the engine are those of the release ${tag}`);
  } else {
    const branch = 'refs/remotes/origin/development';
    git(root, 'fetch', '--quiet', '--depth=1', '--no-tags', repository, `+refs/heads/development:${branch}`);
    const found = differences(root, commit, checkout, branch);
    console.log(`Texts of ${checkout} that differ from the release ${tag}, compared with development at ${git(root, 'rev-parse', branch)}.`);
    console.log('+ is a corrected line that development does not have, and - one that was taken out here and is still there.');
    for (const { path, state, missing } of found) {
      const address = guide.list.addresses.get(path);
      const place = address ? base + address.slice(1) : path === listFile ? 'the list of the pages' : state === 'deleted' ? 'no page' : 'not on the site';
      console.log(`\n${logLine(path)} (${state}): ${place}`);
      for (const line of missing) console.log(`    ${logLine(line)}`);
    }
    const open = found.filter(({ missing }) => missing.length);
    console.log(`\n${found.length} files differ from the release. Development does not have all of ${open.length} of them${open.length ? ':' : ''}`);
    for (const { path } of open) console.log(`  ${logLine(path)}`);
  }
}
