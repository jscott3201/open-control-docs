import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** @param {string} cwd @param {...string} args */
function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

const revision = git('..', 'rev-parse', 'HEAD');
const tree = git('..', 'rev-parse', 'HEAD^{tree}');
const version = readFileSync('../Cargo.toml', 'utf8').match(/^\[workspace\.package\]\s+version = "([^"]+)"/m)?.[1];
assert(version && /^[a-f0-9]{40}$/.test(revision), 'Missing source identity');
export const edition = {
  revision, tree, version,
  release: 'Unreleased',
  checkout: revision,
  dependency: `rev = "${revision}"`,
};
