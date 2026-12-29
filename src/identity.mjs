import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './processes.mjs';
import { engine, sources } from './sources.mjs';

const manifest = join(engine.root, 'Cargo.toml');
assert(existsSync(manifest), `No sources of the engine. ${engine.local ? 'Check DOCS_SOURCE_ENGINE' : 'Run: npm run sources'}`);
const version = readFileSync(manifest, 'utf8').match(/^\[workspace\.package\]\s+version = "([^"]+)"/m)?.[1];
assert(version, 'Missing engine version');
if (!engine.local && !engine.alone) assert.equal(`v${version}`, engine.tag, 'The tag in pins.json names another version than the sources');
/** The tag that a page names. A pull request is read as the release that it is for. */
const tag = engine.alone ? `v${version}` : engine.tag;

export const edition = {
  version, tag,
  // The release's own commit, or that of the pull request. A local checkout for editing can be anywhere, also on commits without a release.
  revision: engine.local ? git(engine.root, 'rev-parse', 'HEAD') : engine.commit,
  // The later commit that the texts come from, if there is one.
  ...!engine.local && engine.checkout !== engine.commit && { texts: engine.checkout },
  release: `Engine ${version}`,
  checkout: `refs/tags/${tag}`,
  dependency: `tag = "${tag}"`,
};

/** The commit of this repository that builds the site. */
export const builder = git('.', 'rev-parse', 'HEAD');

/** The number of the documentation release that is built. Only the job that makes one sets it. An empty
 * value is a mistake there, and not the same as none. */
export const documentation = process.env.DOCS_RELEASE;
assert(documentation === undefined || /^v[1-9]\d*$/.test(documentation), 'DOCS_RELEASE has to be the number of a documentation release, such as v1');
/** Does a commit from the environment stand in for one of pins.json? */
export const trial = sources.some(source => source.trial);
assert(documentation === undefined || !trial, 'A documentation release cannot be built from a trial');
/** The section that is built alone, from a commit of a pull request. */
export const alone = sources.find(source => source.alone)?.name;
assert(documentation === undefined || !alone, 'A documentation release cannot be built from a pull request');

/** @param {string} commit */
export const short = commit => commit.slice(0, 8);

/** What is said of texts that come from a later commit than the release. @param {string} commit */
export const textsFrom = commit => `Text from commit ${short(commit)}, later than the release`;

/** What a page of a section says at its end, and in print, about the version: that of the project, and the
 * commit of its texts if that is a later one. While someone edits, no commit has the page.
 * @param {Pick<typeof edition, 'release'|'revision'> & { texts?: string }} of @param {boolean} [editing] */
export const statements = ({ release, revision, texts }, editing = false) => [
  editing ? `Local edits based on ${revision}` : `${release} · ${revision}`,
  ...texts ? [textsFrom(texts)] : [],
];

/** What every page says after that: the documentation release. @param {boolean} [editing] */
export const documented = (editing = false) =>
  `Documentation: ${editing ? `local edits based on ${short(builder)}` : documentation ?? `not released · ${short(builder)}`}`;
