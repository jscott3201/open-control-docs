import assert from 'node:assert/strict';
import { base, origin, repository, section, site, source } from '../src/guide.mjs';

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

// The roadmap chapter names the published book by its old address, which will forward to this site.
export const book = `${origin}/open-control-engine/`;
/** The library's book is live on the same host. Only the start page leads there, until the library has a section. */
export const libraryBook = `${origin}/open-control-library/`;
const citesBook = ['docs/status-and-roadmap.html', 'print.html'];

/** @param {string} file The page's path in the site. @param {URL} url @param {string} [citation] */
export function checkExternal(file, url, citation) {
  assert.equal(url.protocol, 'https:', `${file}: ${url.href}`);
  if (url.href.startsWith(book)) {
    assert(url.href === book && citesBook.includes(file.slice(section.length)), `Link to the old book from ${file}: ${url.href}`);
  }
  if (url.href.startsWith(libraryBook)) assert(url.href === libraryBook && ['', 'index.html'].includes(file), `Link to the library's book from ${file}: ${url.href}`);
  if (citation) {
    assert([citation, 'print.html'].includes(file.slice(section.length)), `Misplaced citation: ${file}`);
    assert(citations.get(citation)?.some(ref => url.href === `${repository}/blob/${ref}`),
      `Unreviewed citation: ${url.href}`);
  } else if (url.href.startsWith(`${repository}/blob/`) || url.href.startsWith(`${repository}/tree/`)) {
    assert(url.href.startsWith(source), `Unpinned source: ${url.href}`);
  }
}
