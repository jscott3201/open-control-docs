// Fetch each project at the commit that pins.json names: that commit alone, without its history.
// A checkout that is already there is only checked, so a second run needs no network.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { git, requirePinned, requireRelease, sources } from './src/sources.mjs';

/** @param {import('./src/sources.mjs').Source} source */
export function fetchSource(source) {
  const { local, root, repository, tag, commit } = source;
  if (local) return requirePinned(source);
  if (!existsSync(join(root, '.git'))) {
    mkdirSync(root, { recursive: true });
    git(root, 'init', '--quiet', '--initial-branch=unused');
  }
  const head = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: root, encoding: 'utf8' });
  if (head.stdout.trim() !== commit) {
    const release = `refs/tags/${tag}:refs/tags/${tag}`;
    try {
      git(root, 'fetch', '--quiet', '--depth=1', '--no-tags', repository, release, commit);
    } catch (cause) {
      throw Error(`${repository} did not give the tag ${tag} and the commit ${commit} that pins.json names`, { cause });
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
