// The sections of a site and the table of versions, with cases that the real pins do not have today: a
// second section, and a library that names another version of the engine. A small site is built from them
// with the parts of the real one.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import starlight from '@astrojs/starlight';
import { build } from 'astro';
import { load } from 'cheerio';
import { columns, enter } from '../src/columns.mjs';
import { unseen } from '../src/mistakes.mjs';
import { namedBy, versionTable } from '../src/releases.mjs';
import { cellsOf } from './start.mjs';
import { printedOutside } from './versions.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'site-sections-'));
// Astro finds its packages from the folder of a site, so this one stands in a folder that Git ignores.
mkdirSync('sources', { recursive: true });
const siteRoot = mkdtempSync(join('sources', 'test-sections-'));

/** @param {string} path @param {string} content */
function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

const [a, b, c] = ['a', 'b', 'c'].map(digit => digit.repeat(40));
const index = 'registry.json';
const ontologyPins = 'routines/ontology/ontology-pins.json';
const oco = { repository: 'jscott3201/open-control-ontology', release: 'v0.1.0', commit: c };
const good = { ENGINE_PIN: `${a}\n`, [index]: JSON.stringify({ bundles: [], engine_version: '1.2.3', schema: 'x' }), [ontologyPins]: JSON.stringify({ brick: { release: 'v9.9.9' }, oco }) };
let count = 0;
/** A library with these files. @param {Record<string, string|undefined>} files @returns {import('../src/sources.mjs').Project} */
function library(files) {
  const root = join(scratch, `library-${++count}`);
  const all = Object.entries({ ...good, ...files }).filter(([, content]) => content !== undefined);
  for (const [file, content] of all) write(join(root, file), /** @type {string} */ (content));
  return { name: 'library', root, repository: 'https://github.com/owner/library', tag: 'v0.4.1', version: '0.4.1', commit: b, pinned: b, files: new Set(all.map(([file]) => file)) };
}
/** @param {string} version @param {string} commit @returns {import('../src/sources.mjs').Project} */
const engine = (version, commit) => ({ name: 'engine', root: scratch, repository: 'https://github.com/owner/engine', tag: `v${version}`, version, commit, pinned: commit, files: new Set() });

function refusals() {
  assert.deepEqual(namedBy(library({})), { engine: { version: '1.2.3', commit: a }, ontology: { version: '0.1.0', commit: c } });
  /** @param {object} patch */
  const ontology = patch => ({ [ontologyPins]: JSON.stringify({ oco: { ...oco, ...patch } }) });
  /** @type {[name: string, files: Record<string, string|undefined>, message: RegExp][]} */
  const cases = [
    ['no pin of the engine', { ENGINE_PIN: undefined }, /^library: ENGINE_PIN: the project library has no file ENGINE_PIN$/],
    ['a branch', { ENGINE_PIN: 'development\n' }, /^library: ENGINE_PIN: commit does not have the form/],
    ['a short commit', { ENGINE_PIN: a.slice(1) }, /^library: ENGINE_PIN: commit/],
    ['two commits', { ENGINE_PIN: `${a}\n${b}\n` }, /^library: ENGINE_PIN: commit/],
    ['a large pin', { ENGINE_PIN: a.repeat(3) }, /^library: ENGINE_PIN: the file has 120 bytes\. At most 100 are possible$/],
    ['no index', { [index]: undefined }, /^library: registry\.json: the project library has no file/],
    ['a damaged index', { [index]: '{ "engine_version": "1.2.3"' }, /^library: registry\.json: .*JSON/],
    ['no JSON, with a command for a log', { [index]: '{ x\n::error::y' }, /^library: registry\.json: .*JSON/],
    ['an index that is no object', { [index]: 'null' }, /^library: registry\.json: engine_version does not have the form/],
    ['a list', { [index]: '["1.2.3"]' }, /engine_version does not/],
    ['no version', { [index]: '{}' }, /engine_version does not/],
    ['a version of a rule only', { [index]: '{ "bundles": [{ "engine_version": "1.2.3" }] }' }, /engine_version does not/],
    ['a version that is a number', { [index]: '{ "engine_version": 1.2 }' }, /engine_version does not/],
    ['HTML in place of a version', { [index]: '{ "engine_version": "<script>alert(1)</script>" }' }, /engine_version does not/],
    ['a version with more behind it', { [index]: '{ "engine_version": "1.2.3\\n" }' }, /engine_version does not/],
    ['two versions', { [index]: '{ "engine_version": "1.2.3", "engine_version": "1.2.4" }' }, /the field "engine_version" is there twice/],
    ['a large index', { [index]: ' '.repeat(5_000_001) }, /^library: registry\.json: the file has 5000001 bytes\. At most 5000000 are possible$/],
    ['no pins of the ontology', { [ontologyPins]: undefined }, /^library: routines\/ontology\/ontology-pins\.json: the project library has no file/],
    ['damaged pins', { [ontologyPins]: '{' }, /^library: routines\/ontology\/ontology-pins\.json: .*JSON/],
    ['an entry that is gone', { [ontologyPins]: '{}' }, /ontology-pins\.json: oco\.repository does not have the form/],
    ['another ontology', ontology({ repository: 'owner/ontology' }), /oco\.repository does not/],
    ['no release', ontology({ release: undefined }), /oco\.release does not/],
    ['a branch as release', ontology({ release: 'main' }), /oco\.release does not/],
    ['an address as commit', ontology({ commit: `../../${c}` }), /oco\.commit does not/],
    ['large pins', { [ontologyPins]: ' '.repeat(100_001) }, /^library: routines\/ontology\/ontology-pins\.json: the file has 100001 bytes/],
  ];
  for (const [name, files, message] of cases) {
    assert.throws(() => namedBy(library(files)), error => {
      assert.match(/** @type {Error} */ (error).message, message, name);
      assert.equal(/** @type {Error} */ (error).message.search(unseen), -1, name);
      return true;
    }, name);
  }
  const outside = library({});
  write(join(scratch, 'secret'), a);
  rmSync(join(outside.root, 'ENGINE_PIN'));
  symlinkSync('../secret', join(outside.root, 'ENGINE_PIN'));
  assert.throws(() => namedBy(outside), /ENGINE_PIN is a link that does not lead to a file of the project library$/);
  writeFileSync(join(outside.root, index), Buffer.from([0x22, 0xff, 0x22]));
  rmSync(join(outside.root, 'ENGINE_PIN'));
  writeFileSync(join(outside.root, 'ENGINE_PIN'), a);
  assert.throws(() => namedBy(outside), /^Error: library: registry\.json: /);
  assert.throws(() => versionTable(new Map([['other', engine('1.2.3', a)]]), []), { message: 'pins.json: the start page does not know the project other' });
  console.log(`What a library names of other projects: ${cases.length + 3} files and a project without a place on the start page refused, each by name`);
}

