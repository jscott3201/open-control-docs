import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './processes.mjs';
import { engine } from './sources.mjs';

const manifest = join(engine.root, 'Cargo.toml');
assert(existsSync(manifest), `No sources of the engine. ${engine.local ? 'Check DOCS_SOURCE_ENGINE' : 'Run: npm run sources'}`);
const version = readFileSync(manifest, 'utf8').match(/^\[workspace\.package\]\s+version = "([^"]+)"/m)?.[1];
assert(version, 'Missing engine version');
if (!engine.local) assert.equal(`v${version}`, engine.tag, 'The tag in pins.json names another version than the sources');

export const edition = {
  version, tag: engine.tag,
  // A local checkout for editing can be anywhere, also on commits without a release.
  revision: engine.local ? git(engine.root, 'rev-parse', 'HEAD') : engine.checkout,
  release: `Engine ${version}`,
  checkout: `refs/tags/${engine.tag}`,
  dependency: `tag = "${engine.tag}"`,
};
