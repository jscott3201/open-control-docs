// Addresses that changed, from docs/moved.json: what the list cannot say, and each kind of entry in a copy of the built
// site, followed in a browser with and without scripts, from the pages at the old book's addresses too.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { load } from 'cheerio';
import { chromium } from 'playwright';
import { base, guide, origin, section, site } from '../src/guide.mjs';
import { unseen } from '../src/mistakes.mjs';
import { fileOf, forward, limits, readEntries, readMoved } from '../src/moved.mjs';
import { checkForwarding, checkout, click, endOf, fetchCommand, oldSite, serveOld, writeForwarding } from './forwarding.mjs';
import { checkOldBook, counted, readPlaces } from './old-book.mjs';

/** @typedef {import('../src/moved.mjs').Entry} Entry */
const name = 'docs/moved.json';
mkdirSync('sources', { recursive: true });
const scratch = mkdtempSync(join('sources', 'test-moved-'));

/** @param {string} kind @param {string} from @param {string} [to] */
const entry = (kind, from, to) => ({ kind, from, ...to && { to }, reason: 'A test' });
const pages = new Map(['/', '/start/one/', '/start/two/', '/docs/a.html', '/docs/index.html'].map(address => [fileOf(address), address]));
const [a, one, two] = ['/docs/a.html', '/start/one/', '/start/two/'];

/** Read a list as the file of a project. @param {string} text */
function fromFile(text) {
  mkdirSync(join(scratch, 'project/docs'), { recursive: true });
  writeFileSync(join(scratch, 'project', name), text);
  return readMoved({ ...guide.project, name: 'sample', root: join(scratch, 'project'), files: new Set([name]) },
    { ...guide.list, chapters: ['docs/a.md'], archive: [], addresses: new Map([['docs/a.md', a], ['docs/one.md', one], ['docs/two.md', two], ['docs/x.svg', '/docs/x.svg']]) });
}

