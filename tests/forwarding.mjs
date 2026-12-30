// The pages that stand at the old addresses of the engine's book and forward to this site. The engine writes and will
// publish them, so they come from its command here, with the address of the built site that this test serves.
//
//   node tests/forwarding.mjs                       the test that npm test runs
//   node tests/forwarding.mjs <folder> <address>    look through a folder of such pages for that address of the site
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base, moved, repository, section, site } from '../src/guide.mjs';
import { ensure } from '../src/mistakes.mjs';
import { git, gitOutside, toolEnvironment } from '../src/processes.mjs';
import { commitOf, requireCleanCheckout, requireOwnFolder } from '../src/sources.mjs';
import { address } from './links.mjs';
import { book, checkOldBook, counted, keptFiles, placeNow, placeOf, readPlaces } from './old-book.mjs';

/** The commit of the engine that has scripts/docs/forward_book.py. It has to be one on the engine's `development`:
 * nothing keeps the commit of a branch once that is merged. It is no release: the pages belong to the last old book and
 * to no later version, so this moves only when the command changes. */
const command = '454be052b364f12ba6b25a7fbc33c05adbbaf04b';
export const checkout = 'sources/forwarding';
export const oldSite = '/open-control-engine/';

/** The new address of an old page. The site has one for its start, without index.html. @param {string} path @param {string} to */
const newAddress = (path, to) => to + address(path === 'index.html' ? '' : path).slice(site.length);

/** Where a reader of an old address ends: at its page and heading, or where an entry of docs/moved.json leads from there.
 * An entry on the same page changes no address. @param {string} path @param {string|undefined} id @param {string} to
 * @param {readonly import('./old-book.mjs').Entry[]} entries */
export function endOf(path, id, to, entries) {
  const page = placeOf(path).slice(section.length);
  const now = placeNow(page, id, entries);
  if (!placeOf(path).startsWith(section) || now.page === page) return newAddress(path, to) + (id ? `#${id}` : '');
  return `${to}${section}${now.page.replace(/(^|\/)index\.html$/, now.page.startsWith('docs/') ? '$&' : '$1')}${now.id ? `#${now.id}` : ''}`;
}

/** Let the engine's command write the pages for an address of the site. @param {string} to @param {string} folder */
export const writeForwarding = (to, folder) =>
  execFileSync('python3', [join(checkout, 'scripts/docs/forward_book.py'), '--site', to, '--output', folder], { stdio: 'inherit', env: toolEnvironment() });

/** The engine at the commit with the command, and the release whose files the pages stand beside. */
export function fetchCommand() {
  requireOwnFolder(checkout);
  if (!existsSync(join(checkout, '.git'))) {
    mkdirSync(checkout, { recursive: true });
    gitOutside(checkout, 'init', '--quiet', '--template=', '--initial-branch=unused');
  }
  if (commitOf(checkout, 'HEAD') !== command || !commitOf(checkout, book.release)) {
    git(checkout, 'fetch', '--quiet', '--depth=1', '--no-tags', repository, command, book.release);
    git(checkout, 'checkout', '--quiet', '--detach', command);
  }
  requireCleanCheckout(checkout, command);
}

/** The whole page at an old address, as it was reviewed. The engine's scripts/docs/test_forward_book.py has a copy of its
 * own, so a change there needs the same change here. @param {string} target */
