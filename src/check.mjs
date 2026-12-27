// The check of a page, inside Astro's own rendering. The Markdown processor reads the page once. Then,
// before a plugin of the site adds anything, this one takes the result, lets parse5 read it as a
// browser would, and checks it. The checked tree goes back in place of the first one. So what is
// checked is what is written: nothing of the page gets past, whatever its Markdown looks like.
import { randomUUID } from 'node:crypto';
import { defaultTreeAdapter, serializeOuter } from 'parse5';
import { hastToHtml } from 'satteri';
import { attribute, elements, inspect, inspectEnds, parse, textOf } from './markup.mjs';
import { unseen } from './mistakes.mjs';

/** @typedef {import('satteri').HastNode} Node */
/** @typedef {import('satteri').MdastPluginDefinition} MarkdownPlugin */
/** @typedef {import('satteri').HastPluginDefinition} HtmlPlugin */
/** @typedef {(line: number, message: string) => void} Report Takes a line of the Markdown. */
/** @typedef {{ text: string, report: Report, mistakes: number, checked: boolean, titles: string[], headings: number[],
 *   link: (href: string, line: number) => string }} Page `headings` are the lines of those that Astro
 *   gives an address. `link` gives the address for a link, or reports it. */

/** No element can stand in more others than this. */
const deepest = 50;
/** The cells of all tables of a page. A short row gets all the cells that it lacks, so a small page
 * could make millions of them. */
const mostCells = 5000;
/** The characters of all code of a page that gets colours. The time for nested quotes grows with the
 * square of their length: up to 8 seconds for this many in a shell block, and 29 for twice as many. */
const mostColoured = 5000;
/** The languages of a code block. Before a new one, measure it: some contain others and are far slower. */
const plain = ['plaintext', 'text', 'txt'];
const languages = ['bash', 'console', 'diff', 'js', 'json', 'markdown', 'md', 'python', 'rust', 'sh', 'sparql', 'toml', 'ts', 'turtle', 'xml', 'yaml'];

/** Find an element that stands in too many others. @template {object} T @param {T} root
 * @param {(node: T) => readonly T[]|undefined} childrenOf Nothing for text and comments. */
function tooDeep(root, childrenOf) {
  const nodes = [{ node: root, depth: 0 }];
  for (let next = nodes.pop(); next; next = nodes.pop()) {
    const { node, depth } = next;
    const children = childrenOf(node);
    if (children && depth > deepest) return node;
    for (const child of children ?? []) nodes.push({ node: child, depth: depth + 1 });
  }
}

/** Check the options of a code block: the word names, a title, and lines to mark. The program that draws
 * the block knows more, and some of them can keep it busy for ever. It reads a backslash before a
 * quote as part of the title, so a title has none. No line is marked twice, which limits the work.
 * @param {string} meta @param {number} length The lines of the block. */
