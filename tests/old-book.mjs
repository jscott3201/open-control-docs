// The engine's old book, as tests/old-book.json has it, against the pages of the built site. Each page that the book
// had, each heading and other name on it, and each link into it from elsewhere has to have a place.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { moved, section, site } from '../src/guide.mjs';
import { ensure } from '../src/mistakes.mjs';
import { address } from './links.mjs';
import recorded from './old-book.json' with { type: 'json' };

/** @typedef {{ release: string, pages: Record<string, { headings: string[], other: string[], names: string[] }>, chrome: string[],
 *   sha256: Record<string, string>, outside: Record<string, string[]> }} Book */
/** The names on a page of the site, and those of them that a heading has. `canonical` is the address that the page
 * gives as its own. @typedef {{ ids: Set<string>, headings: Set<string>, canonical?: string }} Names */

/** @typedef {import('../src/moved.mjs').Entry} Entry */

/** @type {Book} */
export const book = recorded;

/** The page of the site, by its path in it, that an old address leads to. @param {string} path */
export const placeOf = path => address(path).slice(site.length).replace(/(^|\/)$/, '$1index.html');

/** Files that others may link to. The rest belongs to the frame of the book: styles, scripts, fonts and icons with
 * a checksum in their name. @param {Book} list */
export const keptFiles = list => Object.entries(list.sha256).filter(([path]) => path.startsWith('docs/'));

/** @param {import('cheerio').CheerioAPI} $ @returns {Names} */
export const namesOn = $ => ({
  ids: new Set($('[id],a[name]').map((_, element) => element.attribs.id ?? element.attribs.name).get()),
  headings: new Set($('h1,h2,h3,h4,h5,h6').map((_, element) => element.attribs.id).get()),
  canonical: $('link[rel=canonical]').attr('href'),
});

/** Where an address of a page that is in the section, or was, leads now, and whether an entry names its heading. If none
 * does, a page that is gone hands the heading on, unless its own entry names one. @param {string} page The page's file in the section. @param {string|undefined} id
 * @param {readonly Entry[]} entries @returns {{ page: string, id?: string, named: boolean }} */
export function placeNow(page, id, entries) {
  const whole = entries.find(({ from }) => from.page === page && !from.id)?.to;
  const entry = id && entries.find(({ from }) => from.page === page && from.id === id);
  const to = entry && entry.to || whole;
  return { page: to?.page ?? page, id: to?.id ?? (entry ? undefined : id), named: !!entry };
}

/** The pages of the built site that the old addresses lead to, also over an entry. A page that is not there is left out.
 * @param {string} [folder] @param {readonly Entry[]} [entries] @returns {Map<string, Names>} */
export const readPlaces = (folder = 'dist', entries = moved) => new Map([...new Set([...Object.keys(book.pages).map(placeOf), ...entries.flatMap(({ from, to }) => [from, to ?? from].map(({ page }) => section + page))])].flatMap(place => {
  try {
    return [/** @type {const} */ ([place, namesOn(load(readFileSync(`${folder}/${place}`)))])];
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return [];
    throw error;
  }
}));

/** Look up the whole list. It returns the count of each kind.
 * @param {ReadonlyMap<string, Names>} places The pages of the site. @param {Book} [list] @param {readonly Entry[]} [entries] */
