// The guide pages of a project: plain Markdown from its checkout, in the order of its list. A page is
// read twice. First by itself, for its names, its HTML and its links, where each mistake still has
// its line. Then with everything that the site adds, and what comes out is checked once more.
import { relative } from 'node:path';
import { dirname, join, normalize } from 'node:path/posix';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultTreeAdapter } from 'parse5';
import { markdownToHtml } from 'satteri';
import { slugOf } from './list.mjs';
import { attribute, elements, finished, inspect, inspectEnds, parse, serialize, textOf, written } from './markup.mjs';
import { features, nodes, outline, readText, replaceNames } from './names.mjs';

/** @typedef {import('./sources.mjs').Project} Project */
/** @typedef {import('./list.mjs').List} List */
/** `projects` are those that a page can name. @typedef {{ origin: string, site: string, section: string,
 *   project: Project, projects: Map<string, Project>, list: List }} Guide */
/** @typedef {{ line: number, message: string }} Mistake */
/** A link to one place of a page. @typedef {{ line: number, href: string, target: string, id: string }} Bookmark */

/** Find where a link leads. @param {string} href @param {string} file The page that has the link. @param {Guide} guide
 * @returns {{ address: string, target?: string, id?: string }} */
export function follow(href, file, { origin, site, section, project, list }) {
  const here = 'https://page.invalid';
  if (!URL.canParse(href, here)) throw Error(`the link "${href}" has no valid address`);
  // The address as a browser reads it: without spaces and line ends, and in small letters.
  const url = new URL(href, here);
  if (url.protocol !== 'https:') throw Error(`a link cannot lead to ${url.protocol} ("${href}")`);
  if (url.origin !== here) {
    if (!/^https:\/\/[^\s\\@]+$/.test(href)) throw Error(`the link "${href}" has to start with https:// and name no user`);
    if (`${url.origin}${url.pathname}/`.startsWith(origin + site)) throw Error(`the link "${href}" leads to this site. Link to the Markdown file`);
    return { address: href };
  }
  const [, path, fragment] = /^([^?#]*)(?:#(.+))?$/.exec(href) ?? [];
  if (!path && !fragment) throw Error(`the link "${href}" names no file and no heading`);
  let target, id;
  try {
    target = path ? normalize(join(dirname(file), decodeURIComponent(path))) : file;
    id = fragment && decodeURIComponent(fragment);
  } catch {
    throw Error(`the link "${href}" has no valid address`);
  }
  const address = list.addresses.get(target);
  if (path.startsWith('/') || !address) {
    throw Error(project.files.has(target) ? `the link "${href}" leads to a file that is not on the site. Write {{file: ${target}}}`
      : `the link "${href}" leads to no file of the project`);
  }
  return { address: path ? site + section + address.slice(1) + (fragment ? `#${fragment}` : '') : href, target, id };
}

/** Read a page by itself. @param {string} source @param {string} file @param {Guide} guide */
export function readPage(source, file, guide) {
  /** @type {Mistake[]} */
  const mistakes = [];
  /** @param {number} line @param {string} message */
  const mistake = (line, message) => mistakes.push({ line, message });
  const { text, lineOf } = replaceNames(source, guide.project, guide.projects, mistake);

  const root = outline(text);
  const [first] = root.children;
  if (first?.type !== 'heading' || first.depth !== 1) mistake(1, 'a page has to start with its title: # Title');
  for (const { type, position } of nodes(root)) {
    if (/** @type {string} */ (type) === 'containerDirective') mistake(lineOf[(position?.start.line ?? 1) - 1], ':::, a box of Starlight, is not plain Markdown. Use a quote');
  }

  // A comment before each element and each piece of HTML carries its line into the result.
  /** @param {import('satteri').HastNode} node @param {import('satteri').HastVisitorContext} context */
  const mark = (node, context) => {
    if (node.position) context.insertBefore(node, { type: 'comment', value: `line ${node.position.start.line}` });
  };
  const { html } = markdownToHtml(text, {
    features: { ...features, directive: false },
    hastPlugins: [{ name: 'lines', options: { position: true }, element: { filter: [], visit: mark }, raw: mark }],
  });
  /** @param {number} offset */
  const lineAt = offset => {
    const before = html.slice(0, offset);
    const comment = [...before.matchAll(/<!--line (\d+)-->/g)].at(-1);
    const further = before.slice(comment?.index).split('\n').length - 1;
    return lineOf[Number(comment?.[1] ?? 1) + further - 1] ?? 1;
  };
  /** @param {number} offset @param {string} message */
  const report = (offset, message) => mistake(lineAt(offset), message);

  const tree = parse(html, report);
  inspect(tree, written, report);
  inspectEnds(tree, html, report);
  /** @type {string[]} */
  const titles = [];
  /** @type {Bookmark[]} */
  const bookmarks = [];
  for (const element of elements(tree)) {
    const offset = element.sourceCodeLocation?.startOffset ?? 0;
    if (element.tagName === 'h1' && titles.push(textOf(element).trim()) > 1) report(offset, 'a page has only one title');
    const href = element.tagName === 'a' && attribute(element, 'href')?.value;
    if (typeof href !== 'string') continue;
    try {
      const { target, id } = follow(href, file, guide);
      if (target && id) bookmarks.push({ line: lineAt(offset), href, target, id });
    } catch (error) {
      report(offset, /** @type {Error} */ (error).message);
    }
  }
  return { text, title: titles[0] ?? '', bookmarks, mistakes: mistakes.sort((a, b) => a.line - b.line) };
}

/** Make a page of the site from what the Markdown processor gives back: its links lead to addresses,
 * and the title is gone, because the site writes it above the page.
 * @param {string} rendered @param {string} file @param {Guide} guide */
export function finishPage(rendered, file, guide) {
  const tree = parse(rendered);
  /** @param {import('./markup.mjs').Parent} parent */
  const dropComments = parent => {
    parent.childNodes = parent.childNodes.filter(node => !defaultTreeAdapter.isCommentNode(node));
    for (const node of parent.childNodes) if (defaultTreeAdapter.isElementNode(node)) dropComments(node);
  };
  dropComments(tree);
  tree.childNodes = tree.childNodes.filter(node => !defaultTreeAdapter.isElementNode(node)
    || node.tagName !== 'h1' && ![...elements(node)].some(({ tagName }) => tagName === 'h1'));
  for (const element of elements(tree)) {
    const href = element.tagName === 'a' && attribute(element, 'href');
    if (href) href.value = follow(href.value, file, guide).address;
  }
  // What is checked is what a browser gets: the finished HTML, read again.
  const html = serialize(tree).trim();
  const result = parse(html);
  inspect(result, finished(guide.site), (_, message) => { throw Error(`after the site's own additions, ${message}`); });
  const ids = new Set(['_top', ...[...elements(result)].flatMap(element => attribute(element, 'id')?.value ?? [])]);
  return { html, ids };
}

/** Load the pages of a project in place of those that this repository has for its section.
 * @param {import('astro/loaders').Loader} own The loader of this repository's pages. @param {Guide} guide
 * @returns {import('astro/loaders').Loader} */
export function projectPages(own, guide) {
  const { project: { name, root }, section, list } = guide;
  return {
    name: 'project-pages',
    async load(context) {
      await own.load(context);
      const { config, parseData, renderMarkdown, store } = context;
      for (const id of store.keys()) if (`${id}/`.startsWith(section)) store.delete(id);
      /** @type {string[]} */
      const problems = [];
      /** @type {Map<string, Set<string>>} */
      const headings = new Map();
      /** @type {[string, Bookmark][]} */
      const bookmarks = [];
      for (const page of [...list.pages, ...list.groups.flatMap(({ pages }) => pages)]) {
        const { file, description, layout } = page;
        const path = join(root, file);
        const read = readPage(readText(path), file, guide);
        problems.push(...read.mistakes.map(({ line, message }) => `${name}: ${file}:${line}: ${message}`));
        if (read.mistakes.length) continue;
        const { html, metadata } = await renderMarkdown(read.text, { fileURL: pathToFileURL(path) });
        try {
          const finished = finishPage(html, file, guide);
          headings.set(file, finished.ids);
          bookmarks.push(...read.bookmarks.map(bookmark => /** @type {[string, Bookmark]} */ ([file, bookmark])));
          const id = slugOf(section, page);
          const filePath = relative(fileURLToPath(config.root), path);
          store.set({
            id, filePath, body: read.text,
            data: await parseData({ id, filePath, data: {
              title: read.title, description, layout, ...layout && { template: 'splash', hero: {} },
            } }),
            rendered: { html: finished.html, metadata: { ...metadata, frontmatter: {}, imagePaths: [],
              headings: metadata?.headings?.filter(({ depth }) => depth > 1) ?? [] } },
          });
        } catch (error) {
          problems.push(`${name}: ${file}: ${/** @type {Error} */ (error).message}`);
        }
      }
      // tests/compatibility.mjs checks the bookmarks in chapters, whose headings are not known yet.
      for (const [file, { line, href, target, id }] of bookmarks) {
        if (headings.get(target)?.has(id) === false) problems.push(`${name}: ${file}:${line}: the link "${href}" leads to a heading that is not there`);
      }
      if (problems.length) throw Error(`Pages that cannot go into the site:\n${problems.join('\n')}`);
    },
  };
}