function refusals() {
  /** Every message is one line that names the list, and the entry if there is one. @param {string} title @param {() => unknown} read @param {string} message */
  const refused = (title, read, message) => {
    assert.throws(read, error => {
      const found = /** @type {Error} */ (error).message;
      assert.equal(found, message, title);
      assert.equal(found.search(unseen), -1, title);
      return true;
    }, title);
    if (!title.startsWith('the new address')) console.log(`  ${title}: ${message}`);
  };
  console.log('Refused as a list:');
  const [good, form] = [entry('moved', `${a}#x`, one), 'has to be an address in the section, such as /start/install/ or /docs/architecture.html#the-crate-map'];
  const reason = `needs a "reason", which is one line of at most ${limits.reason} characters`;
  const beyond = 'has a letter beyond A to Z. No entry can name such an address, because a browser writes it in another way than the page has it';
  /** The entry behind a good one. @type {[title: string, entry: any, message: string][]} */
  const single = [
    ['no object', 'x', ': has to be an object'],
    ['a list as entry', [], ': has to be an object'],
    ['nothing', null, ': has to be an object'],
    ['an unknown field', { ...entry('gone', `${a}#y`), note: 1 }, `, ${a}#y: unknown field "note"`],
    ['an unknown kind', entry('redirect', `${a}#y`, one), `, ${a}#y: "kind" has to be one of: renamed, moved, gone`],
    ['a kind that every object has', entry('constructor', `${a}#y`, one), `, ${a}#y: "kind" has to be one of: renamed, moved, gone`],
    ['a kind that is a list', { ...entry('', `${a}#y`, one), kind: ['gone'] }, `, ${a}#y: "kind" has to be one of: renamed, moved, gone`],
    ['no reason', { kind: 'gone', from: `${a}#y` }, `, ${a}#y: ${reason}`],
    ['a reason of two lines', { ...entry('gone', `${a}#y`), reason: 'a\nb' }, `, ${a}#y: ${reason}`],
    ['a reason with a space before it', { ...entry('gone', `${a}#y`), reason: ' x' }, `, ${a}#y: ${reason}`],
    ['a long reason', { ...entry('gone', `${a}#y`), reason: 'x'.repeat(limits.reason + 1) }, `, ${a}#y: ${reason}`],
    ['no old address', { kind: 'gone', reason: 'x' }, `: "from" ${form}`],
    ['an old address that is a number', { kind: 'gone', from: 1, reason: 'x' }, `: "from" ${form}`],
    ['an old address with a command for a log', entry('gone', '/x\n::error::y'), `, /x\\u{a}::error::y: "from" ${form}`],
    ['no new address', entry('moved', `${a}#y`), `, ${a}#y: needs "to"`],
    ['a page that is gone and leads nowhere', entry('gone', '/docs/old.html'), ', /docs/old.html: needs "to", because the whole page is gone'],
    ...['https://evil.example/', '//evil.example/', '/\\evil.example/', 'javascript:alert(1)', 'data:text/html,x', '/../library/', '/docs/../a.html', '/docs/a..b.html', '/./', '/docs/%2e%2e/', '/start/one', '/start/one/?a=b', 'start/one/',
      '/docs/a.svg', '/docs//a.html', `${a}#`, `${a}#"><script>alert(1)</script>`, `${a}#a b`, `${a}#x:~:text=y`, `${a}#%78`, ` ${a}`, `${a}\n`, '/docs/a.html/', '/-a/', `/${'a/'.repeat(limits.path)}`, `${a}#${'x'.repeat(limits.address)}`]
      .map(to => /** @type {[string, any, string]} */ ([`the new address ${JSON.stringify(to.slice(0, 40))}`, entry('moved', `${a}#y`, to), `, ${a}#y: "to" ${form}`])),
    ['an old heading with another letter', entry('gone', `${a}#größe`), `, ${a}#größe: "from" ${beyond}`],
    ['a new heading with another letter', entry('moved', `${a}#y`, `${one}#größe`), `, ${a}#y: "to" ${beyond}`],
    ['another letter as a browser shows it', entry('moved', `${a}#y`, `${one}#gr%C3%B6%C3%9Fe`), `, ${a}#y: "to" ${beyond}`],
    ['a place in the Rust reference', entry('moved', `${a}#y`, '/api/oce_api/index.html'), `, ${a}#y: "to" is below /api/, which belongs to the Rust reference`],
    ['another name on another page', entry('renamed', `${a}#y`, `${one}#y`), `, ${a}#y: a renamed heading has its old and its new name on one page. On another page, it is "moved"`],
    ['a page with another name', entry('renamed', '/docs/old.html', a), ', /docs/old.html: a renamed heading has its old and its new name on one page. On another page, it is "moved"'],
    ['a heading that moved on its page', entry('moved', `${a}#y`, `${a}#z`), `, ${a}#y: what moved stands on another page. With another name on its page, it is "renamed"`],
    ['an old address twice', entry('gone', `${a}#x`), `, ${a}#x: this address is there twice`],
    ['a heading of an unknown page', entry('gone', '/docs/old.html#y'), ', /docs/old.html#y: the section has no page /docs/old.html. If the whole page moved or is gone, it needs an entry without a heading too'],
    ['a page that is still there', entry('moved', one, a), `, ${one}: the section still has this page`],
    ['a page that is still there, written in another way', entry('moved', '/start/one/index.html', a), ', /start/one/index.html: the section still has this page'],
    ['a new page that is not there', entry('moved', `${a}#y`, '/docs/none.html#z'), `, ${a}#y: leads to a page that the section does not have: /docs/none.html`],
    ['itself', entry('renamed', `${a}#y`, `${a}#y`), `, ${a}#y: leads in a loop: ${a}#y → ${a}#y`],
  ];
  console.log(`  ${single.filter(([title]) => title.startsWith('the new address')).map(([title]) => title.slice(16)).join('  ')}: "to" ${form}`);
  for (const [title, value, message] of single) refused(title, () => readEntries([good, value], 'list', pages), `list: entry 2${message}`);
  refused('a chain', () => readEntries([entry('renamed', `${a}#y`, `${a}#x`), good], 'list', pages), `list: entry 1, ${a}#y: leads to ${a}#x, which is forwarded too. Name the place where that ends`);
  refused('a chain to a heading that is gone', () => readEntries([entry('renamed', `${a}#y`, `${a}#z`), entry('gone', `${a}#z`)], 'list', pages), `list: entry 1, ${a}#y: leads to ${a}#z, which is forwarded too. Name the place where that ends`);
  refused('a chain over a page', () => readEntries([entry('moved', `${a}#y`, '/old/#z'), entry('moved', '/old/', one)], 'list', pages), `list: entry 1, ${a}#y: leads to /old/#z, which is forwarded too. Name the place where that ends`);
  refused('a loop', () => readEntries([entry('moved', `${a}#y`, `${one}#y`), entry('moved', `${one}#y`, `${a}#y`)], 'list', pages), `list: entry 1, ${a}#y: leads in a loop: ${a}#y → ${one}#y → ${a}#y`);
  const circle = Array.from({ length: limits.entries }, (_, i) => entry('renamed', `${a}#h${i}`, `${a}#h${(i + 1) % limits.entries}`));
  refused('a long loop', () => readEntries(circle, 'list', pages), `list: entry 1, ${a}#h0: leads in a loop: ${a}#h0 → ${a}#h1 → ${a}#h2 → ${a}#h3 → ${a}#h4 → …`);
  refused('many entries', () => readEntries([...circle, good], 'list', pages), 'list: has 1001 entries. At most 1000 are possible');
  const list = 'has to be a list: [{ "kind": …, "from": …, "to": …, "reason": … }]';
  for (const [title, text, message] of [['an object', '{}', list], ['null', 'null', list], ['a field twice', '[{ "from": "/a/", "from": "/b/" }]', 'the field "from" is there twice'],
    ['a large file', `[]${' '.repeat(limits.bytes)}`, `the file has ${limits.bytes + 2} bytes. At most ${limits.bytes} are possible`]]) {
    refused(`a file: ${title}`, () => fromFile(text), `sample: ${name}: ${message}`);
  }
  assert.throws(() => fromFile('[{'), /^Error: sample: docs\/moved\.json: .*JSON/);
  assert.throws(() => fromFile(`[${'['.repeat(90_000)}`), /^Error: sample: docs\/moved\.json: .*JSON/);
  fromFile('[]');
  rmSync(join(scratch, 'project', name));
  symlinkSync('/etc/hostname', join(scratch, 'project', name));
  assert.throws(() => fromFileAsItIs(), { message: `sample: ${name}: ${name} is a link that does not lead to a file of the project sample` });
  rmSync(join(scratch, 'project', name));
  // Every kind, and an address in the form that the site gives it.
  assert.deepEqual(fromFile(JSON.stringify([entry('renamed', `${a}#x`, `${a}#y`), entry('moved', `${one}#x`, `${a}#x-1`), entry('gone', `${two}#x`), entry('gone', `${two}#y`, one), entry('moved', '/old/', '/print.html'), entry('gone', '/old/#x', `${one}index.html#z`)]))
    .map(({ to }) => to && [to.address, to.id]), [[a, 'y'], [a, 'x-1'], undefined, [one, undefined], ['/print.html', undefined], [one, 'z']]);
}
const fromFileAsItIs = () => readMoved({ ...guide.project, name: 'sample', root: join(scratch, 'project'), files: new Set([name]) }, guide.list);

