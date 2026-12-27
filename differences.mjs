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
    // The release has no lines of a new file. What was taken out of it since is in its first version.
    const [first] = before ? [released] : git(root, 'rev-list', '--reverse', `${released}..${later}`, '--', path).split('\n');
    const [old, lines, others] = [textAt(first, path), now, other].map(linesOf);
    const added = [...lines].filter(line => !before || !old.has(line));
    const removed = [...old].filter(line => !lines.has(line));
    if (!added.length && !removed.length) return { path, state, missing: ['the same lines as in the release, in another order or number. Compare the file yourself'] };
    return { path, state, missing: [
      ...added.filter(line => !others.has(line)).map(line => `+ ${line}`),
      ...removed.filter(line => others.has(line)).map(line => `- ${line}`),
    ] };
  });
}

/** The list, line by line. @param {Pick<import('./src/sources.mjs').Source, 'root'|'tag'|'commit'|'checkout'>} source
 * @param {string} development @param {Map<string, string>} addresses Where the site shows a file. */
export function listing({ root, tag, commit, checkout }, development, addresses) {
  const found = differences(root, commit, checkout, development);
  const lines = [
    `Texts of ${checkout} that differ from the release ${tag}, compared with development at ${git(root, 'rev-parse', development)}.`,
    '+ is a corrected line that development does not have, and - one that was taken out here and is still there.',
    'The release does not have a new file, so - counts there from the first version of the file after the release.',
  ];
  for (const { path, state, missing } of found) {
    const place = addresses.get(path) ?? (path === listFile ? 'the list of the pages' : state === 'deleted' ? 'no page' : 'not on the site');
    lines.push('', `${logLine(path)} (${state}): ${place}`, ...missing.map(line => `    ${logLine(line)}`));
  }
  const open = found.filter(({ missing }) => missing.length);
  lines.push('', `${found.length} ${found.length === 1 ? 'file differs' : 'files differ'} from the release. `
    + (open.length ? `Development does not have all of ${open.length}:` : 'Development has all of it.'));
  return [...lines, ...open.map(({ path }) => `  ${logLine(path)}`)];
}

if (import.meta.main) {
  const { root, repository, tag, commit, checkout } = engine;
  if (!guide || checkout === commit) {
    console.log(`The texts of the engine are those of the release ${tag}`);
  } else {
    const branch = 'refs/remotes/origin/development';
    git(root, 'fetch', '--quiet', '--depth=1', '--no-tags', repository, `+refs/heads/development:${branch}`);
    const addresses = new Map([...guide.list.addresses].map(([file, address]) => [file, base + address.slice(1)]));
    console.log(listing(engine, branch, addresses).join('\n'));
  }
}
