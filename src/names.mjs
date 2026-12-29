// The names that a page of a project uses in place of values that change with a release, such as
// {{version}}. They are replaced in the Markdown, before anything else reads it.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { markdownToMdast } from 'satteri';
import { findItem, hasItems, namesIn } from './declarations.mjs';

/** @typedef {import('./sources.mjs').Project} Project */
/** @typedef {import('satteri').MdastNode} Node */

/** What one page can ask of the build: bytes of its own, characters of all the files that it includes,
 * elements at the end, and mistakes that are shown. The links of all chapters can name so many `items`, in
 * files of `source` bytes each and `sources` together. That is over ten times what they need today. The largest
 * `chapter` has 218,198 bytes. */
export const limits = { page: 50_000, chapter: 1_000_000, includes: 100_000, finished: 500_000, mistakes: 100, source: 1_000_000, sources: 20_000_000, items: 2000 };

// Any other name for the language would draw the code without colours.
/** @type {Record<string, string>} */
const languages = { json: 'json', jsonld: 'json', md: 'md', py: 'python', rs: 'rust', sh: 'sh', toml: 'toml', yaml: 'yaml', yml: 'yaml' };

/** Paths with only these need no escape in an address or in Markdown. */
export const plainPath = /^[\w.+@/-]+$/;

/** Find a file of a project, through links if they stay in the project. Git's list spells each path
 * exactly and has nothing from outside, from .git or from an ignored folder.
 * @param {Project} project @param {string} path @returns {string} The file itself. */
export function findFile({ name, root, files }, path) {
  if (!plainPath.test(path) || !files.has(path)) throw Error(`the project ${name} has no file ${path}`);
  let target = '';
  try {
    target = relative(realpathSync(root), realpathSync(join(root, path)));
  } catch { /* The link leads nowhere. */ }
  if (!files.has(target) || !statSync(join(root, target)).isFile()) throw Error(`${path} is a link that does not lead to a file of the project ${name}`);
  return join(root, target);
}

/** @param {string} file @param {number} limit */
export function readText(file, limit) {
  const { size } = statSync(file);
  if (size > limit) throw Error(`the file has ${size} bytes. At most ${limit} are possible`);
  return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)).replace(/\r\n?/g, '\n');
}

/** The address of a file or a folder on GitHub, at the commit that the texts come from. @param {Project} project @param {string} path */
const onGitHub = ({ repository, pinned }, path) => `${repository}/blob/${pinned}/${path}`;

/** What a build keeps of a source file: `names` from src/declarations.mjs, and the answers so far. It counts for
 * the file as it was read: while `npm run dev` runs, an item can be added that a link already names.
 * @typedef {{ size: number, changed: number, names: string, items: Map<string, { count: number, line: number }> }} Reading */
/** @type {WeakMap<Project, Map<string, Reading>>} */
const readings = new WeakMap();

/** Find an item in a source file. Links can name very many large files, and very many items, so a build has a
 * limit for both. @param {Project} project @param {string} path @param {string} file @param {string} name */
function itemIn(project, path, file, name) {
  const all = readings.get(project) ?? new Map();
  readings.set(project, all);
  /** @param {(reading: Reading) => number} part */
  const sum = part => [...all.values()].reduce((total, reading) => total + part(reading), 0);
  const { size, mtimeMs: changed } = statSync(file);
  let reading = all.get(path);
  if (reading?.size !== size || reading.changed !== changed) {
    all.delete(path);
    const total = sum(other => other.size) + size;
    if (total > limits.sources) throw Error(`with this file, the links to items need ${total} bytes of source files. At most ${limits.sources} are possible in one build`);
    reading = { size, changed, names: namesIn(path, readText(file, limits.source)), items: new Map() };
    all.set(path, reading);
  }
  const known = reading.items.get(name);
  if (known) return known;
  if (sum(({ items }) => items.size) >= limits.items) throw Error(`with ${name}, the links name more than ${limits.items} items of source files, which is the most for one build`);
  const item = findItem(reading.names, name);
  reading.items.set(name, item);
  return item;
}

/** Where a link of a chapter leads that names a file outside the site. If it names an item of a source
 * file, the address has its line. @param {Project} project @param {string} path @param {string} [fragment] */
export function sourceAddress(project, path, fragment) {
  // Git lists no folders, only what is in them.
  const folder = path.replace(/\/$/, '');
  if (plainPath.test(folder) && [...project.files].some(file => file.startsWith(`${folder}/`))) {
    if (fragment) throw Error(`${folder} is a folder, which has no place #${fragment}`);
    return onGitHub(project, folder);
  }
  const file = findFile(project, path);
  if (!fragment) return onGitHub(project, path);
  if (!hasItems(path)) return `${onGitHub(project, path)}#${fragment}`;
  let item;
  try {
    item = itemIn(project, path, file, fragment);
  } catch (error) {
    throw Error(`${path}: ${/** @type {Error} */ (error).message}`, { cause: error });
  }
  const { count, line } = item;
  if (!count && /^L\d/.test(fragment)) throw Error(`#${fragment} is a line of ${path}. A link names a declaration, not a line`);
  if (count !== 1) throw Error(`${path} has ${count || 'no'} declarations of ${fragment}. A link needs the name of exactly one`);
  return `${onGitHub(project, path)}#L${line}`;
}

