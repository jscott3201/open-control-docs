// The pages that stand at the old addresses of the engine's book and forward to this site. The engine writes and will
// publish them, so they come from its command here, with the address of the built site that this test serves.
//
//   node tests/forwarding.mjs                       the test that npm test runs
//   node tests/forwarding.mjs <folder> <address>    look through a folder of such pages for that address of the site
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { preview } from 'astro';
import { load } from 'cheerio';
import { chromium } from 'playwright';
import { repository, site } from '../src/guide.mjs';
import { ensure } from '../src/mistakes.mjs';
import { git, gitOutside, toolEnvironment } from '../src/processes.mjs';
import { commitOf, requireCleanCheckout, requireOwnFolder } from '../src/sources.mjs';
import { address } from './links.mjs';
import { book, checkOldBook, counted, keptFiles, placeOf, readPlaces } from './old-book.mjs';

/** The commit of the engine's `development` that has scripts/docs/forward_book.py. It is no release: the pages belong
 * to the last old book and to no later version, so this moves only when the command changes. */
const command = '36a1a82e0708633e85e61938e9fb3fd48a1a4dfd';
const checkout = 'sources/forwarding';
const oldSite = '/open-control-engine/';

/** The new address of an old page. The site has one for its start, without index.html. @param {string} path @param {string} to */
const newAddress = (path, to) => to + address(path === 'index.html' ? '' : path).slice(site.length);

/** The engine at the commit with the command, and the release whose files the pages stand beside. */
function fetchCommand() {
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

/** The one element that a selector finds. @param {import('cheerio').CheerioAPI} $ @param {string} selector @param {string} at */
function only($, selector, at) {
  const found = $(selector);
  ensure(found.length === 1, `${at} has ${found.length} times ${selector}`);
  return found;
}

/** Look through the pages without a browser: each old address has its page, which names the right new one in every
 * way to get there, and each file is the one that the book had. @param {string} folder
 * @param {string} to The address of this site. @param {ReadonlyMap<string, import('./old-book.mjs').Names>} places */
export function checkForwarding(folder, to, places) {
  ensure(URL.canParse(to) && to.endsWith(site), `The address of the site has to end in ${site}: ${to}`);
  const entries = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory());
  for (const entry of entries) ensure(entry.isFile(), `${entry.name} is not a plain file`);
  const there = new Set(entries.map(entry => join(entry.parentPath, entry.name).slice(join(folder, '/').length)));
  const pages = Object.keys(book.pages).filter(Boolean);
  const files = keptFiles(book);
  for (const path of pages) ensure(there.has(path), `The old address ${path} has no page that forwards it`);
  for (const [path] of files) ensure(there.has(path), `The old address ${path} has lost its file`);
  const expected = new Set([...pages, ...files.map(([path]) => path)]);
  for (const path of there) ensure(expected.has(path), `The old book had no address ${path}`);
  /** @type {Set<string>} */
  const scripts = new Set();
  for (const path of pages) {
    // A browser without scripts reads what stands in <noscript>.
    const $ = load(readFileSync(join(folder, path)), { scriptingEnabled: false });
    const right = newAddress(path, to);
    const canonical = only($, 'link[rel=canonical]', path).attr('href');
    ensure(canonical === right, `The old address ${path} leads to ${canonical}, not to ${right}`);
    const refresh = only($, 'meta[http-equiv]', path);
    ensure(refresh.parent().is('head > noscript') && refresh.attr('content') === `0; url=${right}`, `Without scripts, the old address ${path} leads elsewhere: ${refresh.attr('content')}`);
    const link = only($, 'a', path);
    ensure(link.attr('href') === right && link.text() === right, `The link of the old address ${path} leads to ${link.attr('href')}`);
    const place = places.get(placeOf(path));
    ensure(place, `The old address ${path} leads to no page: the site has no ${placeOf(path)}`);
    ensure(place.canonical && new URL(place.canonical).pathname === new URL(right).pathname, `The old address ${path} names ${right} as the right one, and that page itself names ${place.canonical}`);
    scripts.add(only($, 'script', path).html() ?? '');
  }
  ensure(scripts.size === 1, 'The pages have different scripts');
  for (const [path, digest] of files) {
    ensure(createHash('sha256').update(readFileSync(join(folder, path))).digest('hex') === digest, `${path} is not the file that the old book had`);
  }
  return { pages: pages.length, files: files.length };
}

/** Change one thing in a copy of the pages, and expect that the check sees it.
 * @param {string} folder @param {string} to @param {ReadonlyMap<string, import('./old-book.mjs').Names>} places */