const reviewedPage = target => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>The documentation has moved</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<link rel="canonical" href="${target}">
<script>
const target = new URL(document.querySelector('link[rel=canonical]').href);
target.hash = location.hash;
location.replace(target);
</script>
<noscript><meta http-equiv="refresh" content="0; url=${target}"></noscript>
</head>
<body>
<h1>The documentation has moved</h1>
<p>This page is now at <a href="${target}">${target}</a>.</p>
</body>
</html>
`;

/** Is a page the reviewed one, to the last byte? The message shows the first line that is not.
 * @param {Buffer} content @param {string} path @param {string} right */
function requireReviewed(content, path, right) {
  const reviewed = reviewedPage(right);
  if (content.equals(Buffer.from(reviewed))) return;
  const [found, wanted] = [content.toString('latin1'), reviewed].map(text => text.split('\n'));
  const line = found.findIndex((text, i) => text !== wanted[i]);
  const at = line < 0 ? found.length : line;
  ensure(false, `The page at the old address ${path} is not the reviewed one for ${right}. Line ${at + 1} is: ${found[at] ?? 'missing'}`);
}

/** Look through the pages without a browser: each old address has the reviewed page for its new one, that page is on the
 * site, each file is the one that the book had, and nothing else is there. @param {string} folder
 * @param {string} to The address of this site. @param {ReadonlyMap<string, import('./old-book.mjs').Names>} places
 * @param {readonly import('./old-book.mjs').Entry[]} [changes] */
export function checkForwarding(folder, to, places, changes = moved) {
  ensure(URL.canParse(to) && to === new URL(to).origin + site, `The address of the site has to be a host and then ${site}: ${to}`);
  const entries = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory());
  for (const entry of entries) ensure(entry.isFile(), `${entry.name} is a link or no file at all`);
  const there = new Set(entries.map(entry => join(entry.parentPath, entry.name).slice(join(folder, '/').length)));
  const pages = Object.keys(book.pages).filter(Boolean);
  const files = keptFiles(book);
  for (const path of pages) ensure(there.has(path), `The old address ${path} has no page that forwards it`);
  for (const [path] of files) ensure(there.has(path), `The old address ${path} has lost its file`);
  const expected = new Set([...pages, ...files.map(([path]) => path)]);
  for (const path of there) ensure(expected.has(path), `The old book had no address ${path}`);
  for (const path of pages) {
    const right = newAddress(path, to);
    requireReviewed(readFileSync(join(folder, path)), path, right);
    const place = places.get(placeOf(path));
    ensure(place, `The old address ${path} leads to no page: the site has no ${placeOf(path)}`);
    // Both pages have to name the same address as the right one. If the page is gone from there, the new one is the right one.
    const now = changes.find(({ from }) => !from.id && section + from.page === placeOf(path))?.to;
    ensure(place.canonical && new URL(place.canonical).pathname === (now ? base + now.address.slice(1) : new URL(right).pathname), `The old address ${path} names ${right} as the right one, and that page itself names ${place.canonical}`);
  }
  for (const [path, digest] of files) {
    ensure(createHash('sha256').update(readFileSync(join(folder, path))).digest('hex') === digest, `${path} is not the file that the old book had`);
  }
  return { pages: pages.length, files: files.length };
}

/** Do something with a copy of the pages in which one thing is changed.
 * @template T @param {string} folder @param {(copy: string) => void} change @param {(copy: string) => T} use @returns {Promise<Awaited<T>>} */
async function withChanged(folder, change, use) {
  const copy = mkdtempSync(join(checkout, 'target/changed-'));
  try {
    cpSync(folder, copy, { recursive: true });
    change(copy);
    return await use(copy);
  } finally {
    rmSync(copy, { recursive: true });
  }
}

/** Change one thing, and expect that the check without a browser sees it.
 * @param {string} folder @param {string} to @param {ReadonlyMap<string, import('./old-book.mjs').Names>} places */
async function refuseWrongPages(folder, to, places) {
  const path = 'docs/architecture.html';
  const drawing = 'docs/diagrams/pipeline.svg';
  const good = readFileSync(join(folder, path), 'utf8');
  /** @param {string|RegExp} message */
  const saying = message => typeof message === 'string' ? { message } : message;
  /** @param {(copy: string) => void} change @param {string|RegExp} message @param {typeof places} [found] */
  const refused = (change, message, found = places) => withChanged(folder, change, copy => {
    assert.throws(() => checkForwarding(copy, to, found), saying(message));
  });
  /** @param {string} name @param {string|Buffer} content */
  const writing = (name, content) => (/** @type {string} */ copy) => writeFileSync(join(copy, name), content);
  /** @param {string} name */
  const removing = name => (/** @type {string} */ copy) => rmSync(join(copy, name));
  /** A page with one other text, and the line that the message shows. @param {string} from @param {string} into @param {number} line */
  const changed = async (from, into, line) => {
    const content = good.replaceAll(from, () => into);
    assert.notEqual(content, good, from);
    await refused(writing(path, content), `The page at the old address ${path} is not the reviewed one for ${right}. Line ${line} is: ${content.split('\n')[line - 1]}`);
  };
  const right = newAddress(path, to);
  // A wrong target, which is a page of the site: in all places at once, and in one of them alone.
  const wrong = newAddress('docs/benchmarks.html', to);
  await changed(right, wrong, 8);
  await changed(`content="0; url=${right}"`, `content="0; url=${wrong}"`, 14);
  await changed(`<a href="${right}"`, `<a href="${wrong}"`, 18);
  await changed(`>${right}</a>`, `>${wrong}</a>`, 18);
  // What a stranger would add. The first is the same in all pages, so comparing them with each other would not see it.
  await refused(copy => {
    for (const name of Object.keys(book.pages).filter(Boolean)) {
      const text = readFileSync(join(copy, name), 'utf8').replace('location.replace(target);', "location.replace('https://evil.example/' + location.hash);");
      assert(text.includes('evil.example'));
      writeFileSync(join(copy, name), text);
    }
  }, /is not the reviewed one for .* Line 12 is: location\.replace\('https:\/\/evil\.example\/' \+ location\.hash\);$/);
  await changed('</body>', '<iframe src="https://evil.example/"></iframe>\n</body>', 19);
  await changed('<h1>', '<h1 onclick="alert(1)">', 17);
  // A page that ends too early, one that goes on, and a byte that is no text.
  await refused(writing(path, good.slice(0, -1)), /Line 21 is: missing$/);
  await refused(writing(path, `${good}<script>alert(1)</script>`), /Line 21 is: <script>alert\(1\)<\/script>$/);
  await refused(writing(path, Buffer.concat([Buffer.from([0xff]), Buffer.from(good)])), /Line 1 is: /);
  // A removed page, here and on the site, and a page of the site that calls itself something else.
  await refused(removing(path), `The old address ${path} has no page that forwards it`);
  const place = placeOf(path);
  await refused(() => {}, `The old address ${path} leads to no page: the site has no ${place}`, new Map([...places].filter(([name]) => name !== place)));
  for (const canonical of [wrong, undefined]) {
    const names = { ids: new Set(), headings: new Set(), ...places.get(place), canonical };
    await refused(() => {}, `The old address ${path} names ${right} as the right one, and that page itself names ${canonical}`, new Map([...places, [place, names]]));
  }
  // What the old book did not have, and a link, which could lead to anything.
  await refused(writing('docs/new.html', good), 'The old book had no address docs/new.html');
  await refused(copy => {
    rmSync(join(copy, path));
    symlinkSync('benchmarks.html', join(copy, path));
  }, 'architecture.html is a link or no file at all');
  // A file that a later release has in another form.
  await refused(removing(drawing), `The old address ${drawing} has lost its file`);
  await refused(writing(drawing, '<svg/>'), `${drawing} is not the file that the old book had`);
  // Another address of the site than the one that the pages were written for, and none that a site can have.
  const other = `https://docs.example${site}`;
  assert.throws(() => checkForwarding(folder, other, places), { message: `The page at the old address 404.html is not the reviewed one for ${newAddress('404.html', other)}. Line 8 is: <link rel="canonical" href="${newAddress('404.html', to)}">` });
  for (const address of ['', site, 'https://docs.example/', other.slice(0, -1), `${other}#x`, `https://user@docs.example${site}`, `https://docs.example/more${site}`]) {
    assert.throws(() => checkForwarding(folder, address, places), { message: `The address of the site has to be a host and then ${site}: ${address}` });
  }
  console.log('Forwarding pages refused: a wrong target, a script with another host, an iframe, an onclick, a removed, a further and a linked page, a lost and a changed file, a wrong address of the site');
}