/** The two entries that the site has for the engine, and what an entry of the engine does to them. */
function ownEntries() {
  const [old, now] = ['the-engine-does-not-check-yet', 'that-are-checked-from-0150'].map(id => `parameter-values-${id}`);
  /** @param {any[]} written */
  const read = written => {
    writeFileSync(join(scratch, 'project', name), JSON.stringify(written));
    return readMoved({ ...guide.project, name: 'engine', root: join(scratch, 'project'), files: new Set([name]) },
      { ...guide.list, chapters: ['docs/host-responsibilities.md'], addresses: new Map([['docs/host-responsibilities.md', hosts]]) })
      .map(({ from, to, own }) => [from.address, from.id, to?.id, own]);
  };
  const print = ['/print.html', old, now, true];
  assert.deepEqual(read([]), [[hosts, old, now, true], print]);
  // The same old address, and the place that the entry of the site leads to.
  assert.deepEqual(read([entry('gone', `${hosts}#${old}`)]), [[hosts, old, undefined, false], print]);
  assert.deepEqual(read([entry('renamed', `${hosts}#${now}`, `${hosts}#newer`)]), [[hosts, now, 'newer', false], print]);
}

const copy = join(scratch, 'dist');
/** @param {string} page @param {($: import('cheerio').CheerioAPI) => void} change */
function edit(page, change) {
  const file = join(copy, section, page);
  const $ = load(readFileSync(file, 'utf8'));
  change($);
  writeFileSync(file, $.html());
}