function refuseWrongPages(folder, to, places) {
  const path = 'docs/architecture.html';
  const other = 'docs/benchmarks.html';
  const drawing = 'docs/diagrams/pipeline.svg';
  const good = readFileSync(join(folder, path), 'utf8');
  /** @param {string} name @param {string|undefined} content @param {string|RegExp} message @param {typeof places} [found] */
  const refused = (name, content, message, found = places) => {
    const copy = mkdtempSync(join(checkout, 'target/changed-'));
    try {
      cpSync(folder, copy, { recursive: true });
      if (content === undefined) rmSync(join(copy, name));
      else writeFileSync(join(copy, name), content);
      assert.throws(() => checkForwarding(copy, to, found), typeof message === 'string' ? { message } : message);
    } finally {
      rmSync(copy, { recursive: true });
    }
  };
  // A wrong target: another page of the site that is there, in all ways at once and then in one of them.
  const right = newAddress(path, to);
  const wrong = newAddress(other, to);
  refused(path, good.replaceAll(right, wrong), `The old address ${path} leads to ${wrong}, not to ${right}`);
  refused(path, good.replace(`content="0; url=${right}"`, `content="0; url=${wrong}"`), `Without scripts, the old address ${path} leads elsewhere: 0; url=${wrong}`);
  refused(path, good.replace(`<a href="${right}"`, `<a href="${wrong}"`), `The link of the old address ${path} leads to ${wrong}`);
  refused(path, good.replace('location.hash', '""'), 'The pages have different scripts');
  // Outside of <noscript>, the refresh would run beside the script, and it does not know the heading.
  refused(path, good.replace(/<\/?noscript>/g, ''), new RegExp(`^Error: Without scripts, the old address ${path}`));
  // A removed page, here and on the site, and a page that nobody asked for.
  refused(path, undefined, `The old address ${path} has no page that forwards it`);
  refused(path, good, `The old address ${path} leads to no page: the site has no ${placeOf(path)}`, new Map([...places].filter(([place]) => place !== placeOf(path))));
  refused('docs/new.html', good, 'The old book had no address docs/new.html');
  // A file that a later release has in another form.
  refused(drawing, undefined, `The old address ${drawing} has lost its file`);
  refused(drawing, '<svg/>', `${drawing} is not the file that the old book had`);
  console.log('Forwarding pages: a wrong target, a removed page, a lost heading, a further page, a lost and a changed file refused');
}

/** Serve the pages at their old addresses, as GitHub Pages does: the 404.html there answers for every other address.
 * @param {string} folder */
async function serveOld(folder) {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://old.invalid');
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
  return { from: `http://127.0.0.1:${port}`, stop: () => { server.closeAllConnections(); server.close(); } };
}

/** Follow every old address in a browser, with and without scripts, and then the ways that a reader goes on from there.
 * @param {import('playwright').Browser} browser @param {string} from @param {string} to @param {boolean} scripts */
async function follow(browser, from, to, scripts) {
  const context = await browser.newContext({ javaScriptEnabled: scripts });
  const page = await context.newPage();
  const old = from + oldSite;
  /** Where a reader has to end. @param {string} path @param {string} [id] */
  const end = (path, id) => newAddress(path, to) + (scripts && id ? `#${id}` : '');
  /** @param {string} url */
  const arrived = async url => {
    await page.waitForURL(url, { waitUntil: 'domcontentloaded' });
    const id = new URL(url).hash.slice(1);
    if (id) assert.equal(await page.locator(':target').getAttribute('id'), id, url);
  };
  /** Go to an address as a reader does, from a link on another page. @param {string} href */
  const click = async href => {
    await page.goto(`${from}/elsewhere`);
    // Without scripts in the page, the test itself can still set the link.
    await page.locator('a').evaluate((link, url) => link.setAttribute('href', url), href);
    await page.locator('a').click();
  };
  let headings = 0;
  for (const [path, { headings: ids }] of Object.entries(book.pages)) {
    const id = ids.at(-1);
    headings += Number(!!id);
    await click(old + path + (id ? `#${id}` : ''));
    await arrived(end(path, id));
  }
  const [path, id] = ['docs/architecture.html', 'the-crate-map'];
  for (const visit of ['first', 'second']) {
    await click(`${old}${path}#${id}`);
    await arrived(end(path, id));
    await page.reload();
    await arrived(end(path, id));
    // The old address leaves no entry behind that would send the reader forward again.
    await page.goBack();
    assert.equal(page.url(), `${from}/elsewhere`, `Back after the ${visit} visit`);
    await page.goForward();
    await arrived(end(path, id));
  }
  // What a wrong or a hostile address carries stays an address.
  await click(`${old}docs/absent.html`);
  await arrived(end('404.html'));
  page.on('dialog', () => assert.fail('The address was run'));
  await click(`${old}${path}?a="><script>alert(1)</script>#"><img src=x onerror=alert(1)>`);
  await page.waitForURL(url => url.origin + url.pathname === end(path));
  assert.equal(await page.locator('img[src=x]').count(), 0);
  // A picture stays where it was.
  const drawing = 'docs/diagrams/pipeline.svg';
  await page.goto(old + drawing);
  assert.equal(page.url(), old + drawing);
  await context.close();
  console.log(`${scripts ? 'With' : 'Without'} scripts: ${Object.keys(book.pages).length} old addresses lead to the ${scripts ? `right page, ${headings} of them to a heading` : 'top of the right page'}; second visit, refresh, back and forward passed`);
}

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
    execFileSync('python3', [join(checkout, 'scripts/docs/forward_book.py'), '--site', to, '--output', folder], { stdio: 'inherit', env: toolEnvironment() });
    console.log(`Forwarding pages: ${counted(checkForwarding(folder, to, places))}`);
    refuseWrongPages(folder, to, places);
    const browser = await chromium.launch();
    try {
      await Promise.all([true, false].map(scripts => follow(browser, old.from, to, scripts)));
    } finally {
      await browser.close();
    }
  } finally {
    old.stop();
    await server.stop();
    rmSync(folder, { recursive: true });
  }
}
