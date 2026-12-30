// Addresses of a section that changed: a heading with another name, a heading or a page that now stands elsewhere,
// and one that is gone. A project lists them in its docs/moved.json, and docs/how-the-site-is-built.md describes that.
// The pages at the addresses of the old book are fixed and only lead here, so what changed since is carried here.
//
// The list can come from a pull request. An entry can lead to a page of its own section and to nothing else, and its
// addresses can only have the letters that `form` names. So neither can be a script or leave the site.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { load } from 'cheerio';
import { movedFile, parseList } from './list.mjs';
import { ensure, stop, unseen } from './mistakes.mjs';
import { findFile, readText } from './names.mjs';

/** A place in a section: the address of a page, the file that the site writes for it, and a heading there.
 * @typedef {{ address: string, page: string, id?: string }} Place */
/** `at` names the entry in a message. One that the site has itself, `own`, does nothing while the old heading is there.
 * @typedef {{ at: string, from: Place, to?: Place, gone: boolean, own: boolean }} Entry */
/** The pages of a section, by their files, with their addresses. @typedef {ReadonlyMap<string, string>} Pages */

/** The longest page of the engine has some 170 headings. */
export const limits = { bytes: 200_000, entries: 1000, reason: 300, address: 500, path: 150 };
const kinds = ['renamed', 'moved', 'gone'];
/** The path of a page below its section, such as /start/install/ or /docs/architecture.html, and a heading. There is no
 * place in it for a scheme, a host, a query, an escaped letter or `..`. A folder is not called .html, which is a page. */
