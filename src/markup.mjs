// What a page of a project may contain. Such a page comes from a pull request in another repository,
// and Markdown lets HTML through. So nothing gets into the site that is not on a list here, and a
// real parser reads the HTML as a browser does: a search for patterns misses capital letters,
// encoded characters and broken tags.
import { defaultTreeAdapter, html as standard, parseFragment, serialize } from 'parse5';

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

/** For what the author wrote, as Markdown or as HTML. @type {Rules} */
export const written = {
  elements: new Map([...all(text, NS.HTML), ...all(drawing, NS.SVG)]),
  attributes: new Map(Object.entries(/** @type {Record<string, Record<string, RegExp>>} */ ({
    '*': {
      id: /^[a-z0-9]+(?:-[a-z0-9]+)*$/i, class: RegExp(`^(?:${classes})(?: (?:${classes}))*$`),
      title: anything, lang: /^[a-z-]+$/i, dir: /^(?:auto|ltr|rtl)$/, role: /^[a-z]+$/,
    },
    // src/pages.mjs checks where a link leads, because it knows the pages.
    a: { href: anything, ...each('data-footnote-ref data-footnote-backref', present) },
    code: { class: /^language-[\w+#.-]+$/ },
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

/** For a page as it goes into the site. Starlight has added its marks to headings and code by then,
 * and Expressive Code its frames, buttons, style sheet and script. Whoever wrote one of the things
 * on this list, it does no harm. @param {string} site The address of the site. @returns {Rules} */
export function finished(site) {
  /** @param {string} type */
  const asset = type => RegExp(`^${site}_astro/ec\\.[\\w-]+\\.${type}$`);
  const style = RegExp(`^(?:${align}|(?:--[\\w-]+:[\\w#.%-]+(?:;|$))+)$`);
  const attributes = new Map(written.attributes);
  for (const [name, more] of Object.entries(/** @type {Record<string, Record<string, RegExp>>} */ ({
    '*': { class: anything, style, 'data-pagefind-ignore': present },
    a: { href: RegExp(`^(?:#|https://|${site})`) },
    button: each('data-code data-copied', anything),
    code: { class: anything },
    link: { rel: /^stylesheet$/, href: asset('css') },
    pre: { 'data-language': anything },
    script: { type: /^module$/, src: asset('js') },
    td: { style }, th: { style },
  }))) attributes.set(name, { ...attributes.get(name), ...more });
  return { elements: new Map([...written.elements, ...all(['button', 'link', 'script'], NS.HTML)]), attributes };
}

/** Read HTML as a browser reads it in the middle of a page. @param {string} source @param {Report} [report] */
export function parse(source, report) {
  return parseFragment(defaultTreeAdapter.createElement('div', NS.HTML, []), source, {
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

/** Report everything that is not on the lists. @param {Parent} parent @param {Rules} rules @param {Report} report */
export function inspect(parent, rules, report) {
  for (const element of elements(parent)) {
    const { tagName, namespaceURI, attrs } = element;
    /** @param {string} message */
    const refuse = message => report(element.sourceCodeLocation?.startOffset ?? 0, `<${tagName}> ${message}`);
    const name = (namespaceURI === NS.SVG ? 'svg ' : '') + tagName;
    if (rules.elements.get(name) !== namespaceURI) {
      refuse('is not allowed');
      continue;
    }
    const known = { ...rules.attributes.get('*'), ...rules.attributes.get(name) };
    for (const { prefix, name: local, value } of attrs) {
      const full = prefix ? `${prefix}:${local}` : local;
      const rule = Object.hasOwn(known, full) ? known[full] : /^aria-[a-z]+$/.test(full) ? anything : undefined;
      if (!rule) refuse(`cannot have the attribute ${full}`);
      else if (!rule.test(value)) refuse(`cannot have ${full}="${value}"`);
    }
    // Without its type it would be a field to type in.
    if (tagName === 'input' && !attribute(element, 'type')) refuse('is only for a task list');
    if (tagName === 'script' && element.childNodes.length) refuse('is not allowed');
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
  inspect(tree, { ...written, elements: new Map(all(drawing, NS.SVG)) }, refuse);
}
