// Fetch each project at the commit that pins.json names. If that is a later one than the release, its
// history since then comes with it, and that of the branch for corrections.
// A checkout that is already there is only checked, so a second run needs no network.
import { existsSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { git, gitOutside } from './src/processes.mjs';
import { branchOf, branchRef, commitOf, requireOwnFolder, requirePinned, requireRelease, sources } from './src/sources.mjs';

/** @typedef {import('./src/sources.mjs').Source} Source */

/** Why Git did not fetch the pin. @param {Source} source */
function refusal({ root, repository, tag, checkout, trial }) {
  const where = relative('.', root);
  try {
    const here = git(root, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}`);
    const [there] = gitOutside(root, 'ls-remote', repository, `refs/tags/${tag}`).split('\t');
    if (there && there !== here) {
      return `The tag ${tag} was moved: it is ${here} in ${where} and ${there} in ${repository}. `
        + `Git does not overwrite it. Find out why it moved before you delete ${where}.`;
    }
    if (commitOf(root, checkout)) {
      return `${repository} gave no history from the tag ${tag} to the commit ${checkout}. `
        + `That has to be a later one${trial ? '' : `, on the branch ${branchOf(tag)}`}`;
    }
  } catch { /* No such tag here, or no answer from there. */ }
  return `${repository} did not give the tag ${tag} and the commit ${checkout}`;
}

/** Is everything here that the check of a pin needs? @param {Source} source */
function hasRelease(source) {
  try {
    requireRelease(source.root, source);
    return true;
  } catch {
    return false;
  }
}

/** @param {Source} source */
export function fetchSource(source) {
  const { local, alone, root, repository, tag, commit, checkout, trial } = source;
  // section.mjs has put the commit of a pull request there.
  if (local || alone) return requirePinned(source);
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
  if (commitOf(root, 'HEAD') !== checkout || !hasRelease(source)) {
    const release = `refs/tags/${tag}:refs/tags/${tag}`;
    try {
      git(root, 'fetch', '--quiet', '--depth=1', '--no-tags', repository, release, checkout);
      if (checkout !== commit) {
        const branch = trial ? [] : [`+refs/heads/${branchOf(tag)}:${branchRef(tag)}`];
        git(root, 'fetch', '--quiet', '--no-tags', `--shallow-exclude=refs/tags/${tag}`, repository, checkout, ...branch);
      }
    } catch (cause) {
      throw Error(refusal(source), { cause });
    }
    requireRelease(root, source);
    // Git refuses this step if it would overwrite a changed file.
    git(root, 'checkout', '--quiet', '--detach', checkout);
  }
  requirePinned(source);
}

if (import.meta.main) {
  for (const source of sources) {
    fetchSource(source);
    const { name, tag, commit, checkout, trial, alone } = source;
    if (alone) console.log(`${name}: commit ${commit} of a pull request, clean. Only this section is built`);
    else console.log(`${name}: ${tag}, commit ${commit}, ${trial ? `TRIAL of the texts of ${checkout}, ` : checkout === commit ? '' : `texts of ${checkout}, `}clean`);
  }
}
