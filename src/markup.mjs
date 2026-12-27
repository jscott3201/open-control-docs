// What a page of a project may contain. Such a page comes from a pull request in another repository,
// and Markdown lets HTML through. So nothing gets into the site that is not on a list here, and a
// real parser reads the HTML as a browser does: a search for patterns misses capital letters,
// encoded characters and broken tags.
import { defaultTreeAdapter, html as standard, parseFragment, serialize } from 'parse5';
import { codeOf, unseen, unseenInCode } from './mistakes.mjs';

export { serialize };
/** @typedef {import('parse5').DefaultTreeAdapterTypes.ParentNode} Parent */
/** @typedef {import('parse5').DefaultTreeAdapterTypes.Element} Element */
/** Takes a place in the HTML and what is wrong there. @typedef {(offset: number, message: string) => void} Report */
/** The elements with their namespaces, and the values that each attribute can have. The attributes
 * under '*' are for every element. One that starts with aria- can have any value.
 * @typedef {{ elements: Map<string, string>, attributes: Map<string, Record<string, RegExp>> }} Rules */

const { NS } = standard;
const anything = /^[^]*$/;
const number = /^\d+$/;
const present = /^$/;
/** @param {string} names */
const words = names => names.trim().split(/\s+/);
/** @param {string} names @param {RegExp} rule @returns {Record<string, RegExp>} */
const each = (names, rule) => Object.fromEntries(words(names).map(name => [name, rule]));
/** @param {string[]} names @param {string} space */
const all = (names, space) => names.map(name => /** @type {const} */ ([name, space]));

const text = words(`a abbr b blockquote br caption cite code col colgroup dd del details dfn div dl dt em
  figcaption figure h1 h2 h3 h4 h5 h6 hr i input ins kbd li mark nav ol p pre q s samp section small span
  strong sub summary sup table tbody td tfoot th thead time tr ul var wbr`);
const single = new Set(words('br col hr input wbr'));
const drawing = words(`circle defs desc ellipse g line marker path polygon polyline rect svg text title
  tspan`).map(name => `svg ${name}`);
// The classes that the site offers to a page, and those that Markdown gives to footnotes and task lists.
const classes = words(`label paths port start symbol wire
  contains-task-list data-footnote-backref footnotes sr-only task-list-item`).join('|');

