// The guide pages of a project: plain Markdown from its checkout, in the order of its list. Astro
// renders each page, src/check.mjs checks it in the middle of that, and the loader here puts it into
// the site.
import { relative } from 'node:path';
import { dirname, join, normalize } from 'node:path/posix';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultTreeAdapter } from 'parse5';
import { pluginsFor } from './check.mjs';
import { listFile, pagesOf, slugOf } from './list.mjs';
import { attribute, elements, inspectFinished, parse, serialize } from './markup.mjs';
import { stop } from './mistakes.mjs';
import { limits, readText, replaceNames, sourceAddress } from './names.mjs';

/** @typedef {import('./sources.mjs').Project} Project */
/** @typedef {import('./list.mjs').List} List */
/** `projects` are those that a page can name. `others` has the other sections, such as `library/`, each with the
 * addresses of its pinned version. @typedef {{ origin: string, site: string, section: string, project: Project,
 *   projects: Map<string, Project>, others: Map<string, Set<string>>, list: List }} Guide */
/** A link to one place of a page. @typedef {{ line: number, href: string, target: string, id: string }} Bookmark */
/** @typedef {NonNullable<Awaited<ReturnType<import('astro/loaders').LoaderContext['renderMarkdown']>>['metadata']>} Metadata */

/** Does an address lead into a site, however it is written? @param {URL} url @param {string} site */
function leadsTo({ host, pathname }, site) {
  const { host: own, pathname: base } = new URL(site);
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch { /* No page of ours has such an address. */ }
  return host.replace(/\.$/, '') === own && `${path}/`.replace(/\/+/g, '/').startsWith(base);
}

/** Find a page of another section by its whole address, as a browser shows it. That section is not built here
 * if only one is, so nothing checks a heading in it before all are built.
 * @param {string} href @param {Pick<Guide, 'origin'|'site'|'section'|'others'>} guide */
function inAnotherSection(href, { origin, site, section, others }) {
  const [address, ...headings] = href.split('#');
  const path = address.startsWith(origin + site) ? address.slice((origin + site).length) : '';
  if (!path || path.startsWith(section)) throw Error(`the link "${href}" leads to this site. Link to the Markdown file`);
  const [other, addresses] = [...others].find(([name]) => path.startsWith(name)) ?? [];
  if (!other || !addresses) throw Error(`the link "${href}" leads to this site, but to none of its other sections${others.size ? ` (${[...others.keys()].join(', ')})` : ''}`);
  if (!addresses.has(path.slice(other.length)) || headings.length > 1) throw Error(`the link "${href}" leads to no page of the section ${other} in its pinned version`);
  return site + path + (headings[0] ? `#${headings[0]}` : '');
}

/** Find where a link leads, in a page or in a chapter. A chapter can also link to a file of the project that is
 * not on the site, by its path from there. Its links name the chapter even within it, because the page that
 * prints all chapters has them too.
 * @param {string} href @param {string} file The page or chapter that has the link. @param {Guide} guide
 * @returns {{ address: string, target?: string, id?: string }} */