/** The rows for a site whose engine has this version and commit. @param {string} version @param {string} commit */
const rows = (version, commit) => versionTable(new Map([['engine', engine(version, commit)], ['library', library({})]]), [{ title: 'Open Control Engine', base: '/docs/engine/' }]);

/** Two sections, each with a column, a version and pages of its own. */
const sections = ['Engine', 'Library'].map(name => {
  const folder = name.toLowerCase();
  const base = `/docs/${folder}/`;
  return { name, title: `Open Control ${name}`, label: `${name} 1.2.3`, base, about: `${base}explore/scope/`,
    links: [{ text: `${name} home`, href: base }], statements: [`${name} 1.2.3 · ${a}`],
    sidebar: [{ label: `${name} 1.2.3`, items: [{ label: `${name} one`, slug: `${folder}/one` }] }, { label: 'More', items: [{ label: `${name} two`, slug: `${folder}/two` }] }] };
});

async function site() {
  const source = '../../../src';
  write(join(siteRoot, 'src/content.config.mjs'), `import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
export const collections = { docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }) };
`);
  write(join(siteRoot, 'src/route.mjs'), `import { enter, sectionAt } from '${source}/columns.mjs';
const sections = ${JSON.stringify(sections)}.map(section => ({ ...section, statements: () => section.statements }));
export const onRequest = ({ url, locals }) => {
  locals.section = sectionAt(sections, url.pathname);
  enter(locals.starlightRoute, locals.section);
};
`);
  /** @type {Record<string, import('../src/releases.mjs').Row[]>} */
  const tables = { other: rows('1.3.0', b), version: rows('1.2.3', b), release: rows('1.2.3', a),
    // No value of a pin can have this form. If one had, it would still be text.
    hostile: rows('1.3.0', b).map(row => ({ ...row, title: '<img src=x onerror=alert(1)>', names: row.names.map(name => ({ ...name, note: '</td><script>alert(1)</script>' })) })) };
  for (const [name, table] of Object.entries(tables)) {
    write(join(siteRoot, `src/pages/${name}.astro`), `---
import StarlightPage from '@astrojs/starlight/components/StarlightPage.astro';
import Versions from '../${source}/Versions.astro';
---
<StarlightPage frontmatter={{ title: 'Versions' }}><Versions rows={${JSON.stringify(table)}} /></StarlightPage>
`);
  }
  for (const page of ['404', 'index', 'engine/one', 'engine/two', 'library/one', 'library/two', 'engines']) {
    write(join(siteRoot, `src/content/docs/${page}.md`), `---\ntitle: Page ${page}\n---\nText\n`);
  }
  /** @param {string} name */
  const component = name => fileURLToPath(new URL(`../src/${name}.astro`, import.meta.url));
  await build({ root: siteRoot, configFile: false, logLevel: 'error', site: 'https://docs.example', base: '/docs/', trailingSlash: 'always',
    integrations: [starlight({ title: 'All', pagefind: false, sidebar: columns(sections.map(section => ({ ...section, statements: () => section.statements }))), routeMiddleware: './src/route.mjs',
      components: { Banner: component('Banner'), Footer: component('Footer') } })] });
}