function checkOptions(meta, length) {
  const rest = meta.replace(/(?<!\S)(?:names|title="[^"\\]*"|\{\d+(?:-\d+)?(?:, ?\d+(?:-\d+)?)*\})(?!\S)/g, '').trim();
  if (rest || meta.search(unseen) >= 0) return `a code block cannot have the options ${meta}. There are names, title="…" and lines to mark, such as {1,3-5}`;
  let marked = 0;
  for (const [, first, last = first] of meta.replace(/"[^"]*"/g, '').matchAll(/(\d+)(?:-(\d+))?/g)) {
    if (Number(first) <= marked || Number(last) < Number(first) || Number(last) > length) return `the lines to mark, ${meta}, have to be in order and in the block, which has ${length}`;
    marked = Number(last);
  }
}

/** What Markdown says of a code block, as in ```sh title="x". @typedef {{ lang: string, meta?: string }} Block */
/** The place of an element that Markdown made, with its name, or of a piece of HTML. `met` says that the
 * element was found behind the mark. @typedef {{ line: number, made?: string, met?: boolean, block?: Block }} Mark */

/** @param {import('hast').Element} element @returns {Block|undefined} */
const blockOf = ({ data }) => {
  const { lang, meta } = /** @type {Partial<Block>} */ (data ?? {});
  return lang ? { lang, meta } : undefined;
};

/** Turn a checked tree into the shape that the processor gives any page. What Markdown made is an
 * element, and the site adds its parts to it: a link to a heading, a frame around code. What an author
 * wrote as HTML stays as it is. It goes on as HTML, but written out again from the checked tree.
 * @param {import('./markup.mjs').Parent} parent @param {(comment: string) => Mark|undefined} markOf
 * @param {number[]} headings Takes the lines of the headings that Markdown made. @returns {Node[]} */
function convert(parent, markOf, headings) {
  /** @type {Node[]} */
  const nodes = [];
  /** @type {Mark|undefined} */
  let mark;
  for (const node of parent.childNodes) {
    if (defaultTreeAdapter.isTextNode(node)) nodes.push({ type: 'text', value: node.value });
    // Comments end here, those of the author too.
    else if (defaultTreeAdapter.isCommentNode(node)) mark = markOf(node.data);
    else if (defaultTreeAdapter.isElementNode(node)) {
      if (mark?.made === node.tagName) {
        mark.met = true;
        if (/^h[1-6]$/.test(node.tagName)) headings.push(mark.line);
        const { class: names, ...properties } = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
        nodes.push({ type: 'element', tagName: node.tagName, children: /** @type {import('hast').ElementContent[]} */ (convert(node, markOf, headings)),
          properties: { ...properties, ...names !== undefined && { className: names.split(' ') } },
          ...mark.block && { data: mark.block } });
      } else {
        const alone = serializeOuter({ ...node, childNodes: [] });
        const end = alone.endsWith(`</${node.tagName}>`) ? `</${node.tagName}>` : '';
        nodes.push({ type: 'raw', value: alone.slice(0, alone.length - end.length) }, ...convert(node, markOf, headings), { type: 'raw', value: end });
      }
      // HTML in a list can end the list, and what it goes on with was not made by Markdown.
      mark = undefined;
    }
  }
  return nodes;
}

/** Check a page in the middle of its rendering. @param {Page} page */
export function pluginsFor(page) {
  /** Starlight lets the processor read directives, such as :name[text]{a=b}. They are no Markdown:
   * GitHub shows them as they are, and some of their text gets lost.
   * @param {Parameters<NonNullable<MarkdownPlugin['textDirective']>>[0]
   *   | Parameters<NonNullable<MarkdownPlugin['leafDirective']>>[0]
   *   | Parameters<NonNullable<MarkdownPlugin['containerDirective']>>[0]} node
   * @param {import('satteri').MdastVisitorContext} context */
  const directive = (node, context) => {
    const { start, end } = /** @type {import('satteri').Position} */ (node.position);
    const text = context.source.slice(start.offset, end.offset);
    // Alone, as in oce:canon1, it stays text.
    if (text === `:${node.name}`) return;
    page.report(start.line, `${/^[^\s[{]*/.exec(text)} begins a directive, which is not plain Markdown. A backslash before the colon makes it text`);
    // What the site makes of it would only give more mistakes.
    context.removeNode(node);
  };
  let cells = 0;
  let coloured = 0;
  /** Check a code block that Markdown made. @param {Block} block @param {string} text @param {number} line */
  const checkBlock = ({ lang, meta }, text, line) => {
    const mistake = meta && checkOptions(meta, text.trimEnd().split('\n').length);
    if (mistake) page.report(line, mistake);
    if (plain.includes(lang)) return;
    if (!languages.includes(lang)) page.report(line, `a code block cannot have the language ${lang}. There are ${[...languages, ...plain].join(', ')}`);
    const before = coloured;
    coloured += text.length;
    if (coloured > mostColoured && before <= mostColoured) page.report(line, `with this block, the page has ${coloured} characters of code with colours. At most ${mostColoured} are possible. A block of txt has none`);
  };
  /** @type {MarkdownPlugin} */
  const markdown = {
    name: 'project-page-markdown', options: { position: true },
    textDirective: directive, leafDirective: directive, containerDirective: directive,
    table(node, context) {
      cells += (node.align?.length ?? 0) * node.children.length;
      if (cells <= mostCells) return;
      page.report(node.position?.start.line ?? 1, `with this table, the page has ${cells} cells. At most ${mostCells} are possible`);
      context.removeNode(node);
    },
  };

  /** @type {HtmlPlugin} */
  const html = {
    name: 'project-page', options: { position: true },
    before(root, context) {
      if (context.source !== page.text) page.report(1, 'the page and what Astro reads of it are not the same');
      const children = check(root);
      page.checked = true;
      context.replaceNode(root, { type: 'root', children: /** @type {import('hast').RootContent[]} */ (children) });
    },
  };

  /** @param {Node} root @returns {Node[]} */
  function check(root) {
    const deep = tooDeep(root, node => 'children' in node ? node.children : undefined);
    if (deep) return page.report(deep.position?.start.line ?? 1, `more than ${deepest} lists, quotes or elements stand in each other`), [];

    // A comment before each element and each piece of HTML says which line it comes from. No page
    // can write such a comment itself, because its key is new each time.
    const key = randomUUID();
    /** @type {Mark[]} */
    const marks = [];
    /** @param {Node} node @returns {Node} */
    const marked = node => {
      if (!('children' in node)) return node;
      return /** @type {Node} */ ({ ...node, children: node.children.flatMap(child => {
        if (child.type !== 'element' && child.type !== /** @type {string} */ ('raw')) return [child];
        const line = child.position?.start.line ?? 1;
        const mark = child.type === 'element' ? { line, made: child.tagName, block: blockOf(child) } : { line };
        if (child.type === 'element' && mark.block) checkBlock(mark.block, child.children.map(text => text.type === 'text' ? text.value : '').join(''), line);
        return [{ type: 'comment', value: `${key} ${marks.push(mark) - 1}` }, marked(child)];
      }) });
    };
    const source = hastToHtml(marked({ type: 'root', children: /** @type {import('hast').Root} */ (root).children }));

    const places = [...source.matchAll(RegExp(`<!--${key} (\\d+)-->`, 'g'))].map(({ index, 1: mark }) => ({ index, line: marks[Number(mark)].line }));
    /** The line of the Markdown for a place in the HTML. @param {number} offset */
    const lineAt = offset => {
      let low = 0;
      for (let high = places.length; low < high;) {
        const middle = (low + high) >> 1;
        if (places[middle].index <= offset) low = middle + 1; else high = middle;
      }
      const { index, line } = places[low - 1] ?? { index: 0, line: 1 };
      return line + source.slice(index, offset).split('\n').length - 1;
    };
    /** @param {number} offset @param {string} message */
    const report = (offset, message) => page.report(lineAt(offset), message.replace(RegExp(`<!--${key} \\d+-->`, 'g'), ''));

    const tree = parse(source, report);
    const buried = tooDeep(/** @type {import('parse5').DefaultTreeAdapterTypes.Node} */ (tree), node => 'childNodes' in node ? node.childNodes : undefined);
    if (buried) return report(buried.sourceCodeLocation?.startOffset ?? 0, `more than ${deepest} lists, quotes or elements stand in each other`), [];
    inspect(tree, report);
    inspectEnds(tree, source, report);
    for (const element of elements(tree)) {
      const offset = element.sourceCodeLocation?.startOffset ?? 0;
      if (element.attrs.some(({ value }) => value.includes(key))) report(offset, `a tag of <${element.tagName}> does not end in its paragraph`);
      if (element.tagName === 'h1' && page.titles.push(textOf(element).replace(/\s+/g, ' ').trim()) > 1) report(offset, 'a page has only one title');
      if (element.tagName === 'code' && element.parentNode && 'tagName' in element.parentNode && element.parentNode.tagName === 'pre') {
        const [inner] = elements(element);
        // It could hide text from a reader, who would copy it with the rest.
        if (inner) report(inner.sourceCodeLocation?.startOffset ?? offset, `<${inner.tagName}> cannot stand in a code block`);
      }
      const href = element.tagName === 'a' && attribute(element, 'href');
      if (href) href.value = page.link(href.value, lineAt(offset));
    }
    if (page.mistakes) return [];
    const nodes = convert(tree, comment => comment.startsWith(key) ? marks[Number(comment.slice(key.length))] : undefined, page.headings);
    // A browser moves some elements, such as a heading that stands in a table and in no cell. The mark
    // stays behind, and the site would add nothing to the element: no link to a heading, no frame.
    for (const { line, made, met } of marks) if (made && !met) page.report(line, `<${made}> cannot stand here. The HTML around it would move it to another place`);
    return nodes;
  }
  return { markdown, html };
}
