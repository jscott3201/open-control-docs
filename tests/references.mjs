// Every page and every link of the built site, whatever its texts say. tests/compatibility.mjs adds what
// repeats the pinned pages of the engine. tests/alone.mjs runs this for the commit of a pull request.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { assets, chapters, drafts } from '../src/chapters.mjs';
import { base, guide, origin, section, site, source } from '../src/guide.mjs';
import { pagesOf, slugOf } from '../src/list.mjs';
import { ensure } from '../src/mistakes.mjs';
import { engine } from '../src/sources.mjs';
import { currentAssets } from './assets.mjs';
import legacy from './book-v0.11.0.json' with { type: 'json' };
import { address, book, checkExternal, inAnotherSection, libraryBook } from './links.mjs';
import { checkReferenceVersion, checkVersions, label } from './versions.mjs';

/** The Markdown file behind each page, for the messages. */
const written = new Map([
  ...chapters.map(({ path, file }) => /** @type {const} */ ([section + path, file])),
  ...pagesOf(guide.list).map(page => /** @type {const} */ ([join(slugOf(section, page), 'index.html'), page.file])),
]);
/** A page of the built site, with the file that its author wrote. @param {string} file */
const named = file => written.has(file) ? `${written.get(file)} (${file})` : file;
// The page that prints all chapters has the mistakes of each. So the pages that have a file of their own come first.
const files = new Set(readdirSync('dist', { recursive: true, encoding: 'utf8' }).sort((a, b) => Number(written.has(b)) - Number(written.has(a))));
/** @type {Map<string, Set<string>>} */
const targets = new Map();
/** @type {[string,string,string?][]} */
const links = [];
/** @type {Set<string>} */
const indexed = new Set();
/** @type {Map<string,string>} */
const redirects = new Map();

/** Read all pages, and check what holds for each of them.
 * @param {($: import('cheerio').CheerioAPI, path: string, file: string) => void} [each] `path` is that in the
 * engine's section, or empty outside of it. */
export function readPages(each) {
  // Pages are named by their path in the site, such as engine/docs/architecture.html.
  assert(files.has(`${section}reference/index.html`), 'The site adds a link to this page');
  for (const file of files) {
    if (!file.endsWith('.html')) continue;
    const $ = load(readFileSync(`dist/${file}`));
    const path = file === '404.html' ? file : file.startsWith(section) ? file.slice(section.length) : '';
    targets.set(file, new Set($('[id],a[name]').map((_, e) => e.attribs.id ?? e.attribs.name).get()));
    const baseline = legacy.pages[/** @type {keyof typeof legacy.pages} */ (path)];
    if (path && baseline) {
      const ids = new Set($('h1,h2,h3,h4,h5,h6').map((_, e) => e.attribs.id).get());
      for (const id of baseline.headings) assert(ids.has(id), `Missing legacy heading: ${named(file)}#${id}`);
    }
    if ($('[data-pagefind-body]').length) indexed.add(file);
    if (path.startsWith('api/')) {
      assert(!indexed.has(file));
      if ($('meta[http-equiv=refresh]').length) {
        const href = $('a').first().attr('href');
        assert(href && $('meta[http-equiv=refresh]').attr('content') === `0;URL=${href}`, file);
        const to = new URL(href, origin + site + file);
        assert(to.href.startsWith(origin + base + 'api/'));
        redirects.set(file, to.pathname.slice(site.length));
      } else {
        const nav = $('.guide-return');
        checkReferenceVersion($, file);
        assert.equal(nav.find('a').attr('href'), base + 'explore/api/');
        if (!/^api\/(src\/)?oce_api\//.test(path)) assert(nav.text().includes('Supporting reference'), file);
      }
    } else {
      checkVersions($, file);
      const name = file.startsWith(section) ? `Open Control ${label}` : 'Open Control Docs';
      assert($('head title').text().endsWith(` | ${name}`), `Wrong title: ${file}`);
      assert.equal($('.site-title').attr('href'), file.startsWith(section) ? base : site, file);
    }
    $('a[href],link[href],img[src],script[src],source[src]').each((_, e) => {
      links.push([file, e.attribs.href ?? e.attribs.src, e.attribs['data-citation']]);
    });
    if (path.startsWith('docs/')) {
      assert.equal($('h1').length, 1, file);
      assert.equal($('link[rel=canonical]').attr('href'), origin + site + file);
      assert.equal($('.chapter-links a').eq(1).attr('href'), source + chapters.find(c => c.path === path)?.file);
    }
    if (path === 'index.html') assert.equal($('.edition').text(), label);
    if (path === 'reference/index.html') assert.equal($(`main .sl-markdown-content a[href="${base}print.html"]`).length, 1, 'The site adds the link to the page that prints all chapters');
    each?.($, path, file);
  }
}

/** Find where a link leads. @param {string} file @param {string} href @param {string} [citation] */
export function destination(file, href, citation) {
  const url = new URL(href, origin + site + file);
  if (url.origin !== origin || url.href.startsWith(book) || url.href.startsWith(libraryBook)) {
    if (file.startsWith(`${section}api/`)) assert(!/\/oce[-_]/.test(url.pathname), `External workspace link: ${href}`);
    return checkExternal(file, url, citation, named(file));
  }
  ensure(url.pathname.startsWith(site), `Outside project: ${named(file)}: ${href}`);
  let path = decodeURIComponent(url.pathname.slice(site.length));
  if (inAnotherSection(path)) return;
  if (!path || path.endsWith('/')) path += 'index.html';
  ensure(files.has(path), `Missing destination from ${named(file)}: ${href}`);
  path = redirects.get(path) ?? path;
  ensure(!redirects.has(path), `Chained redirect: ${path}`);
  if (url.hash) {
    const id = url.hash.slice(1);
    const ids = targets.get(path);
    const range = path.startsWith(`${section}api/src/`) && /^(\d+)-(\d+)$/.exec(id);
    ensure(range ? Number(range[1]) <= Number(range[2]) && ids?.has(range[1]) && ids.has(range[2])
      : ids?.has(decodeURIComponent(id)) || (path.startsWith(`${section}api/`) && ids?.has(id)),
    `Missing fragment from ${named(file)}: ${href}`);
  }
}

/** A file of the engine, and the one that the site has of it. @param {string} path */
export const current = path => readFileSync(join(engine.root, path));
/** @param {string} path */
export const built = path => readFileSync(join('dist', section, path));

/** Follow every link and every address of the old book, and compare the files that go with the chapters. */
export function checkReferences() {
  for (const [file, href, citation] of links) destination(file, href, citation);
  const sitemap = load(readFileSync('dist/sitemap-0.xml'), { xml: true });
  sitemap('loc').each((_, node) => destination('index.html', sitemap(node).text()));
  for (const [path, page] of Object.entries(legacy.pages)) {
    destination('index.html', address(path));
    for (const id of [...page.headings, ...page.names, ...page.other.flatMap(group => {
      assert.equal(group, 'chrome');
      return legacy.chrome;
    })]) destination('index.html', address(path) + '#' + id);
  }
  currentAssets(assets, current, built);
  for (const c of chapters) assert.equal(indexed.has(section + c.path), !c.historical, c.path);
  for (const path of ['print.html', 'quickstart.html', 'toc.html']) assert(!indexed.has(section + path));
  for (const file of drafts) assert(!files.has(section + file.replace('.md', '.html')));
  assert(indexed.has('index.html') && !indexed.has('404.html'));
  for (const page of pagesOf(guide.list)) assert(indexed.has(join(slugOf(section, page), 'index.html')), page.file);
  return { documents: targets.size, links, indexed, redirects };
}