const [architecture, hosts, evidence, benchmarks] = ['architecture', 'host-responsibilities', 'verification-evidence', 'benchmarks'].map(chapter => `/docs/${chapter}.html`);
const [install, design, library, sequence] = ['/start/install/', '/explore/design/', '/explore/library/', '/start/sequence/'];
/** What moved in the copy: from the old book, and pages and headings that only this site had. */
const planted = [
  entry('renamed', `${architecture}#the-crate-map`, `${architecture}#crates`),
  entry('moved', `${architecture}#embeddability-posture`, `${design}#posture`),
  entry('gone', `${architecture}#durability-is-the-hosts`),
  entry('gone', `${architecture}#determinism-and-the-two-allocation-carve-outs`, `${hosts}#successor`),
  entry('gone', `${architecture}#two-rust-versions-and-they-are-not-the-same-number`, `${architecture}#crates`),
  entry('moved', benchmarks, evidence),
  entry('moved', `${benchmarks}#runs`, `${hosts}#successor`),
  entry('moved', `${install}#check-the-revision`, `${sequence}#revision`),
  entry('gone', library, `${design}#posture`),
  entry('moved', `${library}#a-heading`, `${sequence}#revision`),
];

/** A copy of the site in which the texts moved, before the entries are carried into it. @returns {Entry[]} */
function plant() {
  cpSync('dist', copy, { recursive: true, filter: path => !path.startsWith(join('dist', section, 'api')) });
  /** @param {string} id */
  const heading = id => `<h2 id="${id}">The place ${id}</h2><p>${'A line. '.repeat(400)}</p>`;
  edit(fileOf(architecture), $ => {
    $('[id="the-crate-map"]').attr('id', 'crates');
    for (const { from } of planted.slice(1, 5)) $(`[id="${from.split('#')[1]}"]`).remove();
  });
  const names = load(readFileSync(join(copy, section, fileOf(benchmarks))))('.reference [id], main h1').map((_, e) => e.attribs.id).get();
  edit(fileOf(evidence), $ => { $('.reference').append(names.filter(id => id !== 'runs').map(heading).join('')); });
  for (const page of [benchmarks, library]) rmSync(join(copy, section, fileOf(page)));
  edit(fileOf(hosts), $ => { $('.reference').append(heading('successor')); });
  edit(fileOf(design), $ => { $('.sl-markdown-content').append(heading('posture')); });
  edit(fileOf(install), $ => { $('[id="check-the-revision"]').remove(); });
  edit(fileOf(sequence), $ => { $('.sl-markdown-content').append(heading('revision')); });
  // A character that only stays if it is written as a reference.
  const file = join(copy, section, fileOf(architecture));
  writeFileSync(file, readFileSync(file, 'utf8').replace('</main>', '<p title="a&#13;b"></p></main>'));
  const left = [...guide.list.addresses].filter(([file, address]) => file.endsWith('.md') && ![benchmarks, library].includes(address));
  return readEntries(planted, name, new Map(left.map(([, address]) => [fileOf(address), address])));
}