/** @param {string} path */
const built = path => load(readFileSync(join(siteRoot, 'dist', path, 'index.html'), 'utf8'));

function checkSections() {
  for (const { name, title, base } of sections) {
    const folder = name.toLowerCase();
    for (const [page, before, after] of [['one', undefined, 'two'], ['two', 'one', undefined]]) {
      const $ = built(`${folder}/${page}`);
      assert.deepEqual($('nav.sidebar .group-label').map((_, e) => $(e).text().trim()).get(), [`${name} 1.2.3`, 'More'], `${folder}/${page}`);
      assert.deepEqual($('nav.sidebar .top-level a').map((_, e) => e.attribs.href).get(), [`${base}one/`, `${base}two/`], `${folder}/${page}`);
      assert.equal($('nav.sidebar a[aria-current=page]').attr('href'), `${base}${page}/`);
      // The page behind the last one of a section is not the first one of the next.
      for (const [rel, neighbour] of [['prev', before], ['next', after]]) {
        assert.equal($(`.pagination-links a[rel=${rel}]`).attr('href'), neighbour && `${base}${neighbour}/`, `${folder}/${page} ${rel}`);
      }
      assert.equal($('.site-title').text().trim(), title);
      assert.equal($('.site-title').attr('href'), base);
      assert.equal($('head title').text(), `Page ${folder}/${page} | Open Control ${name} 1.2.3`);
      assert.equal($('[data-pagefind-filter]').attr('data-pagefind-filter'), `Section:${name}`);
      assert.equal($('.print-identity').text().trim(), `${name} 1.2.3 · ${a} · ${printedOutside}`);
      assert.deepEqual($('.guide-end > a').map((_, e) => $(e).text()).get(), [`${name} home`, 'All projects', `${name} 1.2.3 · ${a}`]);
      assert.equal($('.guide-end > span').text(), printedOutside);
    }
  }
  // Outside of a section, also at an address that only starts like one, a page has none of these.
  for (const page of ['', 'engines', 'other']) {
    const $ = built(page);
    assert.equal($('nav.sidebar, .pagination-links a, [data-pagefind-filter]').length, 0, page);
    assert.equal($('.site-title').text().trim(), 'All');
    assert.equal($('.print-identity').text().trim(), printedOutside);
    assert.equal($('.guide-end > span').text(), printedOutside);
  }
  const route = /** @type {any} */ ({ sidebar: [{ type: 'group', label: 'Engine', entries: [] }], pagination: {}, head: [] });
  assert.throws(() => enter(route, { ...sections[1], statements: () => [] }), { message: 'The left column has no group for the section Library' });
  console.log('Two sections: each page has the column, the neighbours, the name, the version and the filter of its own section, and a page outside has none');
}

function checkVersionTables() {
  const made = `0.4.1 · commit ${b.slice(0, 8)} Made with Engine 1.2.3 · commit ${a.slice(0, 8)}. `;
  const ontology = ` Made with Ontology 0.1.0 · commit ${c.slice(0, 8)}`;
  for (const [page, note, differs] of /** @type {const} */ ([
    ['other', 'Another version than on this site, which has Engine 1.3.0.', 1],
    ['version', `The same version as on this site, but not the commit of its release, ${b.slice(0, 8)}.`, 0],
    ['release', 'The same release as on this site.', 0],
  ])) {
    const $ = built(page);
    const cells = cellsOf($);
    assert.equal(cells[1][1], made + note + ontology, page);
    assert.equal($('.versions .differs strong').length, differs, page);
    if (differs) console.log(`A library with another engine than the site: "${cells[1].join(' | ')}"`);
  }
  assert.deepEqual(cellsOf(built('other')).map(([title, , documentation]) => [title, documentation]),
    [['Open Control Engine', 'On this site'], ['Open Control Library', 'Its book, not yet on this site'], ['Open Control Ontology', 'Its repository']]);
  const $ = built('hostile');
  assert.equal($('.versions :is(img, script)').length, 0);
  assert.equal(cellsOf($)[0][0], '<img src=x onerror=alert(1)>');
  assert(cellsOf($)[1][1].includes('</td><script>alert(1)</script>'));
}

try {
  refusals();
  await site();
  checkSections();
  checkVersionTables();
} finally {
  rmSync(scratch, { recursive: true, force: true });
  rmSync(siteRoot, { recursive: true, force: true });
}