export function follow(href, file, guide) {
  const { origin, site, section, project, list } = guide;
  const here = 'https://page.invalid';
  if (!URL.canParse(href, here)) throw Error(`the link "${href}" has no valid address`);
  // The address as a browser reads it: without spaces and line ends, and in small letters.
  const url = new URL(href, here);
  if (url.protocol !== 'https:') throw Error(`a link cannot lead to ${url.protocol} ("${href}")`);
  if (url.origin !== here) {
    if (!/^https:\/\/[^\s\\@/?#]+(?:[/?#][^\s\\]*)?$/.test(href)) throw Error(`the link "${href}" has to start with https:// and name no user`);
    if (leadsTo(url, origin + site)) return { address: inAnotherSection(href, guide) };
    return { address: href };
  }
  const [, path, fragment] = /^([^?#]*)(?:#(.+))?$/.exec(href) ?? [];
  if (/^[^#]*\?/.test(href)) throw Error(`the link "${href}" has a question mark, which only a link that leaves the site can have`);
  if (!path && !fragment) throw Error(`the link "${href}" names no file and no heading`);
  let target, id;
  try {
    target = path ? normalize(join(dirname(file), decodeURIComponent(path))) : file;
    id = fragment && decodeURIComponent(fragment);
  } catch {
    throw Error(`the link "${href}" has no valid address`);
  }
  const chapter = list.chapters.includes(file) || list.archive.includes(file);
  const address = list.addresses.get(target);
  if (!address && chapter && path.startsWith('../') && !target.startsWith('../')) {
    try {
      return { address: sourceAddress(project, target, fragment) };
    } catch (error) {
      throw Error(`the link "${href}": ${/** @type {Error} */ (error).message}`, { cause: error });
    }
  }
  if (path.startsWith('/') || !address) {
    throw Error(project.files.has(target) ? `the link "${href}" leads to a file that is not on the site${chapter ? '' : `. Write {{file: ${target}}}`}`
      : `the link "${href}" leads to no file of the project`);
  }
  return { address: path || chapter ? site + section + address.slice(1) + (fragment ? `#${fragment}` : '') : href, target, id };
}

/** Take out the title, which the site writes above the page, and check what is left once more.
 * @param {string} rendered @param {string} site @returns {{ html: string, ids: Set<string> }} */
export function finishPage(rendered, site) {
  const tree = parse(rendered, undefined, limits.finished);
  tree.childNodes = tree.childNodes.filter(node => !defaultTreeAdapter.isElementNode(node)
    || node.tagName !== 'h1' && attribute(node, 'class')?.value !== 'sl-heading-wrapper level-h1');
  // What counts is what a browser gets: the finished HTML, read again.
  const html = serialize(tree).trimStart();
  const result = parse(html, undefined, limits.finished);
  inspectFinished(result, site);
  return { html, ids: new Set(['_top', ...[...elements(result)].flatMap(element => attribute(element, 'id')?.value ?? [])]) };
}

/** The address that a page of this repository gets. Its front matter can write it in any way that leads
 * there, with .. or with encoded characters. @param {string} id */
function placeOf(id) {
  let path = id;
  try {
    path = decodeURI(id);
  } catch { /* Astro takes it as it is, too. */ }
  return normalize(`/${path}/`);
}

/** Load the pages of a project into its section. This repository can have none there: one of them would
 * be a second source for an address, or a page that is in no list.
 * @param {import('astro/loaders').Loader} own The loader of this repository's pages. @param {Guide} guide
 * @returns {import('astro/loaders').Loader} */
export function projectPages(own, guide) {
  const { project: { name, root }, section, list } = guide;
  const entries = pagesOf(list);
  const order = new Map(entries.map(({ file }, i) => [file, i]));
  return {
    name: 'project-pages',
    async load(context) {
      await own.load(context);
      const { config, parseData, renderMarkdown, store } = context;
      const strangers = store.values().map(({ id, filePath }) => ({ filePath, address: placeOf(id) }))
        // Where capitals do not count, an address that differs only in them is the same.
        .filter(({ address }) => address.toLowerCase().startsWith(`/${section}`));
      if (strangers.length) {
        stop(strangers.map(({ filePath, address }) => `${filePath}: the address ${address}`),
          `The pages below /${section} come from ${listFile} of the project ${name}. Take these files out of this repository:`);
      }
      /** @type {{ file: string, line?: number, message: string }[]} */
      const problems = [];
      /** @type {Map<string, Set<string>>} */
      const targets = new Map();
      /** @type {({ file: string } & Bookmark)[]} */
      const bookmarks = [];

      /** The page that is being rendered. @type {{ url: string, plugins: ReturnType<typeof pluginsFor> }|undefined} */
      let current;
      /** @template {'markdown'|'html'} K @param {K} kind @returns {(document: { fileURL?: URL }) => ReturnType<typeof pluginsFor>[K]|undefined} */
      const plugin = kind => ({ fileURL }) => fileURL?.href === current?.url ? current?.plugins[kind] : undefined;
      const { mdastPlugins, hastPlugins } = pluginLists(config);
      const [first, second] = [plugin('markdown'), plugin('html')];
      mdastPlugins.unshift(first);
      hastPlugins.unshift(second);

      /** @param {import('./list.mjs').Page} entry */
      const loadPage = async entry => {
        const { file, description, layout } = entry;
        const path = join(root, file);
        const fileURL = pathToFileURL(path);
        const source = readText(path, limits.page);
        /** @type {number[]} */
        let lineOf = [];
        const before = problems.length;
        /** @param {number} line @param {string} message */
        const mistake = (line, message) => {
          if (problems.length - before >= limits.mistakes) throw Error(`there are more mistakes than the ${limits.mistakes} shown here`);
          problems.push({ file, line, message });
        };
        // Without a title in the first line, Astro would look for front matter.
        if (!/^# +\S/.test(source)) return mistake(1, 'a page has to start with its title: # Title');
        const names = replaceNames(source, guide.project, guide.projects, mistake);
        lineOf = names.lineOf;
        const references = new Set(names.references.map(({ address }) => address));

        /** @type {import('./check.mjs').Page} */
        const page = {
          text: names.text, checked: false, titles: [], headings: [],
          get mistakes() { return problems.length - before; },
          report: (line, message) => mistake(lineOf[line - 1] ?? 1, message),
          link: (href, line) => {
            if (references.has(href)) return href;
            try {
              if (references.has(href.split('#')[0])) throw Error(`the heading of the link "${href}" has to stand in the braces: {{api: path#heading}}`);
              const { address, target, id } = follow(href, file, guide);
              if (target && id) bookmarks.push({ file, line: lineOf[line - 1] ?? 1, href, target, id });
              return address;
            } catch (error) {
              page.report(line, /** @type {Error} */ (error).message);
              return '#';
            }
          },
        };
        current = { url: fileURL.href, plugins: pluginsFor(page) };
        const { html, metadata } = await renderMarkdown(page.text, { fileURL });
        if (!page.checked) throw Error('Astro rendered the page without its check');
        const headings = /** @type {Metadata} */ (metadata).headings ?? [];
        if (!page.mistakes && !page.titles[0]) mistake(1, 'the title is empty');
        headings.forEach(({ depth, slug, text }, i) => {
          // The site writes the title itself, and its address is always #_top.
          if (depth === 1) return;
          if (!/^\S+$/.test(slug)) page.report(page.headings[i], `the heading "${text}" needs a letter or a digit, for its address`);
          // The site's own programs look for these.
          if (/^(?:_top|starlight__.*)$/.test(slug)) page.report(page.headings[i], `a heading cannot have the address #${slug}, which the site uses itself`);
        });
        if (page.mistakes) return;

        const finished = finishPage(html, guide.site);
        targets.set(file, finished.ids);
        const id = slugOf(section, entry);
        const filePath = relative(fileURLToPath(config.root), path);
        store.set({
          id, filePath, body: page.text,
          data: await parseData({ id, filePath, data: {
            title: page.titles[0], description, layout, ...layout && { template: 'splash', hero: {} },
          } }),
          rendered: { html: finished.html, metadata: { ...metadata, frontmatter: {}, imagePaths: [], headings: headings.filter(({ depth }) => depth > 1) } },
        });
      };

      try {
        for (const entry of entries) {
          try {
            await loadPage(entry);
          } catch (error) {
            problems.push({ file: entry.file, message: /** @type {Error} */ (error).message });
          }
        }
      } finally {
        mdastPlugins.splice(mdastPlugins.indexOf(first), 1);
        hastPlugins.splice(hastPlugins.indexOf(second), 1);
      }
      // tests/compatibility.mjs checks the bookmarks in chapters, whose headings are not known yet.
      for (const { file, line, href, target, id } of bookmarks) {
        if (targets.get(target)?.has(id) === false) problems.push({ file, line, message: `the link "${href}" leads to a heading that is not there` });
      }
      if (problems.length) {
        problems.sort((a, b) => Number(order.get(a.file)) - Number(order.get(b.file)) || (a.line ?? 0) - (b.line ?? 0));
        stop(problems.map(({ file, line, message }) => `${name}: ${file}:${line ? `${line}:` : ''} ${message}`), 'Pages that cannot go into the site:');
      }
    },
  };
}

/** The plugins of the Markdown processor that Astro is set up with. An integration adds its own to the
 * same lists. @param {import('astro').AstroConfig} config */
function pluginLists({ markdown: { processor } }) {
  const { mdastPlugins, hastPlugins } = /** @type {{ mdastPlugins?: unknown[], hastPlugins?: unknown[] }} */ (processor.options ?? {});
  if (processor.name !== 'satteri' || !mdastPlugins || !hastPlugins) throw Error('The pages of a project can only be checked in Sätteri, the Markdown processor');
  return { mdastPlugins, hastPlugins };
}