/** What the pages themselves can refuse. @param {Entry[]} entries */
function refusedPages(entries) {
  /** @param {any} more @param {string} message */
  const refused = (more, message) => {
    const files = [architecture, hosts, design].map(page => join(copy, section, fileOf(page)));
    const before = files.map(file => readFileSync(file));
    const known = new Map([[fileOf(architecture), architecture], [fileOf(design), design]]);
    assert.throws(() => forward(copy, section, [...entries, ...readEntries([more], 'list', known)], { origin, base }), { message: `list: entry 1, ${message}` });
    // Without `deepEqual`, which writes out how two whole pages differ and needs gigabytes for it.
    assert(files.every((file, i) => readFileSync(file).equals(before[i])), 'A refused list changes no page');
    console.log(`  ${message}`);
  };
  console.log('Refused with the pages:');
  refused(entry('moved', `${architecture}#x`, `${design}#missing`), `${architecture}#x: leads to a heading that is not there: ${design}#missing`);
  refused(entry('renamed', `${architecture}#x`, `${architecture}#missing`), `${architecture}#x: leads to a heading that is not there: ${architecture}#missing`);
  // Something else on the page has the name.
  refused(entry('moved', `${architecture}#x`, `${design}#starlight__sidebar`), `${architecture}#x: leads to a heading that is not there: ${design}#starlight__sidebar`);
  // A heading that another entry only adds the old name of.
  refused(entry('moved', `${design}#x`, `${architecture}#mdbook-sidebar`), `${design}#x: leads to a heading that is not there: ${architecture}#mdbook-sidebar`);
  refused(entry('gone', `${architecture}#architecture`), `${architecture}#architecture: the page still has this name, so it needs no entry`);
  // Where a page that is gone would stand, the site has a page, or a file where the page needs a folder.
  refused(entry('moved', hosts, design), `${hosts}: the site has a file at ${hosts}`);
  const picture = '/docs/diagrams/pipeline.svg';
  assert(existsSync(join(copy, section, picture)));
  for (const page of [`${picture}/`, `${picture}/below/old.html`]) refused(entry('moved', page, architecture), `${page}: the site has a file at ${picture}`);
  // An entry of the site itself waits until the old heading is gone.
  const file = join(copy, section, fileOf(architecture));
  const before = readFileSync(file);
  const waiting = readEntries([entry('renamed', `${architecture}#architecture`, `${architecture}#crates`)], 'own', new Map([[fileOf(architecture), architecture]]), true);
  assert.deepEqual(forward(copy, section, waiting, { origin, base }), { pages: 0, headings: 0 });
  assert(readFileSync(file).equals(before), 'An entry that waits changes no page');
}

/** What the browser cannot tell: how the names and the notes stand in the pages. */
function written() {
  const text = readFileSync(join(copy, section, fileOf(architecture)), 'utf8');
  assert(text.includes('title="a&#13;b"') && !text.includes('\r'), 'A reference to a character was lost');
  assert.equal(load(text)('[id="crates"]').prev().attr('id'), 'two-rust-versions-and-they-are-not-the-same-number', 'The old names stand before the heading');
  for (const page of [architecture, install, benchmarks, library]) {
    const $ = load(readFileSync(join(copy, section, fileOf(page)), 'utf8'));
    assert($('.moved').length && !$('.moved:not([data-pagefind-ignore])').length, `${page}: the search would find the note`);
  }
}

/** The old book's list against the copy, with the entries and without one of them. @param {Entry[]} entries */
function oldBook(entries) {
  const places = readPlaces(copy, entries);
  console.log(`The old book, with sections and a page that moved: ${counted(checkOldBook(places, undefined, entries))} have their place`);
  /** @param {string} from */
  const without = from => entries.filter(({ at }) => !at.endsWith(`, ${from}`));
  const lost = 'If it was renamed, moved or removed, docs/moved.json of the project has to say so';
  for (const from of planted.slice(0, 5).map(({ from }) => from)) {
    assert.throws(() => checkOldBook(places, undefined, without(from)), { message: `The old heading ${from.slice(1)} is not on ${section}${from.split('#')[0].slice(1)}. ${lost}` });
  }
  assert.throws(() => checkOldBook(places, undefined, without(`${benchmarks}#runs`)), { message: `The old heading docs/benchmarks.html#runs is not on ${section}docs/benchmarks.html. ${lost}` });
  // If the page leads to a heading, every old heading needs an entry: a browser goes to that one heading from all of them.
  const toHeading = entries.map(one => one.from.address === benchmarks && !one.from.id && one.to ? { ...one, to: { ...one.to, id: 'read-this-first' } } : one);
  assert.equal(endOf('docs/benchmarks.html', 'benchmarks', site, toHeading), `${base}docs/verification-evidence.html#read-this-first`);
  assert.throws(() => checkOldBook(places, undefined, toHeading), { message: `The old heading docs/benchmarks.html#benchmarks is not on ${section}docs/benchmarks.html. ${lost}` });
  // The page in its place has lost a heading that nobody named.
  const names = places.get(`${section}docs/verification-evidence.html`) ?? assert.fail();
  const fewer = new Map([...places, [`${section}docs/verification-evidence.html`, { ...names, headings: new Set([...names.headings].filter(id => id !== 'read-this-first')) }]]);
  assert.throws(() => checkOldBook(fewer, undefined, entries), { message: `The old heading docs/benchmarks.html#read-this-first is not on ${section}docs/benchmarks.html. ${lost}` });
}

