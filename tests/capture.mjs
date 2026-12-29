// Records the engine's old book in tests/old-book.json: every page with its headings and other names, every file,
// and the links into the book from the projects' own texts.
//
//   node tests/capture.mjs <engine> <checkout>...
//
// <engine> is a checkout of the release of the live book, after `bash scripts/docs/release-book.sh local` in it.
// Each <checkout> is searched for links, at the commit that it is at. The live pages are read and compared with
// that build, and where the two differ, the live book wins and the difference is printed.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { ensure } from '../src/mistakes.mjs';
import { plainPath } from '../src/names.mjs';
import { git } from '../src/processes.mjs';

const base = 'https://jscott3201.github.io/open-control-engine/';
/** The largest file today is the index of the search, with 9.4 MB, and there are about 100. The page with the most names
 * is the one that prints all chapters, with 692. */
const limits = { bytes: 20_000_000, paths: 1_000, names: 5_000, id: 300 };
const headings = 'h1,h2,h3,h4,h5,h6';

/** The body of an answer, as far as the limit. @param {string} url @param {boolean} [optional] @returns {Promise<Buffer|undefined>} */
async function read(url, optional) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (optional && response.status === 404) return undefined;
  ensure(response.ok && response.body, `${url}: status ${response.status}`);
  const parts = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    ensure(size <= limits.bytes, `${url} has more than ${limits.bytes} bytes`);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** The path in the book, or nothing if the address leads out of it. @param {string} href @param {string} from */
function pathOf(href, from) {
  if (!URL.canParse(href, base + from)) return undefined;
  const { origin, pathname } = new URL(href, base + from);
  if (!(origin + pathname).startsWith(base)) return undefined;
  const path = decodeURIComponent((origin + pathname).slice(base.length));
  ensure(!path || plainPath.test(path), `${from || 'The start page'} links to a path with a character other than letters, digits and . _ + @ / -: ${path}`);
  return path;
}

/** The names that a link can use on a page. @param {import('cheerio').CheerioAPI} $ @param {string} path */
function namesOn($, path) {
  /** @param {import('cheerio').Cheerio<any>} found @param {string} attribute */
  const list = (found, attribute) => found.map((_, element) => element.attribs[attribute]).get();
  const names = { headings: list($(headings), 'id'), other: list($('[id]').not(headings), 'id'), names: list($('a[name]'), 'name') };
  const count = Object.values(names).flat().length;
  ensure(count <= limits.names, `${path || 'The start page'} has ${count} names that a link can use. At most ${limits.names} are possible`);
  for (const id of Object.values(names).flat()) ensure(/^[^\s\p{C}]+$/u.test(id) && id.length <= limits.id, `A name that no link can use: ${id}`);
  return names;
}

/** @param {string} root @param {string[]} args What `git grep` finds, which is no mistake if it is nothing. */
function search(root, ...args) {
  try {
    return git(root, 'grep', ...args);
  } catch (error) {
    if (/** @type {{ status?: number }} */ (error).status === 1) return '';
    throw error;
  }
}

/** The addresses below the book that a text has, each once. @param {string} text */
const linksIn = text => [...new Set([...text.matchAll(/https?:\/\/jscott3201\.github\.io\/open-control-engine(?![\w.-])\/?([^\s"'`<>()[\]\\]*)/g)]
  .map(([, address]) => address.replace(/[.,;:]+$/, '')))].sort();

const [engine, ...checkouts] = process.argv.slice(2);
ensure(engine && checkouts.length, 'Run: node tests/capture.mjs <engine> <checkout>...');
const staged = join(engine, 'target/docs-book');
ensure(existsSync(join(staged, 'book/index.html')), `${engine} has no rendered book. Run there: bash scripts/docs/release-book.sh local`);
const release = readFileSync(join(staged, 'source-revision.txt'), 'utf8').trim();
ensure(git(engine, 'rev-parse', 'HEAD') === release, `The rendered book in ${engine} is from ${release}, not from the commit of the checkout`);
const here = new Set(readdirSync(join(staged, 'book'), { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name).slice(join(staged, 'book').length + 1)));

/** Every live address: those of the build, and those that a live page links to. @type {Map<string, Buffer|undefined>} */
const live = new Map(['', ...here].map(path => [path, undefined]));
/** @type {Map<string, ReturnType<typeof namesOn>>} */
const pages = new Map();
for (let waiting = [...live.keys()]; waiting.length;) {
  const batch = waiting.splice(0, 10);
  await Promise.all(batch.map(async path => {
    const bytes = await read(base + path, true);
    live.set(path, bytes);
    if (!bytes || path && !path.endsWith('.html')) return;
    const $ = load(bytes);
    pages.set(path, namesOn($, path));
    $('[href],[src]').each((_, element) => {
      const next = pathOf(element.attribs.href ?? element.attribs.src, path);
      if (next === undefined || live.has(next)) return;
      ensure(live.size < limits.paths, `The live book has more than ${limits.paths} addresses`);
      live.set(next, undefined);
      waiting.push(next);
    });
  }));
}

const differences = [];
for (const [path, bytes] of live) {
  const local = path || 'index.html';
  if (!bytes) differences.push(here.has(local) ? `only in the build: ${local}` : `a live page links to it, and it is not there: ${path}`);
  else if (!here.has(local)) differences.push(`only in the live book: ${path}`);
  else if (!bytes.equals(readFileSync(join(staged, 'book', local)))) differences.push(`another content: ${local}`);
}
console.log(differences.length ? `The live book and the build of ${release} differ:\n${differences.sort().join('\n')}` : `The live book is the build of ${release}`);

// The frame of the book is the same on every page, so its names are written once.
const chrome = pages.get('')?.other ?? [];
for (const entry of pages.values()) {
  const framed = chrome.length && chrome.every(id => entry.other.includes(id));
  if (framed) entry.other = ['chrome', ...entry.other.filter(id => !chrome.includes(id))];
}

/** @type {Record<string, string[]>} */
const outside = {};
for (const checkout of checkouts) {
  const name = /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(git(checkout, 'remote', 'get-url', 'origin'))?.[1];
  ensure(name, `${checkout}: its origin names no repository`);
  outside[name] = linksIn(search(checkout, '-h', '-I', '-F', 'github.io/open-control-engine', 'HEAD', '--'));
  const notes = await read(`https://api.github.com/repos/${name}/releases?per_page=100`);
  outside[`${name}, release notes`] = linksIn(JSON.parse(String(notes)).map((/** @type {{ body: string|null }} */ { body }) => body ?? '').join('\n'));
}

const files = [...live].flatMap(([path, bytes]) => bytes && path && !path.endsWith('.html') ? [[path, createHash('sha256').update(bytes).digest('hex')]] : []).sort();
writeFileSync('tests/old-book.json', `${JSON.stringify({ release, base, chrome, pages: Object.fromEntries([...pages].sort()), sha256: Object.fromEntries(files), outside }, null, 2)}\n`);
console.log(`${pages.size} pages, ${[...pages.values()].flatMap(page => page.headings).length} headings and ${files.length} files recorded; ${Object.entries(outside).map(([name, links]) => `${name}: ${links.length}`).join(', ')}`);
