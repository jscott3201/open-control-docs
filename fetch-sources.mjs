// Fetch each project at the commit that pins.json names. If that is a later commit than the release,
// the history between the two comes with it, and nothing older.
// A checkout that is already there is only checked, so a second run needs no network.
import { existsSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { git, gitOutside } from './src/processes.mjs';
import { commitOf, requireOwnFolder, requirePinned, requireRelease, sources } from './src/sources.mjs';

/** @typedef {import('./src/sources.mjs').Source} Source */

/** Why Git did not fetch the pin. @param {Source} source */
function refusal({ root, repository, tag, commit }) {
  const where = relative('.', root);
  try {
    const here = git(root, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}`);
    const [there] = gitOutside(root, 'ls-remote', repository, `refs/tags/${tag}`).split('\t');
    if (there && there !== here) {
      return `The tag ${tag} was moved: it is ${here} in ${where} and ${there} in ${repository}. `
        + `Git does not overwrite it. Find out why it moved before you delete ${where}.`;
    }
  } catch { /* No such tag here, or no answer from there. */ }
  if (commitOf(root, commit) && commitOf(root, `refs/tags/${tag}`)) {
    return `${repository} gave no history from the tag ${tag} to the commit ${commit} that pins.json names. Is that a later commit?`;
  }
  return `${repository} did not give the tag ${tag} and the commit ${commit} that pins.json names`;
}

/** @param {Source} source */
export function fetchSource(source) {
  const { local, root, repository, tag, commit } = source;
  if (local) return requirePinned(source);
  requireOwnFolder(root);
  if (!existsSync(join(root, '.git'))) {
    mkdirSync(root, { recursive: true });
    gitOutside(root, 'init', '--quiet', '--template=', '--initial-branch=unused');
  }
  try {
    git(root, 'rev-parse', '--git-dir');
  } catch (cause) {
    const where = relative('.', root);
    throw Error(`${where}/.git is damaged. Delete ${where} and run: npm run sources`, { cause });
  }
  if (commitOf(root, 'HEAD') !== commit || !commitOf(root, `refs/tags/${tag}`)) {
    const release = `refs/tags/${tag}:refs/tags/${tag}`;
    try {
      git(root, 'fetch', '--quiet', '--depth=1', '--no-tags', repository, release, commit);
      if (commitOf(root, `refs/tags/${tag}`) !== commit) {
        git(root, 'fetch', '--quiet', '--no-tags', `--shallow-exclude=refs/tags/${tag}`, repository, commit);
      }
    } catch (cause) {
      throw Error(refusal(source), { cause });
    }
    requireRelease(root, source);
    // Git refuses this step if it would overwrite a changed file.
    git(root, 'checkout', '--quiet', '--detach', commit);
  }
  requirePinned(source);
}

if (import.meta.main) {
  for (const source of sources) {
    fetchSource(source);
    console.log(`${source.name}: ${source.tag}, commit ${source.commit}, clean`);
  }
}