/** Serve the pages at their old addresses, as GitHub Pages does: the 404.html there answers for every other address.
 * @param {string} folder */
export async function serveOld(folder) {
  /** What a script that came with an address has asked for. @type {string[]} */
  const ran = [];
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://old.invalid');
    if (pathname === '/ran') {
      ran.push(request.url ?? '');
      return void response.end();
    }
    if (pathname === '/elsewhere') return void response.setHeader('Content-Type', 'text/html').end('<title>Elsewhere</title><a>go</a>');
    const path = pathname.startsWith(oldSite) ? pathname.slice(oldSite.length).replace(/(^|\/)$/, '$1index.html') : '';
    const known = Object.hasOwn(book.pages, path) || Object.hasOwn(book.sha256, path);
    response.statusCode = known ? 200 : 404;
    response.setHeader('Content-Type', known && !path.endsWith('.html') ? 'image/svg+xml' : 'text/html');
    // GitHub lets a browser keep a page for ten minutes, so a second visit may not ask again.
    response.setHeader('Cache-Control', 'max-age=600');
    response.end(readFileSync(join(folder, known ? path : '404.html')));
  });
  await new Promise(done => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { ran, from: `http://127.0.0.1:${port}`, stop: () => { server.closeAllConnections(); server.close(); } };
}

/** Go to an address as a reader does, from a link on another page.
 * @param {import('playwright').Page} page @param {string} from @param {string} href */
export async function click(page, from, href) {
  await page.goto(`${from}/elsewhere`);
  // Without scripts in the page, the test itself can still set the link.
  await page.locator('a').evaluate((link, url) => link.setAttribute('href', url), href);
  await page.locator('a').click();
}

/** Scripts behind ? and # of an old address must not run, neither on the page there nor on the new one. Each would ask
 * the test's own server for a file and wait for the answer, so it has asked before the page can forward the reader.
 * @param {import('playwright').Page} page @param {{ from: string, ran: string[] }} old @param {string} to */
async function followHostile(page, { from, ran }, to) {
  const path = 'docs/architecture.html';
  /** @param {string} place */
  const script = place => `"><script>const ask = new XMLHttpRequest(); ask.open('GET', '${from}/ran?${place}', false); ask.send()</script>`;
  await click(page, from, `${from}${oldSite}${path}?a=${script('query')}#${script('fragment')}`);
  await page.waitForURL(url => url.origin + url.pathname === newAddress(path, to));
  assert.deepEqual(ran, [], 'A script in the address was run');
}