const form = /^(?!.*\.html\/)(\/(?:\w[\w-]*(?:\.[\w-]+)*\/)*(?:\w[\w-]*(?:\.[\w-]+)*\.html)?)(?:#([\w-]+))?$/;
/** A letter that a browser writes in another way in the address than the page has it, so a script could not compare the
 * two. The second form is how the browser shows it. */
const beyond = /\P{ASCII}|%[89A-Fa-f]/u;
/** What the site makes from the chapters, beside the pages of the project's list. */
const made = ['/quickstart.html', '/toc.html', '/print.html'];

/** Entries for texts of the engine that were written before it had a list of its own. One in the project's list with
 * the same old address takes the place of one here. */
const own = ['/docs/host-responsibilities.html', '/print.html'].map(page => ({
  kind: 'renamed', from: `${page}#parameter-values-the-engine-does-not-check-yet`, to: `${page}#parameter-values-that-are-checked-from-0150`,
  reason: 'The engine checks these values from 0.15.0',
}));

/** @param {string} address The path of a page below the section. */
export const fileOf = address => address.slice(1).replace(/(^|\/)$/, '$1index.html');
/** @param {Place} place */
const shown = ({ address, id }) => address + (id ? `#${id}` : '');
/** @param {string} page @param {string} [id] */
const keyOf = (page, id = '') => `${page}#${id}`;

/** Read a list, and check all that can be known before the pages are built.
 * @param {unknown} data @param {string} source The name of the list, for a message. @param {Pages} pages @param {boolean} [isOwn] @returns {Entry[]} */
export function readEntries(data, source, pages, isOwn = false) {
  ensure(Array.isArray(data), `${source}: has to be a list: [{ "kind": …, "from": …, "to": …, "reason": … }]`);
  ensure(data.length <= limits.entries, `${source}: has ${data.length} entries. At most ${limits.entries} are possible`);
  /** @type {Map<string, Entry>} */
  const known = new Map();
  data.forEach((value, i) => {
    const entry = readEntry(value, `${source}: entry ${i + 1}`, isOwn);
    const key = keyOf(entry.from.page, entry.from.id);
    ensure(!known.has(key), `${entry.at}: this address is there twice`);
    known.set(key, entry);
  });
  for (const { at, from } of known.values()) {
    if (from.id) ensure(pages.has(from.page) || known.has(keyOf(from.page)), `${at}: the section has no page ${from.address}. If the whole page moved or is gone, it needs an entry without a heading too`);
    else ensure(!pages.has(from.page), `${at}: the section still has this page`);
  }
  for (const { at, from, to } of known.values()) {
    if (!to) continue;
    const way = follow(from, known);
    ensure(!way.loop, `${at}: leads in a loop: ${way.text}`);
    ensure(!way.again, `${at}: leads to ${shown(to)}, which is forwarded too. Name the place where that ends`);
    const address = pages.get(to.page);
    ensure(address, `${at}: leads to a page that the section does not have: ${to.address}`);
    to.address = address;
  }
  return [...known.values()];
}

/** @param {unknown} value @param {string} place Where the entry stands. @param {boolean} own @returns {Entry} */
function readEntry(value, place, own) {
  ensure(typeof value === 'object' && value !== null && !Array.isArray(value), `${place}: has to be an object`);
  const { kind, from, to, reason, ...others } = /** @type {Record<string, unknown>} */ (value);
  const at = typeof from === 'string' ? `${place}, ${from}` : place;
  /** @param {unknown} condition @param {string} message @returns {asserts condition} */
  function require(condition, message) { ensure(condition, `${at}: ${message}`); }
  const [other] = Object.keys(others);
  require(other === undefined, `unknown field "${other}"`);
  require(typeof kind === 'string' && kinds.includes(kind), `"kind" has to be one of: ${kinds.join(', ')}`);
  require(typeof reason === 'string' && reason && reason === reason.trim() && reason.search(unseen) < 0 && reason.length <= limits.reason,
    `needs a "reason", which is one line of at most ${limits.reason} characters`);
  /** @param {unknown} text @param {string} name @returns {Place} */
  const read = (text, name) => {
    require(typeof text !== 'string' || !beyond.test(text), `"${name}" has a letter beyond A to Z. No entry can name such an address, because a browser writes it in another way than the page has it`);
    const [, address, id] = typeof text === 'string' && text.length <= limits.address && form.exec(text) || [];
    require(address && address.length <= limits.path, `"${name}" has to be an address in the section, such as /start/install/ or /docs/architecture.html#the-crate-map`);
    require(!address.startsWith('/api/'), `"${name}" is below /api/, which belongs to the Rust reference`);
    return { address, page: fileOf(address), id };
  };
  const old = read(from, 'from');
  const now = to === undefined ? undefined : read(to, 'to');
  require(now || kind === 'gone', 'needs "to"');
  require(now || old.id, 'needs "to", because the whole page is gone');
  require(kind !== 'renamed' || old.id && now?.id && now.page === old.page, 'a renamed heading has its old and its new name on one page. On another page, it is "moved"');
  require(kind !== 'moved' || now?.page !== old.page, 'what moved stands on another page. With another name on its page, it is "renamed"');
  return { at, from: old, ...now && { to: now }, gone: kind === 'gone', own };
}

/** The way from an old address over all entries. It has to end with the first. @param {Place} from @param {ReadonlyMap<string, Entry>} known */
function follow(from, known) {
  /** @param {Place} place */
  const next = ({ page, id }) => known.get(keyOf(page, id)) ?? known.get(keyOf(page));
  const seen = new Set();
  const way = [shown(from)];
  let entry = next(from);
  for (; entry?.to && !seen.has(entry); entry = next(entry.to)) {
    seen.add(entry);
    way.push(shown(entry.to));
  }
  return { again: seen.size > 1 || !!entry, loop: !!entry && seen.has(entry), text: way.length > 6 ? `${way.slice(0, 5).join(' → ')} → …` : way.join(' → ') };
}

/** The entries of a project, and those that the site has for it. @param {import('./sources.mjs').Project} project
 * @param {import('./list.mjs').List} list @returns {Entry[]} */
export function readMoved(project, list) {
  const written = [...list.addresses].filter(([file]) => file.endsWith('.md')).map(([, address]) => address);
  /** @type {Pages} */
  const pages = new Map([...written, ...list.chapters.length ? made : []].map(address => [fileOf(address), address]));
  const source = `${project.name}: ${movedFile}`;
  /** @type {Entry[]} */
  let entries = [];
  if (project.files.has(movedFile)) {
    /** @type {unknown} */
    let data;
    try {
      data = parseList(readText(findFile(project, movedFile), limits.bytes));
    } catch (error) {
      stop([`${source}: ${/** @type {Error} */ (error).message}`]);
    }
    entries = readEntries(data, source, pages);
  }
  if (project.name !== 'engine') return entries;
  const named = new Set(entries.map(({ from }) => keyOf(from.page, from.id)));
  const rest = readEntries(own.filter(({ from }) => pages.has(fileOf(from.split('#')[0]))), 'src/moved.mjs', pages, true)
    .filter(({ from, to }) => !named.has(keyOf(from.page, from.id)) && !named.has(keyOf(from.page, to?.id)));
  return [...entries, ...rest];
}

/** Reads the fragment only to compare it with the names that the page has. One that it does not know changes nothing
 * here: the browser looks for it on the page, and shows the top if it is not there. The address comes from the page and
 * never from the fragment. `replace` leaves no step behind that would send a reader forward again on the way back. */
const onPage = `<script>{
const forward = () => {
for (const link of document.querySelectorAll('.moved a')) if (location.hash === '#' + link.closest('.moved').id) location.replace(link.href);
};
forward();
addEventListener('hashchange', forward);
}</script>`;
/** The same for a page that is gone. A fragment that it does not know goes along to the new page, as from the old book,
 * unless the entry of the page names a heading. */
const wholePage = `<script>
const known = [...document.querySelectorAll('.moved')].find(entry => location.hash === '#' + entry.id);
const target = new URL((known ?? document).querySelector('a').href);
if (!known && !target.hash) target.hash = location.hash;
location.replace(target);
</script>`;

/** What the site already has at the address of a page, or a file where that page needs a folder.
 * @param {string} root @param {string} page */
function inTheWay(root, page) {
  for (let path = page; path !== '.'; path = dirname(path)) {
    const found = statSync(join(root, path), { throwIfNoEntry: false });
    if (found && (path === page || !found.isDirectory())) return path;
  }
}

/** Carry the entries into the built site, and refuse one whose heading is not there.
 * @param {string} out The folder of the site. @param {string} section @param {Entry[]} entries
 * @param {{ origin: string, base: string }} where The address of the section. */
export function forward(out, section, entries, { origin, base }) {
  /** @type {Map<string, import('cheerio').CheerioAPI>} */
  const read = new Map();
  /** @param {Place} place */
  const linkTo = place => base + shown(place).slice(1);
  /** @param {string} page */
  const pageOf = page => {
    const $ = read.get(page) ?? load(readFileSync(join(out, section, page), 'utf8'));
    read.set(page, $);
    return $;
  };
  /** @param {import('cheerio').CheerioAPI} $ @param {string} id */
  const named = ($, id) => $('[id]').filter((_, element) => element.attribs.id === id).first();
  const pages = new Map(entries.filter(({ from }) => !from.id).map(entry => [entry.from.page, entry]));
  const active = entries.filter(({ at, from, own: isOwn }) => {
    if (!from.id || pages.has(from.page) || !named(pageOf(from.page), from.id).length) return true;
    ensure(isOwn, `${at}: the page still has this name, so it needs no entry`);
    return false;
  });
  // Every target is looked up in the pages as the project wrote them, before a name is added to one.
  const found = active.map(({ at, to }) => {
    if (!to) return;
    const $ = pageOf(to.page);
    if (!to.id) return $('h1').first().text().trim();
    const heading = named($, to.id);
    ensure(heading.is('h1,h2,h3,h4,h5,h6'), `${at}: leads to a heading that is not there: ${shown(to)}`);
    return heading.text().trim();
  });
  // All of this comes before the first change, so a refused list changes nothing.
  for (const { at, from } of pages.values()) {
    const file = inTheWay(join(out, section), from.page);
    ensure(!file, `${at}: the site has a file at /${file}`);
  }
  /** @type {Map<string, string[]>} */
  const notes = new Map();
  /** @type {Set<string>} */
  const changed = new Set();
  active.forEach(({ from, to, gone }, i) => {
    if (!from.id) return;
    const inPlace = !pages.has(from.page) && (!to || to.page === from.page);
    const $ = inPlace ? pageOf(from.page) : load('', null, false);
    changed.add(from.page);
    if (inPlace) {
      const name = $('<span>').attr('id', from.id);
      if (to?.id) named($, to.id).before(name);
      else $('main').prepend(name);
      return;
    }
    // Without an entry of its own to follow, a heading of a page that is gone leads to where the page leads.
    const target = to ?? /** @type {Place} */ (pages.get(from.page)?.to);
    const link = $('<a>').attr('href', linkTo(target)).text(found[i] || linkTo(target));
    const note = $('<p>').attr({ class: 'moved', id: from.id, 'data-pagefind-ignore': '' })
      .append(gone ? 'This section was removed. Read instead: ' : 'This section has moved: ', link);
    notes.set(from.page, [...notes.get(from.page) ?? [], $.html(note)]);
  });
  for (const page of changed) {
    if (pages.has(page)) continue;
    const $ = pageOf(page);
    const lines = notes.get(page);
    if (lines) $('main').prepend(lines.join('') + onPage);
    writeFileSync(join(out, section, page), $.html().replaceAll('\r', '&#13;'));
  }
  for (const { from, to } of pages.values()) {
    const file = join(out, section, from.page);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, forwardingPage(origin, linkTo(/** @type {Place} */ (to)), notes.get(from.page) ?? []));
  }
  return { pages: pages.size, headings: active.length - pages.size };
}

/** What stands at the address of a page that is gone. Without scripts, the browser goes to the new page as well.
 * @param {string} origin @param {string} href @param {string[]} notes The headings that have an entry of their own. */
const forwardingPage = (origin, href, notes) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>This page has moved</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<link rel="canonical" href="${origin}${href}">
<noscript><meta http-equiv="refresh" content="0; url=${href}"></noscript>
</head>
<body>
<h1>This page has moved</h1>
<p>It is now at <a href="${href}">${origin}${href}</a>.</p>
${[...notes, wholePage].join('\n')}
</body>
</html>
`;