/** Serve the copy as GitHub Pages does. */
async function serve() {
  const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://new.invalid');
    if (pathname === '/elsewhere') return void response.setHeader('Content-Type', 'text/html').end('<title>Elsewhere</title><a>go</a>');
    const file = join(copy, pathname.slice(site.length).replace(/(^|\/)$/, '$1index.html'));
    const known = pathname.startsWith(site) && existsSync(file);
    response.statusCode = known ? 200 : 404;
    response.setHeader('Content-Type', (/** @type {Record<string, string>} */ (types))[extname(file)] ?? 'text/html');
    response.end(readFileSync(known ? file : join(copy, '404.html')));
  });
  await new Promise(done => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { from: `http://127.0.0.1:${port}`, stop: () => { server.closeAllConnections(); server.close(); } };
}

/** Where each entry leads, written out: with scripts, and as far as a browser comes without them.
 * @type {[from: string, end: string, plain: string][]} */
const ways = [
  [`${architecture}#the-crate-map`, `${architecture}#the-crate-map`, `${architecture}#the-crate-map`],
  [`${architecture}#embeddability-posture`, `${design}#posture`, `${architecture}#embeddability-posture`],
  [`${architecture}#durability-is-the-hosts`, `${architecture}#durability-is-the-hosts`, `${architecture}#durability-is-the-hosts`],
  [`${architecture}#determinism-and-the-two-allocation-carve-outs`, `${hosts}#successor`, `${architecture}#determinism-and-the-two-allocation-carve-outs`],
  [`${architecture}#two-rust-versions-and-they-are-not-the-same-number`, `${architecture}#two-rust-versions-and-they-are-not-the-same-number`, `${architecture}#two-rust-versions-and-they-are-not-the-same-number`],
  [benchmarks, evidence, evidence],
  [`${benchmarks}#read-this-first`, `${evidence}#read-this-first`, evidence],
  [`${benchmarks}#runs`, `${hosts}#successor`, evidence],
  [`${install}#check-the-revision`, `${sequence}#revision`, `${install}#check-the-revision`],
  [library, `${design}#posture`, `${design}#posture`],
  [`${library}#a-heading`, `${sequence}#revision`, `${design}#posture`],
  // A name that no page knows: the browser stays at the top, on the page or on the one in its place.
  [`${architecture}#nobody`, `${architecture}#nobody`, `${architecture}#nobody`],
  [`${benchmarks}#nobody`, `${evidence}#nobody`, evidence],
  [`${library}#nobody`, `${design}#posture`, `${design}#posture`],
  // Longer and shorter than a name that has an entry.
  [`${architecture}#embeddability-posture-1`, `${architecture}#embeddability-posture-1`, `${architecture}#embeddability-posture-1`],
  [`${architecture}#embeddability`, `${architecture}#embeddability`, `${architecture}#embeddability`],
  [`${benchmarks}#runs-1`, `${evidence}#runs-1`, evidence],
  [`${benchmarks}#run`, `${evidence}#run`, evidence],
];
const unknown = ['nobody', 'embeddability-posture-1', 'embeddability', 'runs-1', 'run'];