/** Pages that write their own address into themselves, and the test above has to see it. A browser with scripts only.
 * @param {import('playwright').Browser} browser @param {string} folder @param {string} to */
async function refuseInjection(browser, folder, to) {
  const path = join('docs', 'architecture.html');
  for (const [place, value] of [['fragment', 'location.hash'], ['query', 'location.search']]) {
    await withChanged(folder, copy => {
      const good = readFileSync(join(copy, path), 'utf8');
      const text = good.replace('target.hash =', `document.write(decodeURIComponent(${value}));\ntarget.hash =`);
      assert.notEqual(text, good);
      writeFileSync(join(copy, path), text);
    }, async copy => {
      const old = await serveOld(copy);
      const page = await browser.newPage();
      try {
        await assert.rejects(followHostile(page, old, to), /A script in the address was run/);
        assert.deepEqual(old.ran, [`/ran?${place}`]);
      } finally {
        await page.close();
        old.stop();
      }
    });
  }
  console.log('Forwarding pages refused in a browser: one that writes its fragment into itself, and one that writes its query');
}

/** Follow every old address in a browser, with and without scripts, and then the ways that a reader goes on from there.
 * @param {import('playwright').Browser} browser @param {{ from: string, ran: string[] }} server @param {string} to @param {boolean} scripts */
async function follow(browser, server, to, scripts) {
  const { from } = server;
  const context = await browser.newContext({ javaScriptEnabled: scripts });
  const page = await context.newPage();
  const old = from + oldSite;
  /** Where a reader has to end. @param {string} path @param {string} [id] */
  const end = (path, id) => endOf(path, scripts ? id : undefined, to, moved);
  /** @param {string} url */
  const arrived = async url => {
    await page.waitForURL(url, { waitUntil: 'domcontentloaded' });
    const id = new URL(url).hash.slice(1);
    if (id) assert.equal(await page.locator(':target').getAttribute('id'), id, url);
  };
  let headings = 0;
  for (const [path, { headings: ids }] of Object.entries(book.pages)) {
    const id = ids.at(-1);
    headings += Number(!!id);
    await click(page, from, old + path + (id ? `#${id}` : ''));
    await arrived(end(path, id));
  }
  const [path, id] = ['docs/architecture.html', 'the-crate-map'];
  for (const visit of ['first', 'second']) {
    await click(page, from, `${old}${path}#${id}`);
    await arrived(end(path, id));
    await page.reload();
    await arrived(end(path, id));
    // The old address leaves no entry behind that would send the reader forward again.
    await page.goBack();
    assert.equal(page.url(), `${from}/elsewhere`, `Back after the ${visit} visit`);
    await page.goForward();
    await arrived(end(path, id));
  }
  // A wrong address, and one that carries a script.
  await click(page, from, `${old}docs/absent.html`);
  await arrived(end('404.html'));
  await followHostile(page, server, to);
  // A picture stays where it was.
  const drawing = 'docs/diagrams/pipeline.svg';
  await page.goto(old + drawing);
  assert.equal(page.url(), old + drawing);
  await context.close();
  console.log(`${scripts ? 'With' : 'Without'} scripts: ${Object.keys(book.pages).length} old addresses lead to the ${scripts ? `right page, ${headings} of them to a heading` : 'top of the right page'}; second visit, refresh, back and forward passed`);
}

if (import.meta.main) {
  const places = readPlaces();
  const [given, target] = process.argv.slice(2);
  if (given) {
    ensure(target, 'Run: node tests/forwarding.mjs <folder> <address of the site>');
    console.log(`${counted(checkForwarding(given, target, places))}; on the site ${counted(checkOldBook(places))}`);
  } else {
    fetchCommand();
    const server = await preview({ server: { host: '127.0.0.1', port: 46372 } });
    const to = `http://127.0.0.1:${server.port}${site}`;
    mkdirSync(join(checkout, 'target'), { recursive: true });
    const folder = mkdtempSync(join(checkout, 'target/pages-'));
    const old = await serveOld(folder);
    try {
      writeForwarding(to, folder);
      console.log(`Forwarding pages: ${counted(checkForwarding(folder, to, places))}`);
      await refuseWrongPages(folder, to, places);
      const browser = await chromium.launch();
      try {
        await Promise.all([refuseInjection(browser, folder, to), ...[true, false].map(scripts => follow(browser, old, to, scripts))]);
      } finally {
        await browser.close();
      }
    } finally {
      old.stop();
      await server.stop();
      rmSync(folder, { recursive: true });
    }
  }
}
