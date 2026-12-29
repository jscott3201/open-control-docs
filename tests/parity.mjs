// Compare the built pages with the engine's Markdown, staged by the engine's own script. With
// --rendered, compare them with the book that the engine renders from the same commit instead.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { chapters } from '../src/chapters.mjs';
import { base, guide, label, origin, pinned, section, source as gitHub } from '../src/guide.mjs';
import { ensure } from '../src/mistakes.mjs';
import { headingId, markdown } from '../src/reference.mjs';
import { toolEnvironment } from '../src/processes.mjs';
import { engine } from '../src/sources.mjs';

const rendered = process.argv[2] === '--rendered';
const directory = rendered ? 'target/docs-book' : 'target/website-parity';
const options = { cwd: engine.root, stdio: /** @type {const} */ ('inherit'), env: toolEnvironment() };
if (!rendered) {
  execFileSync('python3', ['scripts/docs/check_integrity.py', '--output', directory, '--revision', pinned], options);
}
assert.equal(readFileSync(join(engine.root, directory, 'source-revision.txt'), 'utf8').trim(), pinned);

const headings = 'h1,h2,h3,h4,h5,h6';
/** @param {string} file */
const read = file => readFileSync(join(engine.root, directory, 'src', file), 'utf8');
const files = markdown(read('SUMMARY.md'))('a').toArray().map(a => a.attribs.href);
const listed = ['index.md', 'quickstart.md', ...chapters.map(c => c.file)];
const place = listed.findIndex((file, i) => file !== files[i]);
ensure(files.length === listed.length && place < 0, `The chapters in docs/site.json and in the summary of scripts/docs/stage.py have to be the same, in the same order: ${listed[place] ?? 'nothing'} stands where the summary has ${files[place < 0 ? listed.length : place] ?? 'nothing'}`);

/** Where the site has what a link of a staged file leads to. The engine's script leads each link with ../ to
 * GitHub, also one to a page of the site. @param {string} href @param {string} from The staged file. */
function placeOf(href, from) {
  const book = 'https://book.invalid/';
  const url = new URL(href.replace(gitHub, book), book + from);
  const file = url.pathname.slice(1);
  const address = url.href.startsWith(book) && guide.list.addresses.get(file)?.slice(1);
  if (address || !/^https?:/.test(href)) return base + (address || file) + url.hash;
  return href;
}

/** @param {string} path */
function staged(path) {
  // The default error page is renderer-owned; keep its old bookmark pinned.
  if (path === '404.html') return load('<h1 id="document-not-found-404"></h1>', null, false);
  const file = chapters.find(c => c.path === path)?.file ?? path.replace(/\.html$/, '.md');
  const sources = path === 'print.html' ? files : [file];
  const seen = new Map();
  return load(sources.map(source => {
    const $ = source === 'index.md' ? load(read(source), null, false) : markdown(read(source));
    $('a[href]').each((_, a) => { a.attribs.href = placeOf(a.attribs.href, source); });
    if (source === 'index.md') return $.html();
    $('pre code.language-rust\\,ignore').attr('class', 'language-rust ignore');
    $(headings).each((_, h) => {
      $(h).attr('id', headingId(seen, $(h).text()));
    });
    if (path === 'print.html') {
      $('img').each((_, img) => {
        img.attribs.src = new URL(img.attribs.src, origin + base + source).href;
      });
    }
    return $.html().replaceAll('\r', '&#13;');
  }).join('\n'), null, false);
}
/** @param {string} value */
function prose(value) {
  return value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replaceAll('…', '...')
    .replaceAll('—', '---').replaceAll('–', '--').replace(/\s+/g, ' ').trim();
}

/** @param {string} path @param {boolean} book */
function content(path, book) {
  if (book && !rendered) return staged(path);
  const $ = load(readFileSync(join(book ? join(engine.root, directory, 'book') : 'dist',
    book || path === '404.html' ? '' : section, path)));
  if (book) {
    $('main span.boring, main label.checkbox-label span img').remove();
    $('main input[type=checkbox][disabled]').each((_, e) => {
      $(e).replaceWith($(e).is('[checked]') ? '[x]' : '[ ]');
    });
    return load($('main').html() ?? '', null, false);
  }
  $('.history,.chapter-links,.print-identity,.guide-end,footer,script').remove();
  if (path === 'index.html') return load($('.welcome').toString(), null, false);
  if (path === '404.html') return load($('main').html() ?? '', null, false);
  const title = path === 'print.html' ? '' : $('main h1').toString();
  return load(title + $('.reference').html(), null, false);
}

