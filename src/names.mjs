// The names that a page of a project uses in place of values that change with a release, such as
// {{version}}. They are replaced in the Markdown, before anything else reads it.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { markdownToMdast } from 'satteri';
import { hasItems, itemsOf } from './declarations.mjs';

/** @typedef {import('./sources.mjs').Project} Project */
/** @typedef {import('satteri').MdastNode} Node */

/** What one page can ask of the build: bytes of its own, characters of all the files that it includes,
 * elements at the end, and mistakes that are shown. A source file can have more bytes if a link only names an item in it. */
export const limits = { page: 50_000, includes: 100_000, source: 1_000_000, finished: 500_000, mistakes: 100 };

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

/** The items of each source file that a link has named, for the length of a build. @type {WeakMap<Project, Map<string, Map<string, number[]>>>} */
const known = new WeakMap();

/** @param {Project} project @param {string} path */
function itemsIn(project, path) {
  const files = known.get(project) ?? new Map();
  known.set(project, files);
  if (!files.has(path)) {
    try {
      files.set(path, itemsOf(path, readText(findFile(project, path), limits.source)));
    } catch (error) {
      throw Error(`${path}: ${/** @type {Error} */ (error).message}`, { cause: error });
    }
  }
  return files.get(path);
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
  findFile(project, path);
  if (!fragment) return onGitHub(project, path);
  if (!hasItems(path)) return `${onGitHub(project, path)}#${fragment}`;
  const lines = itemsIn(project, path).get(fragment) ?? [];
  if (!lines.length && /^L\d/.test(fragment)) throw Error(`#${fragment} is a line of ${path}. A link names a declaration, not a line`);
  if (lines.length !== 1) throw Error(`${path} has ${lines.length || 'no'} declarations of ${fragment}. A link needs the name of exactly one`);
  return `${onGitHub(project, path)}#L${lines[0]}`;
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
