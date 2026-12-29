import assert from 'node:assert/strict';
import { base, guide, origin, repository, section, site, source } from '../src/guide.mjs';
import { ensure } from '../src/mistakes.mjs';
import { engine } from '../src/sources.mjs';

/** Where a page of the old book stands now. One page for wrong addresses serves the whole site.
 * @param {string} path */
export const address = path => (path === '404.html' ? site : base) + path;

// Historical references in the canonical Markdown, not generated source links.
const historical = '2a2def117c087f0749ab2d3f5c742821af2679a7';
const citations = new Map([
  ['docs/index.html', [`${historical}/docs/design/aligned-grid-steps.md`, `${historical}/docs/design/trend-gaps.md`]],
  ['docs/design/commissioning.html', ['development/docs/design/aligned-grid-steps.md', 'development/docs/design/trend-gaps.md']],
  ['docs/design/funnel-window-time.html', ['development/docs/design/aligned-grid-steps.md']],
]);

/** If only one section is built, is this the address of a page of another one, in its pinned version?
 * @param {string} path The path in the site. */
export const inAnotherSection = path => engine.alone
  && [...guide.others].some(([other, addresses]) => path.startsWith(other) && addresses.has(path.slice(other.length)));

// The roadmap chapter names the published book by its old address, which will forward to this site.
export const book = `${origin}/open-control-engine/`;
/** The library's book is live on the same host. Only the start page leads there, until the library has a section. */
export const libraryBook = `${origin}/open-control-library/`;
const citesBook = ['docs/status-and-roadmap.html', 'print.html'];

/** @param {string} file The page's path in the site. @param {URL} url @param {string} [citation]
 * @param {string} [name] What a message calls the page. */
export function checkExternal(file, url, citation, name = file) {
  ensure(url.protocol === 'https:', `${name}: ${url.href}`);
  if (url.href.startsWith(book)) {
    ensure(url.href === book && citesBook.includes(file.slice(section.length)), `Link to the old book from ${name}: ${url.href}`);
  }
  if (url.href.startsWith(libraryBook)) ensure(url.href === libraryBook && ['', 'index.html'].includes(file), `Link to the library's book from ${name}: ${url.href}`);
  if (citation) {
    assert([citation, 'print.html'].includes(file.slice(section.length)), `Misplaced citation: ${file}`);
    ensure(citations.get(citation)?.some(ref => url.href === `${repository}/blob/${ref}`),
      `Unreviewed citation: ${name}: ${url.href}`);
  } else if (url.href.startsWith(`${repository}/blob/`) || url.href.startsWith(`${repository}/tree/`)) {
    ensure(url.href.startsWith(source), `Unpinned source: ${name}: ${url.href}`);
  }
}
