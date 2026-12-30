// docs/site.json of a project: which files of its docs/ the site shows, in which order and where.
// docs/how-the-site-is-built.md describes the format.
import { lstatSync } from 'node:fs';
import { extname, join, normalize } from 'node:path/posix';
import { checkDrawing } from './markup.mjs';
import { ensure, firstOf, stop, unseen } from './mistakes.mjs';
import { findFile, limits, plainPath, readText } from './names.mjs';

/** @typedef {import('./sources.mjs').Project} Project */
/** @typedef {{ file: string, address: string, description: string, layout?: 'start', label?: string }} Page */
/** @typedef {{ label?: string, pages: Page[] }} Group */
/** Every path starts with docs/, and an address starts at the project's section.
 * @typedef {{ pages: Page[], groups: Group[], chapters: string[], archive: string[], files: string[],
 *   unpublished: string[], addresses: Map<string, string> }} List */

const folder = 'docs/';
export const listFile = `${folder}site.json`;
/** What moved, for src/moved.mjs. A project can go without it, and its list does not name it. */
export const movedFile = `${folder}moved.json`;
const layouts = ['start'];
// The site hands these files out as they are, so none may be of a kind that a browser runs.
const kinds = ['.csv', '.json', '.mo', '.py', '.sh', '.svg', '.txt'];

/** Where the site shows a chapter. It keeps the address that it had in the engine's old book. @param {string} file */
export const chapterAddress = file => `/${file.replace(/(^|\/)README\.md$/, '$1index.md').replace(/\.md$/, '.html')}`;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Read JSON, and refuse a key that is there twice: JSON.parse takes the last one without a word. @param {string} text @returns {unknown} */
export function parseList(text) {
  const data = JSON.parse(text);
  /** The keys of each object that is open. @type {Set<string>[]} */
  const open = [];
  for (const [token, string] of text.matchAll(/("(?:[^"\\]|\\.)*")(?:\s*:)?|[{}]/g)) {
    if (token === '{') open.push(new Set());
    else if (token === '}') open.pop();
    else if (token !== string) {
      const key = JSON.parse(string);
      if (open.at(-1)?.has(key)) throw Error(`the field "${key}" is there twice`);
      open.at(-1)?.add(key);
    }
  }
  return data;
}

