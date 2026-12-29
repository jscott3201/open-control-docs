// What the built site says at the pin of the engine. The checks that hold for any text are in references.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { assets, chapters, drafts } from '../src/chapters.mjs';
import { base, libraryPin, origin, pinned, section, source, upgradeFrom } from '../src/guide.mjs';
import { keepOldNames } from '../src/moved.mjs';
import { checkManifest, markdown } from '../src/reference.mjs';
import { engine } from '../src/sources.mjs';
import { currentAssets } from './assets.mjs';
import { checkInstall } from './install.mjs';
import { book, libraryBook } from './links.mjs';
import { counted, refuseLostAddresses } from './old-book.mjs';
import { checkProse } from './prose.mjs';
import { built, checkReferences, current, destination, readPages, targets } from './references.mjs';
import { checkStart } from './start.mjs';
import { refuseWithoutVersion } from './versions.mjs';

checkInstall(join('dist', section));
checkProse(join('dist', section));
readPages(($, path, file) => {
  assert(!file.endsWith('/struct.PlannedInputs.html'));
  if (path === 'docs/architecture.html') {
    assert.equal($('.reference img[alt^="Architecture diagram"]').length, 1);
    assert.equal($('.reference img[alt^="Pipeline diagram"]').length, 1);
    assert($('.reference table tr').length > 5);
  }
  if (path === 'docs/authority-claims.html') {
    assert($('.reference code').text().includes('_spec/03 and _spec/07'));
    assert.equal($('a[href*="_spec"]').length, 0);
  }
  if (path === 'docs/host-responsibilities.html') assert($('pre code.language-rust.ignore').length);
  if (path === 'docs/product-contract.html') assert($(`a[href^="${source}"][href*="#L"]`).length);
  if (file === 'index.html') checkStart($);
  if (path === 'explore/library/index.html') {
    const readme = readFileSync(join(engine.root, 'README.md'), 'utf8');
    for (const pin of Object.values(libraryPin)) assert(readme.includes(pin), pin);
    assert($(`a[href*="/blob/${libraryPin.revision}/"]`).length);
    assert($(`a[href$="/tree/${libraryPin.revision}"]`).length);
    assert($('main').text().includes(libraryPin.content));
  }
  if (path === 'explore/scope/index.html') assert($('main').text().includes(`Upgrading from ${upgradeFrom}`));
});

refuseWithoutVersion(readFileSync(join('dist', section, 'explore/scope/index.html'), 'utf8'), readFileSync(join('dist', section, 'api/oce_api/index.html'), 'utf8'), readFileSync('dist/index.html', 'utf8'));

const { documents, links, indexed, redirects, old } = checkReferences();
refuseLostAddresses(targets);
console.log(`The old book: ${counted(old)} have their place; a removed page, a removed heading and a lost name are refused`);
const api = base + 'api/oce_api/';
assert(links.some(([file, href]) => file === `${section}explore/api/index.html` && href === api + 'struct.Engine.html#method.prepare_frame'));
assert.throws(() => destination('index.html', api + 'struct.Engine.html#method.unknown'), /Missing fragment/);
assert.throws(() => destination('index.html', base + 'api/src/oce_api/frame.rs.html#1-999999'), /Missing fragment/);
assert.throws(() => destination('index.html', api + 'struct.PlannedInputs.html'), /Missing destination/);
console.log(`${redirects.size} rustdoc redirects; local symbols, support, source ranges and return links passed`);
assert.throws(() => destination(`${section}docs/architecture.html`, '#missing'), /^Error: Missing fragment from docs\/architecture\.md \(engine\/docs\/architecture\.html\): #missing$/);
const pages = [...new Set(links.map(([file]) => file))];
assert(chapters.every(({ path }) => pages.indexOf(section + path) < pages.indexOf(`${section}print.html`)), 'A mistake in a chapter has to be found there, before the page that prints all of them');
assert.throws(() => destination(`${section}print.html`, 'http://example.org'), /example.org/);
assert.throws(() => destination(`${section}docs/index.html`, source.replace(pinned, 'development') + 'README.md'), /Unpinned/);
assert.throws(() => destination(`${section}docs/index.html`, source + 'README.md', 'docs/index.html'), /Unreviewed/);
const diagram = 'docs/diagrams/pipeline.svg';
/** @param {string} path */
const edited = path => path === diagram ? Buffer.from('<svg><!-- revised --></svg>') : current(path);
currentAssets(assets, edited, edited);
assert.throws(() => currentAssets(assets, edited, built), /Stale asset/);
assert.throws(() => currentAssets(assets.filter(p => p !== diagram), current, built), /Missing legacy asset/);
destination('index.html', origin + base + 'docs/architecture.html?from=test#the-crate-map');
assert.throws(() => destination('index.html', origin + base + 'docs/architecture.html#choose-path'), /Missing fragment/);
assert.throws(() => destination('index.html', base + 'docs/absent.html'), /Missing destination/);
assert.throws(() => destination('index.html', '/docs/architecture.html'), /Outside project/);
// A page that still links to an old address would leave this site and come back.
assert.throws(() => destination(`${section}index.html`, '/open-control-engine/docs/architecture.html'), /Link to the old book/);
assert.throws(() => destination(`${section}index.html`, book), /Link to the old book/);
assert.throws(() => destination(`${section}index.html`, libraryBook), /Link to the library's book/);
assert.throws(() => destination('index.html', `${libraryBook}registry.html`), /Link to the library's book/);
const corpus = [...chapters.map(c => c.file), ...drafts, ...assets];
assert.throws(() => checkManifest([...corpus, 'docs/unreviewed.md']));
assert.throws(() => checkManifest(corpus.slice(1)));
// A heading that replaced one of the old book gets the old name too, unless the page still has that one.
const renamed = { 'docs/a.html': { old: 'new' } };
for (const [html, expected] of [['<h2 id="new">x</h2>', '<span id="old"></span><h2 id="new">x</h2>'], ['<h2 id="old">x</h2>', '<h2 id="old">x</h2>']]) {
  const $ = load(html, null, false);
  keepOldNames($, 'docs/a.html', renamed);
  assert.equal($.html(), expected);
}
assert.throws(() => keepOldNames(load('<h2 id="x">x</h2><p id="new">x</p>'), 'docs/a.html', renamed), /has neither the heading #old nor #new/);
const literal = '[link](../_spec/absent.md) <img src="x"> &amp; {{#include ../README.md}} `|`\r\n\t';
const encoded = Array.from(literal, c => `&#${c.charCodeAt(0)};`).join('');
const sample = markdown(`| Record |\n| --- |\n| <code>${encoded}</code> |\n\n\`[link](../none)\``);
assert.equal(sample('td code').text(), literal);
assert.equal(sample('img,a').length, 0);
assert.equal(markdown('[link](../none)')('a').length, 1);
console.log(`${documents} HTML documents, ${links.length} references, ${indexed.size} searchable; legacy paths, targets, source assets and negative controls passed`);