const align = 'text-align: (?:left|center|right)';
const cell = { ...each('colspan rowspan', number), scope: /^(?:col|row)(?:group)?$/, style: RegExp(`^${align}$`) };
// A drawing loads nothing. The only address in it is that of one of its own parts.
const paint = /^(?:[\w\s.,#%+-]*|url\(#[\w-]+\))$/;
const shape = {
  ...each(`cx cy d fill fill-opacity font-family font-size font-style font-weight height marker-end marker-mid
    marker-start markerHeight markerUnits markerWidth opacity orient points preserveAspectRatio r refX refY
    rx ry stroke stroke-dasharray stroke-linecap stroke-linejoin stroke-opacity stroke-width text-anchor
    viewBox width x x1 x2 y y1 y2`, paint),
  transform: /^(?:(?:matrix|rotate|scale|skewX|skewY|translate)\([\d\s.,e+-]*\)[\s,]*)*$/,
};

/** For what an author wrote, as Markdown or as HTML. @type {Rules} */
const written = {
  elements: new Map([...all(text, NS.HTML), ...all(drawing, NS.SVG)]),
  attributes: new Map(Object.entries(/** @type {Attributes} */ ({
    '*': {
      // The second form is Markdown's own, for a footnote.
      id: /^(?:[a-z0-9]+(?:-[a-z0-9]+)*|user-content-fn(?:ref)?-\S+)$/i, class: RegExp(`^(?:${classes})(?: (?:${classes}))*$`),
      title: anything, lang: /^[a-z-]+$/i, dir: /^(?:auto|ltr|rtl)$/, role: /^[a-z]+$/,
    },
    // src/pages.mjs checks where a link leads, because it knows the pages.
    a: { href: anything, ...each('data-footnote-ref data-footnote-backref', present) },
    code: { class: /^language-\S+$/ },
    col: { span: number }, colgroup: { span: number },
    details: { open: present },
    input: { type: /^checkbox$/, checked: present, disabled: present },
    li: { value: number }, ol: { start: number, reversed: present },
    section: { 'data-footnotes': present },
    td: cell, th: cell,
    time: { datetime: /^[\w\s.:+-]+$/ },
    ...Object.fromEntries(drawing.map(name => [name, shape])),
    'svg svg': { ...shape, xmlns: /^http:\/\/www\.w3\.org\/2000\/svg$/ },
  }))),
};

/** @typedef {Record<string, Record<string, RegExp>>} Attributes The attributes of each element. */

/** The parts that the site adds to a page. Each stands below an element with a class that no author can
 * use, because the lists above do not have it. So these are for the site's own programs alone: a page
 * that brings such a part itself is refused before they run.
 * @param {string} site The address of the site. @returns {{ code: Rules, heading: Rules, anchor: Rules }} */
function additions(site) {
  /** @param {string} type */
  const asset = type => RegExp(`^${site}_astro/ec\\.[\\w-]+\\.${type}$`);
  /** @param {Attributes} attributes @returns {Rules} */
  const html = attributes => ({ elements: new Map(all(Object.keys(attributes), NS.HTML)), attributes: new Map(Object.entries(attributes)) });
  /** @param {string} names */
  const only = names => RegExp(`^(?:${words(names).join('|')})(?: |$)`);
  const colours = { style: /^(?:--[\w-]+:[\w#.%-]+(?:;|$))+$/ };
  return {
    // Expressive Code: the frame, the lines with their colours, the button that copies them.
    code: html({
      div: { class: only('expressive-code ec-line code copy gutter'), 'aria-live': /^polite$/ },
      link: { rel: /^stylesheet$/, href: asset('css') },
      script: { type: /^module$/, src: asset('js') },
      figure: { class: only('frame') }, figcaption: { class: only('header') },
      pre: { class: only('wrap'), 'data-language': anything, dir: /^ltr$/, tabindex: /^0$/, ...colours },
      code: {}, mark: {},
      span: { class: only('title sr-only indent'), ...colours },
      button: { title: anything, 'data-code': anything, 'data-copied': anything },
    }),
    // Starlight: a box around each heading, and a link to it.
    heading: html({ div: { class: /^sl-heading-wrapper level-h[1-6]$/ } }),
    anchor: { elements: new Map([...all(['a', 'span'], NS.HTML), ...all(['svg svg', 'svg path'], NS.SVG)]), attributes: new Map(Object.entries(/** @type {Attributes} */ ({
      a: { class: only('sl-anchor-link'), href: /^#/ },
      span: { class: only('sl-anchor-icon sr-only'), 'aria-hidden': /^true$/, 'data-pagefind-ignore': present },
      'svg svg': shape, 'svg path': shape,
    }))) },
  };
}

/** Text of a page can say anything there. */
const described = /^aria-[a-z]+$/;

/** Read HTML as a browser reads it in the middle of a page. An element such as <b> that is not closed is
 * opened again in each paragraph after it, so a small page could make millions. Counting stops that.
 * @param {string} source @param {Report} [report] @param {number} [limit] */
export function parse(source, report, limit = 10_000) {
  let count = 0;
  /** @type {typeof defaultTreeAdapter} */
  const treeAdapter = { ...defaultTreeAdapter, createElement(...element) {
    if (++count > limit) throw Error(`there are more than ${limit} elements`);
    return defaultTreeAdapter.createElement(...element);
  } };
  return parseFragment(defaultTreeAdapter.createElement('div', NS.HTML, []), source, {
    treeAdapter,
    sourceCodeLocationInfo: true,
    onParseError: report && (error => report(error.startOffset, `broken HTML: ${error.code}`)),
  });
}

/** @param {Parent} parent @returns {Generator<Element>} */
export function* elements(parent) {
  for (const node of parent.childNodes) {
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    yield node;
    yield* elements(node);
  }
}

/** @param {Element} element @param {string} name */
export const attribute = (element, name) => element.attrs.find(attr => attr.name === name && !attr.prefix);

/** @param {Parent} parent @returns {string} */
export function textOf(parent) {
  return parent.childNodes.map(node => defaultTreeAdapter.isTextNode(node) ? node.value
    : defaultTreeAdapter.isElementNode(node) ? textOf(node) : '').join('');
}

/** Report what the rules do not allow in one element. @param {Element} element @param {Rules} rules @param {(message: string) => void} report */
function inspectElement({ tagName, namespaceURI, attrs, childNodes }, rules, report) {
  /** @param {string} message */
  const refuse = message => report(`<${tagName}> ${message}`);
  const name = (namespaceURI === NS.SVG ? 'svg ' : '') + tagName;
  if (rules.elements.get(name) !== namespaceURI) return refuse('is not allowed');
  const known = { ...rules.attributes.get('*'), ...rules.attributes.get(name) };
  for (const { prefix, name: local, value } of attrs) {
    const full = prefix ? `${prefix}:${local}` : local;
    const rule = Object.hasOwn(known, full) ? known[full] : rules.attributes.has('*') && described.test(full) ? anything : undefined;
    if (!rule) refuse(`cannot have the attribute ${full}`);
    else if (!rule.test(value)) refuse(`cannot have ${full}="${value}"`);
  }
  // Without its type it would be a field to type in.
  if (tagName === 'input' && !attrs.some(attr => attr.name === 'type')) refuse('is only for a task list');
  if (tagName === 'script' && childNodes.length) refuse('is not allowed');
}

/** Report everything in a page that an author cannot write. @param {Parent} parent @param {Report} report @param {boolean} [inCode] */
export function inspect(parent, report, inCode = false) {
  for (const node of parent.childNodes) {
    const offset = node.sourceCodeLocation?.startOffset ?? 0;
    const texts = defaultTreeAdapter.isTextNode(node) ? [node.value] : defaultTreeAdapter.isElementNode(node) ? node.attrs.map(({ value }) => value) : [];
    for (const [character] of texts.join('').matchAll(inCode ? unseenInCode : unseen)) {
      if (!'\n\t'.includes(character)) report(offset, `the character ${codeOf(character)} cannot be seen, and is not allowed${inCode ? ' in code' : ''}`);
    }
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    inspectElement(node, written, message => report(offset, message));
    inspect(node, report, inCode || node.tagName === 'code' || node.tagName === 'pre');
  }
}

/** Check a page as it goes into the site. What the site added is allowed where the site puts it, and
 * the rest has to follow the rules for an author. @param {Parent} parent @param {string} site */
export function inspectFinished(parent, site) {
  const added = additions(site);
  // The heading step makes the id of a heading from its text. src/pages.mjs refuses the reserved ones.
  const heading = { elements: written.elements, attributes: new Map([...written.attributes,
    ...words('h1 h2 h3 h4 h5 h6').map(name => /** @type {const} */ ([name, { id: /^\S+$/ }]))]) };
  /** @param {string} message @returns {never} */
  const refuse = message => { throw Error(`after the site's own additions, ${message}`); };
  /** @param {Parent} node @param {Rules} [inherited] */
  const walk = (node, inherited) => {
    for (const element of node.childNodes) {
      if (!defaultTreeAdapter.isElementNode(element)) continue;
      const kind = attribute(element, 'class')?.value ?? '';
      const part = inherited ?? (kind === 'expressive-code' ? added.code : kind === 'sl-anchor-link' ? added.anchor : undefined);
      inspectElement(element, part ?? (kind.startsWith('sl-heading-wrapper ') ? added.heading : heading), refuse);
      if (kind === 'expressive-code') inspectCopy(element, refuse);
      walk(element, part);
    }
  };
  walk(parent);
}

/** The button of a code block copies lines that the block shows, and no others. It leaves out the
 * comments of a shell command. @param {Element} block @param {(message: string) => void} refuse */
function inspectCopy(block, refuse) {
  const all = [...elements(block)];
  const shown = new Set(all.filter(element => attribute(element, 'class')?.value.split(' ').includes('ec-line')).map(line => textOf(line).trim()));
  for (const element of all) {
    // Expressive Code writes a line end in this attribute as U+007F.
    for (const line of attribute(element, 'data-code')?.value.split('\u007f') ?? []) {
      if (line.trim() && !shown.has(line.trim())) refuse(`the button of a code block copies "${line}", which the block does not show`);
    }
  }
}

/** Report each element that is opened and not closed. @param {Parent} parent @param {string} source @param {Report} report */
export function inspectEnds(parent, source, report) {
  for (const { tagName, namespaceURI, sourceCodeLocation: place } of elements(parent)) {
    if (!place?.startTag || place.endTag || single.has(tagName)) continue;
    // Only in a drawing does <path/> have no end tag. A browser reads <div/> as <div>.
    if (namespaceURI === NS.SVG && source[place.startTag.endOffset - 2] === '/') continue;
    report(place.startOffset, `<${tagName}> is not closed`);
  }
}

/** Check a drawing in a file of its own. A browser that opens the file reads it as XML, where more can
 * be hidden than in HTML, and would run a script in it as one of the site. @param {string} source */
export function checkDrawing(source) {
  /** @type {Report} */
  const refuse = (_, message) => { throw Error(message); };
  const body = source.replace(/^<\?xml version="1\.0"(?: encoding="utf-8")?\s*\?>/i, '');
  if (/<(?:\?|!(?!--))/.test(body)) throw Error('only elements, text and comments are allowed');
  const tree = parse(body, refuse);
  inspect(tree, refuse);
  for (const { namespaceURI, tagName } of elements(tree)) if (namespaceURI !== NS.SVG) throw Error(`<${tagName}> is not allowed`);
}