/** @param {Project} project @returns {List} */
export function readList(project) {
  const missing = new Set([...project.files].filter(file => file.startsWith(folder) && file !== listFile && file !== movedFile));
  // Git reads such a file when it writes the others, and could write other texts than the commit has. On
  // some machines it finds the file by any capitals.
  for (const file of missing) ensure(!/\/\.gitattributes$/i.test(file), `${project.name}: ${file}: ${folder} cannot have a file of this name`);
  /** @type {Set<string>} */
  const taken = new Set();
  /** @type {Map<string, string>} */
  const addresses = new Map();
  /** The files that the site writes. @type {Set<string>} */
  const outputs = new Set();
  /** @param {unknown} condition @param {string} at @param {string} message @returns {asserts condition} */
  function require(condition, at, message) { ensure(condition, `${project.name}: ${listFile}: ${at}: ${message}`); }

  /** @param {unknown} value @param {string} at @param {string[]} needed @param {string[]} [possible] */
  const record = (value, at, needed, possible = []) => {
    require(isRecord(value), at, 'has to be an object');
    for (const key of Object.keys(value)) require(needed.includes(key) || possible.includes(key), at, `unknown field "${key}"`);
    for (const key of needed) require(Object.hasOwn(value, key), at, `needs the field "${key}"`);
    return value;
  };
  /** @param {unknown} value @param {string} at */
  const words = (value, at) => {
    require(typeof value === 'string' && value && value === value.trim() && value.search(unseen) < 0, at, 'has to be a line of text');
    require(!value.includes('{{'), at, 'cannot use names');
    return value;
  };
  /** @param {unknown} value @param {string} at */
  const array = (value, at) => {
    require(Array.isArray(value), at, 'has to be an array');
    return /** @type {unknown[]} */ (value);
  };
  /** Take a file out of the folder, for one purpose. @param {unknown} value @param {string} at @param {string[]} [endings] @param {string} [address] */
  const take = (value, at, endings, address) => {
    const file = folder + words(value, at);
    require(normalize(file) === file && file.startsWith(folder), at, `"${value}" has to be a path in ${folder}, without . and ..`);
    require(plainPath.test(file), at, `"${value}" has a character other than letters, digits and . _ + @ / -`);
    require(!endings || endings.includes(extname(file)), at, `"${value}" has to end in ${endings?.join(' or ')}`);
    require(!taken.has(file), at, `"${value}" is listed twice`);
    require(file !== listFile && file !== movedFile, at, `"${value}" does not belong on this list. The site reads it by itself`);
    require(missing.delete(file), at, `${file} is missing in the project`);
    require(lstatSync(join(project.root, file)).isFile(), at, `${file} has to be a file, not a link`);
    taken.add(file);
    if (address) {
      const output = address.replace(/\/$/, '/index.html');
      require(!outputs.has(output), at, `the address ${address} is listed twice`);
      outputs.add(output);
      addresses.set(file, address);
    }
    return file;
  };
  /** @param {unknown} value @param {string} at @param {boolean} inGroup @returns {Page} */
  const page = (value, at, inGroup) => {
    const { file, address, description, layout, label } = record(value, at,
      ['file', 'address', 'description', ...inGroup ? ['label'] : []], ['layout']);
    require(typeof address === 'string' && /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*$/.test(address), `${at}.address`,
      'has to start and end with /, with small letters, digits and - between them');
    // Astro writes /a/index/ to the same file as /a/.
    require(!address.endsWith('/index/'), `${at}.address`, 'cannot end in /index/, which is the same page as the address without it');
    require(!address.startsWith('/api/'), `${at}.address`, '/api/ belongs to the Rust reference');
    require(layout === undefined || layouts.includes(/** @type {string} */ (layout)), `${at}.layout`, `has to be one of: ${layouts.join(', ')}`);
    return {
      file: take(file, `${at}.file`, ['.md'], address), address, description: words(description, `${at}.description`),
      ...layout === 'start' && { layout }, ...inGroup && { label: words(label, `${at}.label`) },
    };
  };

  /** @template T @param {string} file @param {() => T} read @returns {T} */
  const reading = (file, read) => {
    try {
      return read();
    } catch (error) {
      return stop([`${project.name}: ${file}: ${/** @type {Error} */ (error).message}`]);
    }
  };
  const data = reading(listFile, () => parseList(readText(findFile(project, listFile), limits.page)));
  const lists = record(data, 'the list', ['pages'], ['chapters', 'archive', 'files', 'unpublished']);
  /** @type {Page[]} */
  const pages = [];
  /** @type {Group[]} */
  const groups = [];
  array(lists.pages, 'pages').forEach((entry, i) => {
    const at = `pages[${i}]`;
    if (!isRecord(entry) || !Object.hasOwn(entry, 'pages')) return pages.push(page(entry, at, false));
    const group = record(entry, at, ['pages'], ['label']);
    const label = group.label === undefined ? undefined : words(group.label, `${at}.label`);
    require(!groups.some(other => other.label === label), at, label ? `the group "${label}" is listed twice` : 'only one group can be without a label');
    const members = array(group.pages, `${at}.pages`).map((member, j) => page(member, `${at}.pages[${j}]`, true));
    require(members.length, at, 'a group needs a page');
    groups.push({ label, pages: members });
  });
  /** @param {string} name @param {string[]} [endings] @param {(file: string) => string} [address] */
  const rest = (name, endings, address) => array(lists[name] ?? [], name).map((value, i) =>
    take(value, `${name}[${i}]`, endings, typeof value === 'string' ? address?.(folder + value) : undefined));
  const chapters = rest('chapters', ['.md'], chapterAddress);
  const archive = rest('archive', ['.md'], chapterAddress);
  const files = rest('files', kinds, file => `/${file}`);
  const unpublished = rest('unpublished');
  for (const file of files.filter(name => name.endsWith('.svg'))) reading(file, () => checkDrawing(readText(join(project.root, file), limits.page)));
  require(!missing.size, 'the list', `these files are in ${folder} and not on the list: ${firstOf([...missing])}`);
  return { pages, groups, chapters, archive, files, unpublished, addresses };
}

/** The addresses of a section that other sections can link to, below its start. They are those of its pinned
 * version, and reading them needs no build of it. @param {Project} project */
export const addressesOf = project => new Set([...readList(project).addresses.values()].map(address => address.slice(1)));

/** Every page, in the order of the list. @param {List} list */
export const pagesOf = ({ pages, groups }) => [...pages, ...groups.flatMap(group => group.pages)];

/** The left column of a section. @param {List} list @param {string} section @param {string} release The label of the group that has none. */
export const sidebarOf = ({ groups }, section, release) => groups.map(({ label = release, pages }) => ({
  label, items: pages.map(page => ({ label: page.label ?? '', slug: slugOf(section, page) })),
}));

/** @param {string} section @param {Pick<Page, 'address'>} page */
export const slugOf = (section, { address }) => (section + address.slice(1)).replace(/\/$/, '');