/** @param {import('playwright').Browser} browser @param {string} from @param {{ from: string, ran: string[] }} old @param {Entry[]} entries @param {boolean} scripts */
async function followAll(browser, from, old, entries, scripts) {
  const context = await browser.newContext({ javaScriptEnabled: scripts, viewport: { width: 1000, height: 700 } });
  const page = await context.newPage();
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const start = from + base.slice(0, -1);
  /** @param {string} wanted */
  const arrived = async wanted => {
    await page.waitForURL(start + wanted, { waitUntil: 'load' });
    // A moment for a page that would send the reader on once more.
    await page.waitForTimeout(100);
    assert.equal(page.url(), start + wanted);
  };
  for (const [address, end, plain] of ways) {
    await click(page, from, start + address);
    await arrived(scripts ? end : plain);
    const id = new URL(page.url()).hash.slice(1);
    const y = await page.evaluate(() => scrollY);
    if (!id || unknown.includes(id) || id.startsWith('durability')) assert.equal(y, 0, `${address} leads to the top`);
    else if (new URL(page.url()).pathname !== `${base.slice(0, -1)}${address.split('#')[0]}` || ['the-crate-map', 'two-rust-versions-and-they-are-not-the-same-number'].includes(id)) {
      const target = page.locator(`[id="${['the-crate-map', 'two-rust-versions-and-they-are-not-the-same-number'].includes(id) ? 'crates' : id}"]`);
      const box = await target.boundingBox();
      assert(y > 0 && box && box.y >= 0 && box.y < 700, `${address}: the heading stands in the window: ${JSON.stringify(box)}, ${y}`);
    }
    // Without scripts, the page says where the section is now, and only there.
    const seen = await page.locator('.moved').filter({ visible: true }).allTextContents();
    const told = !scripts && ways.some(([way, to, stays]) => way === address && stays === address && to !== address);
    assert.equal(seen.length, Number(told), `${address}: ${seen}`);
    if (told) {
      const { kind } = planted.find(({ from: way }) => way === address) ?? assert.fail(address);
      assert.equal(seen[0], `${kind === 'gone' ? 'This section was removed. Read instead: ' : 'This section has moved: '}The place ${end.split('#')[1]}`);
      await page.locator('.moved:target a').click();
      await arrived(end);
    }
    await page.goto(`${from}/elsewhere`);
  }
  if (scripts) {
    // The way back does not lead forward again, also from a link on the page itself.
    await click(page, from, `${start}${architecture}#embeddability-posture`);
    await arrived(`${design}#posture`);
    await page.goBack();
    assert.equal(page.url(), `${from}/elsewhere`);
    await page.goto(start + architecture);
    await page.evaluate(() => { location.hash = 'embeddability-posture'; });
    await arrived(`${design}#posture`);
    await page.goBack();
    await arrived(architecture);
    // Two ways to bring a script, and an address, in the fragment. The page compares it and does nothing else with it.
    for (const fragment of [`"><img src=x onerror="fetch('${old.from}/ran?image')">`, `javascript:fetch('${old.from}/ran?link')`, '//evil.example/', '%', '%E0%A4%A']) {
      for (const path of [architecture, benchmarks]) {
        await click(page, from, `${start}${path}#${fragment}`);
        await page.waitForURL(url => url.origin === from && url.pathname === base.slice(0, -1) + (path === benchmarks ? evidence : path));
      }
    }
    assert.deepEqual(old.ran, [], 'A script in the address was run');
    assert.deepEqual(errors, []);
  }
  // From the old book: its pages are fixed, and lead to the places above.
  for (const [address, end, plain] of ways.filter(([way]) => way.startsWith('/docs/') && !unknown.includes(way.split('#')[1]))) {
    const [path, id] = address.slice(1).split('#');
    // Without scripts, the old page has no fragment to hand on.
    const wanted = scripts ? end : plain.split('#')[0];
    if (scripts) assert.equal(endOf(path, id, from + site, entries), start + end);
    await click(page, old.from, old.from + oldSite + address.slice(1));
    await arrived(wanted);
    // So it cannot say either where the section is now.
    if (!scripts) assert.equal(await page.locator('.moved').filter({ visible: true }).count(), 0);
  }
  await context.close();
  console.log(`${scripts ? 'With' : 'Without'} scripts: ${ways.length} addresses of this site, and those of the old book among them, lead to the right ${scripts ? 'heading' : 'page'}`);
}

try {
  refusals();
  ownEntries();
  const entries = plant();
  refusedPages(entries);
  assert.deepEqual(forward(copy, section, entries, { origin, base }), { pages: 2, headings: 8 });
  written();
  oldBook(entries);
  fetchCommand();
  const server = await serve();
  mkdirSync(join(checkout, 'target'), { recursive: true });
  const folder = mkdtempSync(join(checkout, 'target/moved-'));
  const old = await serveOld(folder);
  try {
    writeForwarding(server.from + site, folder);
    checkForwarding(folder, server.from + site, readPlaces(copy, entries), entries);
    const browser = await chromium.launch();
    try {
      await Promise.all([true, false].map(scripts => followAll(browser, server.from, old, entries, scripts)));
    } finally {
      await browser.close();
    }
  } finally {
    old.stop();
    server.stop();
    rmSync(folder, { recursive: true });
  }
} finally {
  rmSync(scratch, { recursive: true });
}