export function checkOldBook(places, list = book, entries = moved) {
  const count = { pages: 0, headings: 0, 'other names': 0, 'links from elsewhere': 0 };
  for (const [path, page] of Object.entries(list.pages)) {
    const place = placeOf(path);
    const names = places.get(place);
    const shown = path || 'the start of the book';
    ensure(names, `The old address of ${shown} leads to no page: the site has no ${place}`);
    count.pages++;
    const file = place.startsWith(section) ? place.slice(section.length) : '';
    const gone = entries.find(({ from }) => from.page === file && !from.id);
    for (const id of page.headings) {
      const now = placeNow(file, id, entries);
      const there = places.get(section + now.page);
      // An entry gives the page the old name. Without one, only a page that is gone leads to this heading, on the new page.
      const led = now.named ? names.ids.has(id) : now.page !== file && now.id === id;
      ensure(names.headings.has(id) || led && there && (!now.id || there.headings.has(now.id)),
        `The old heading ${shown}#${id} is not on ${place}. If it was renamed, moved or removed, docs/moved.json of the project has to say so`);
      count.headings++;
    }
    for (const id of [...page.names, ...page.other.flatMap(name => name === 'chrome' ? list.chrome : [name])]) {
      ensure(gone || names.ids.has(id), `The old name ${shown}#${id} is not on ${place}`);
      count['other names']++;
    }
  }
  for (const [source, addresses] of Object.entries(list.outside)) {
    for (const link of addresses) {
      const [, path, id] = /^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/.exec(link) ?? assert.fail(link);
      // GitHub also serves /a.html for /a, and /a/index.html for /a/.
      const page = [path, `${path}.html`, `${path}index.html`, `${path}/index.html`].map(name => list.pages[name]).find(Boolean);
      ensure(page, `${source} links to an address that the old book does not have: ${link}`);
      ensure(!id || [...page.headings, ...page.names].includes(id), `${source} links to a heading that the old book does not have: ${link}`);
      count['links from elsewhere']++;
    }
  }
  return count;
}

/** Take something away from the site or from the list, and expect that the check sees it.
 * @param {ReadonlyMap<string, Names>} places */
export function refuseLostAddresses(places) {
  const path = 'docs/architecture.html';
  const place = placeOf(path);
  const names = places.get(place) ?? assert.fail(place);
  const heading = 'the-crate-map';
  assert(book.pages[path]?.headings.includes(heading));
  /** @param {Names} changed */
  const having = changed => new Map([...places, [place, changed]]);
  /** @param {string} id */
  const without = id => ({ ids: new Set([...names.ids].filter(name => name !== id)), headings: new Set([...names.headings].filter(name => name !== id)) });

  // A removed page.
  assert.throws(() => checkOldBook(new Map([...places].filter(([file]) => file !== place))),
    { message: `The old address of ${path} leads to no page: the site has no ${place}` });
  // A removed heading, also if something else on the page has its name.
  const gone = { message: `The old heading ${path}#${heading} is not on ${place}. If it was renamed, moved or removed, docs/moved.json of the project has to say so` };
  assert.throws(() => checkOldBook(having(without(heading))), gone);
  assert.throws(() => checkOldBook(having({ ...without(heading), ids: names.ids })), gone);
  // A heading that another one replaced: only with an entry, only if that heading is there, and only if the page has the old name.
  const replaced = { ids: names.ids, headings: new Set([...without(heading).headings, 'crates']) };
  /** @param {string} [id] @returns {Entry[]} */
  const entry = id => [{ at: '', gone: !id, own: false, from: { address: `/${path}`, page: path, id: heading }, ...id && { to: { address: `/${path}`, page: path, id } } }];
  checkOldBook(having(replaced), book, entry('crates'));
  assert.throws(() => checkOldBook(having(replaced), book, entry('missing')), gone);
  assert.throws(() => checkOldBook(having({ ...replaced, ids: without(heading).ids }), book, entry('crates')), gone);
  // One that is gone leads to the top of its page, and the page has the name for that.
  checkOldBook(having({ ...without(heading), ids: names.ids }), book, entry());
  assert.throws(() => checkOldBook(having(without(heading)), book, entry()), gone);
  // Another name, such as that of the old menu.
  assert.throws(() => checkOldBook(having(without('mdbook-sidebar'))), { message: `The old name ${path}#mdbook-sidebar is not on ${place}` });
  // A link from elsewhere that nobody recorded a page or a heading for.
  for (const [link, message] of /** @type {const} */ ([['docs/absent.html', /an address that the old book does not have/], [`${path}#absent`, /a heading that the old book does not have/]])) {
    assert.throws(() => checkOldBook(places, { ...book, outside: { 'a text': [link] } }), message);
  }
  for (const link of ['', 'docs/', 'docs/architecture', `${path}?highlight=crate#${heading}`]) checkOldBook(places, { ...book, outside: { 'a text': [link] } });
}

/** @param {Record<string, number>} count */
export const counted = count => Object.entries(count).map(([kind, number]) => `${number} ${kind}`).join(', ');
