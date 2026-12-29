// Projects with cases that the real pins do not have today, and small sites built from them with the parts
// of the real one.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build } from 'astro';
import { load } from 'cheerio';
import { versionTable } from '../src/releases.mjs';

export const scratch = mkdtempSync(join(tmpdir(), 'site-sections-'));
// Astro finds its packages from the folder of a site, so this one stands in a folder that Git ignores.
mkdirSync('sources', { recursive: true });
export const siteRoot = mkdtempSync(join('sources', 'test-sections-'));
process.once('exit', () => {
  for (const folder of [scratch, siteRoot]) rmSync(folder, { recursive: true, force: true });
});

/** @param {string} path @param {string} content */
export function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

export const [a, b, c] = ['a', 'b', 'c'].map(digit => digit.repeat(40));
export const index = 'registry.json';
export const ontologyPins = 'routines/ontology/ontology-pins.json';
export const oco = { repository: 'jscott3201/open-control-ontology', release: 'v0.1.0', commit: c };
const good = { ENGINE_PIN: `${a}\n`, [index]: JSON.stringify({ bundles: [], engine_version: '1.2.3', schema: 'x' }), [ontologyPins]: JSON.stringify({ brick: { release: 'v9.9.9' }, oco }) };
let count = 0;
/** A library with these files. @param {Record<string, string|undefined>} files @returns {import('../src/sources.mjs').Project} */
export function library(files) {
  const root = join(scratch, `library-${++count}`);
  const all = Object.entries({ ...good, ...files }).filter(([, content]) => content !== undefined);
  for (const [file, content] of all) write(join(root, file), /** @type {string} */ (content));
  return { name: 'library', root, repository: 'https://github.com/owner/library', tag: 'v0.4.1', version: '0.4.1', commit: b, pinned: b, files: new Set(all.map(([file]) => file)) };
}
/** An engine whose texts come from the release, or from a later commit.
 * @param {string} version @param {string} commit @param {string} [texts] @returns {import('../src/sources.mjs').Project} */
export const engine = (version, commit, texts = commit) => ({ name: 'engine', root: scratch, repository: 'https://github.com/owner/engine', tag: `v${version}`, version, commit, pinned: texts, files: new Set() });

/** The rows for a site with this engine, and with a library that names Engine 1.2.3 at the commit `a`.
 * @param {Parameters<typeof engine>} of */
export const rows = (...of) => versionTable(new Map([['engine', engine(...of)], ['library', library({})]]), [{ title: 'Open Control Engine', base: '/docs/engine/' }]);

/** The table of a site whose library names another version of the engine, as src/Versions.astro writes it. */
export async function otherEngine() {
  const root = join(siteRoot, 'other');
  write(join(root, 'src/pages/index.astro'), `---
import Versions from '../../../../../src/Versions.astro';
---
<Versions rows={${JSON.stringify(rows('1.3.0', b))}} />
`);
  await build({ root, configFile: false, logLevel: 'error' });
  const table = load(readFileSync(join(root, 'dist/index.html'), 'utf8'))('.versions');
  assert.equal(table.find('.differs strong').text(), 'Another version than on this site, which has Engine 1.3.0.');
  return table.prop('outerHTML') ?? assert.fail('The fixture has no table');
}