/** @param {import('cheerio').CheerioAPI} $ @param {string} path @param {boolean} printShift */
function snapshot($, path, printShift) {
  const outline = $(headings).toArray().map(h => ({
    level: Math.min(6, Number(h.name[1]) + Number(printShift)),
    id: h.attribs.id, text: prose($(h).text()),
  }));
  const tables = $('table').toArray().map(table => $(table).find('tr').toArray().map(row =>
    $(row).children('th,td').toArray().map(cell => [cell.name, prose($(cell).text())])));
  const fences = $('pre code').toArray().map(e => [e.attribs.class, $(e).text().replace(/\n$/, '')]);
  // Starlight presents each chapter's title as plain text, including inline names.
  const inline = $('code').not(path === 'print.html' ? 'pre code' : 'pre code,h1 code').toArray().map(e => $(e).text());
  const images = $('img').toArray().map(e => [
    new URL(e.attribs.src, origin + base + path).href, prose(e.attribs.alt),
  ]);
  const links = $('a[href]').toArray().map(a => a.attribs.href);
  // mdBook and Markdown-it insert different whitespace between blocks.
  const copy = $.root().clone();
  copy.find('h1,h2,h3,h4,h5,h6,td,th,p,li,pre,blockquote,a.oce-action').before(' ').after(' ');
  return { outline, tables, fences, inline, images, links, text: prose(copy.text()) };
}

/** @param {string} path @param {ReturnType<typeof snapshot>} expected @param {ReturnType<typeof snapshot>} actual */
function compare(path, expected, actual) {
  for (const key of /** @type {const} */ (['outline', 'tables', 'fences', 'inline', 'images', 'text', 'links'])) {
    // The rendered book has addresses of its own.
    if (rendered && key === 'links') continue;
    const left = JSON.stringify(expected[key]);
    const right = JSON.stringify(actual[key]);
    if (left === right) continue;
    let i = 0;
    while (left[i] === right[i]) i++;
    throw Error(`${path}: ${key} differs at ${i}: ${left.slice(i, i + 100)} vs ${right.slice(i, i + 100)}`);
  }
}

/** Change a page, which the comparison has to notice. The examples are of the pinned pages.
 * @param {() => void} change */
const control = change => { if (!engine.alone) change(); };

for (const path of [...chapters.map(c => c.path), 'quickstart.html', 'print.html']) {
  const expected = snapshot(content(path, true), path, path === 'print.html');
  const page = content(path, false);
  const actual = snapshot(page, path, false);
  compare(path, expected, actual);
  console.log(`${path}: ${actual.outline.length} headings (${actual.outline.filter(h => h.id).length} with IDs), ` +
    `${actual.tables.length} tables, ${actual.fences.length} fences, ${actual.images.length} images, ${actual.links.length} links`);
  if (path === 'quickstart.html') control(() => {
    if (!rendered) {
      const link = page('a[href$="docs/architecture.html"]');
      const href = link.attr('href') ?? '';
      link.attr('href', `${base}docs/cdl-coverage.html`);
      assert.throws(() => compare(path, expected, snapshot(page, path, false)), /links differs/);
      link.attr('href', href);
    }
    page('blockquote').remove();
    assert.throws(() => compare(path, expected, snapshot(page, path, false)), /text differs/);
  });
  if (path === 'docs/architecture.html') control(() => {
    page('img').first().attr('alt', '');
    assert.throws(() => compare(path, expected, snapshot(page, path, false)), /images differs/);
    page('td').first().remove();
    assert.throws(() => compare(path, expected, snapshot(page, path, false)), /tables differs/);
  });
  if (path === 'print.html') control(() => {
    page('#choose-path').replaceWith('<p id="choose-path">Choose your path</p>');
    assert.throws(() => compare(path, expected, snapshot(page, path, false)), /outline differs/);
  });
}

// These two guide-owned surfaces intentionally replace the book copy. Check
// legacy heading destinations and separately pin the reviewed replacement text.
for (const path of ['index.html', '404.html']) {
  const prior = snapshot(content(path, true), path, false);
  const guide = snapshot(content(path, false), path, false);
  const outline = (/** @type {typeof guide} */ page) =>
    page.outline.filter(h => h.id).map(h => [h.level, h.id]);
  assert.deepEqual(outline(guide), outline(prior), path);
  // The digests are of texts that said "Unreleased" in place of the version, as in the engine's repository.
  const digest = createHash('sha256').update(guide.text.replace(label, 'Unreleased · HEAD')).digest('hex');
  const reviewed = path === 'index.html' ? '5bd610092dbef613e7dd93eddae28a496d1fb20eb3e13c8d214c57c09d8e2466'
    : '453470bbb06c8fb1e456f50974ea768f7ebfc20276d55abfccd40b502eabc1be';
  console.log(`${path}: ${guide.outline.length} guide headings, ${outline(guide).length} legacy heading IDs, copy ${digest}`);
  // The words of a pull request are reviewed there, and here when the pin moves to them.
  if (!engine.alone) assert.equal(digest, reviewed, `${path}: review the guide copy change`);
}
console.log(`Current-source parity${engine.alone ? '' : ' and dropped heading/prose controls'} passed`);