const escape = 'To write braces, put a backslash before them';

/** Does a code block carry the word `names` after its language? @param {string|null|undefined} meta */
const named = meta => /(?:^|\s)names(?:\s|$)/.test((meta ?? '').replace(/"[^"]*"|'[^']*'/g, '""'));

/** A page of the Rust reference with one of its headings, as rustdoc names them. */
const referencePage = /^((?:\w+\/)*[\w.-]+\.html)(?:#([\w.-]+))?$/;

/** Find out where names count. A mistake here cannot let anything through: src/check.mjs reads the
 * page when the names are replaced. @param {string} text */
function structure(text) {
  /** Lines of code that stay as they are. @type {Set<number>} */
  const literal = new Set();
  /** Lines that are a paragraph of their own, outside of lists, quotes and HTML. @type {Set<number>} */
  const alone = new Set();
  const root = /** @type {import('mdast').Root} */ (markdownToMdast(text, { features: { directive: true, frontmatter: false } }));
  for (const { type, position } of root.children) {
    if (type === 'paragraph' && position?.start.line === position?.end.line) alone.add(position?.start.line ?? 0);
  }
  /** @type {Node[]} */
  const nodes = [root];
  for (let node = nodes.pop(); node; node = nodes.pop()) {
    if ('children' in node) nodes.push(...node.children);
    if (node.type !== 'code' || named(node.meta) || !node.position) continue;
    for (let line = node.position.start.line; line <= node.position.end.line; line++) literal.add(line);
  }
  return { literal, alone };
}

/** Replace the names of a page. `lineOf` gives the line of the page for each line of the result, and
 * `references` are the places in the Rust reference that the page names. The build makes that later,
 * so src/api.mjs checks them.
 * @param {string} source @param {Project} own The project of the page.
 * @param {Map<string, Project>} projects Those that a page can name.
 * @param {(line: number, message: string) => void} report */
export function replaceNames(source, own, projects, report) {
  const { literal, alone } = structure(source);
  let left = limits.includes;
  /** @type {string[]} */
  const result = [];
  /** @type {number[]} */
  const lineOf = [];
  /** @type {{ line: number, address: string, page: string, id: string|undefined }[]} */
  const references = [];

  /** @param {string} inner What stands between the braces. @param {boolean} whole Nothing else is in the paragraph. @param {number} line */
  const replace = (inner, whole, line) => {
    const [, other, kind, path] = /^\s*(?:([a-z][a-z0-9]*)\.)?(version|tag|commit|(?:api|file|include)(?=:))(?::\s*(\S+))?\s*$/.exec(inner) ?? [];
    const project = other ? projects.get(other) : own;
    const takesPath = kind === 'api' || kind === 'file' || kind === 'include';
    if (!kind || !project || takesPath !== !!path) {
      throw Error(`unknown name {{${inner}}}. There are version, tag, commit, api: path, file: path and include: path, alone or with a project `
        + `and a dot in front (${[...projects.keys()].join(', ')}). ${escape}`);
    }
    if (kind === 'version' || kind === 'tag' || kind === 'commit') return project[kind];
    if (kind === 'api') {
      if (!project.reference) throw Error(`the project ${project.name} has no Rust reference on the site`);
      const [, page, id] = referencePage.exec(path) ?? [];
      if (!page) throw Error(`{{${inner}}} has to name a page of the Rust reference, such as oce_api/index.html`);
      const address = project.reference + path;
      references.push({ line, address, page, id });
      return address;
    }
    const file = findFile(project, path);
    if (kind === 'file') return onGitHub(project, path);
    if (!whole) throw Error(`{{${inner}}} has to be a paragraph of its own, from the start of the line`);
    const text = readText(file, limits.includes).replace(/\n+$/, '');
    left -= text.length;
    if (left < 0) throw Error(`the page includes more than ${limits.includes} characters`);
    // No line of the file can end a fence that is longer than every one in it.
    const fence = '`'.repeat(Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length)) + 1);
    const title = project === own ? path : `${project.name}: ${path}`;
    return `${fence}${languages[extname(path).slice(1)] ?? 'txt'} title="${title}"\n${text}\n${fence}`;
  };

  source.split('\n').forEach((line, index) => {
    const number = index + 1;
    const text = literal.has(number) ? line : line.replace(/\\\{\{|\{\{([^{}]*)\}\}|\{\{/g, (found, inner) => {
      if (found.startsWith('\\')) return '{{';
      try {
        if (inner === undefined) throw Error(`{{ without }} in the same line. ${escape}`);
        return replace(inner, alone.has(number) && found === line.trimEnd(), number);
      } catch (error) {
        report(number, /** @type {Error} */ (error).message);
        // As an address, it is no second mistake in a link.
        return 'https://name.invalid';
      }
    });
    for (const part of text.split('\n')) {
      result.push(part);
      lineOf.push(number);
    }
  });
  return { text: result.join('\n'), lineOf, references };
}
