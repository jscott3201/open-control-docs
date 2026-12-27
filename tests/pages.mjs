// What a page of a project can do, and what stops the build. Such a page comes from a pull request in
// another repository, so each rule has an example that is refused and one that is accepted. Small
// projects in a temporary folder stand in for the real ones.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire, findPackageJSON } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'astro';
import { load } from 'cheerio';
import { readList, sidebarOf } from '../src/list.mjs';
import { readText } from '../src/names.mjs';
import { finishPage, projectPages, readPage } from '../src/pages.mjs';
import { git, gitOutside } from '../src/processes.mjs';
import { projectOf } from '../src/sources.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'site-pages-'));
// Astro finds its packages from the folder of a site, so this one stands in a folder that Git ignores.
mkdirSync('sources', { recursive: true });
const siteRoot = mkdtempSync(join('sources', 'test-pages-'));

/** @param {string} path @param {string | Uint8Array} content */
function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** A project with one release. @param {string} name @param {Record<string, string | Uint8Array>} files */
function release(name, files) {
  const root = join(scratch, name);
  gitOutside(scratch, 'init', '--quiet', '--template=', root);
  for (const [file, content] of Object.entries(files)) write(join(root, file), content);
  git(root, 'add', '--all');
  const identity = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false'];
  git(root, ...identity, 'commit', '--quiet', '--message', 'release');
  git(root, ...identity, 'tag', '--annotate', 'v1.2.3', '--message', 'release');
  return { name, root, repository: `https://github.com/owner/${name}`, tag: 'v1.2.3', commit: git(root, 'rev-parse', 'HEAD'), local: undefined };
}

const pages = [
  { file: 'guide/README.md', address: '/', layout: 'start', description: 'The start.' },
  { pages: [{ label: 'First', file: 'guide/first.md', address: '/start/first/', description: 'The first page.' }] },
  { label: 'More', pages: [{ label: 'Second', file: 'guide/second.md', address: '/more/second/', description: 'The second page.' }] },
];
const listed = { pages, chapters: ['README.md', 'design.md'], archive: ['old/note.md'], files: ['picture.svg', 'data.json'], unpublished: ['draft.md'] };
const picture = `<?xml version="1.0" encoding="UTF-8"?>
<!-- A line with an end. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><defs><marker id="end"><path d="M0 0L9 9"/></marker></defs>
  <path d="M0 0L9 9" stroke="#123" marker-end="url(#end)"/><text x="1" y="1" font-family="Arial, sans-serif">A</text></svg>
`;
const accepted = `# The first page of {{version}}

Release {{tag}} is commit \`{{commit}}\`, and the other project has {{other.tag}}. Written: \\{{version}}.

## A heading

Links: [second](second.md), [its heading](second.md#a-place), [here](#a-heading), [chapter](../design.md#any),
[file]({{file: src/run.rs}}), [other file]({{other.file: README.md}}#read) and <https://example.org/a?b=c#d>.

| Left | Right |
| :-- | --: |
| a | <kbd>S</kbd> |

- [x] done
- [ ] open

A note.[^1]

[^1]: The note itself.

<details>
<summary>More</summary>

Text with \`<script>\` in it, H<sub>2</sub>O.

</details>

<figure>
  <svg viewBox="0 0 9 9" role="img" aria-label="A line"><g class="wire"><path d="M0 0L9 9"/><circle r="1"/></g></svg>
  <figcaption>A line to <a href="second.md">the second page</a></figcaption>
</figure>

\`\`\`sh
echo '\${{ github.sha }}' {{version}} "<script>alert(1)</script>"
\`\`\`

\`\`\`sh names
git switch --detach refs/tags/{{tag}} # \\{{tag}}
\`\`\`

    {{indented}}

{{include: src/run.rs}}

{{other.include: README.md}}
`;
const fenced = '# Other\n\n```sh\n{{version}}\n```\n\n<script>alert(1)</script>\n';
const run = '//! ```\n//! {{version}} <script>alert(1)</script>\n//! ````\nfn main() {}\n';

const project = projectOf(release('sample', {
  'docs/site.json': JSON.stringify(listed), 'docs/guide/README.md': '# Start\n\n<div class="paths"><a href="first.md">First</a></div>\n',
  'docs/guide/first.md': accepted, 'docs/guide/second.md': '# Second\n\n## A place\n\n[First](first.md)\n',
  'docs/README.md': '# Chapters\n', 'docs/design.md': '# Design\n', 'docs/old/note.md': '# Note\n', 'docs/picture.svg': picture,
  'docs/data.json': '{}\n', 'docs/draft.md': '# Draft\n',
  '.gitignore': 'secret.txt\n', 'src/run.rs': run, 'src/bytes.bin': new Uint8Array([0xff, 0xfe, 0]),
}));
const other = projectOf(release('other', { 'README.md': fenced }));
write(join(scratch, 'outside.txt'), 'outside');
write(join(project.root, 'secret.txt'), 'secret');
for (const [link, target] of [['link-out.txt', '../outside.txt'], ['link-in.rs', 'src/run.rs'], ['link-git', '.git/config'],
  ['link-secret', 'secret.txt'], ['link-nowhere', 'missing'], ['link-folder', '..']]) {
  symlinkSync(target, join(project.root, link));
  project.files.add(link);
}
const list = readList(project);
/** @type {import('../src/pages.mjs').Guide} */
const guide = { origin: 'https://docs.example', site: '/open-control-docs/', section: 'sample/', project, projects: new Map([['sample', project], ['other', other]]), list };
const file = 'docs/guide/first.md';

/** Read a page and show each mistake with its line. @param {string} text */
const mistakes = text => readPage(text, file, guide).mistakes.map(({ line, message }) => `${line}: ${message}`);

/** @param {string} title @param {[name: string, accepted: string, refused: string[], message: RegExp][]} rules */
function check(title, rules) {
  for (const [name, good, bad, message] of rules) {
    assert.deepEqual(mistakes(`# Title\n\n${good}\n`), [], `Refused: ${name}`);
    for (const example of bad) {
      // The example stands on line 5, behind an include that adds lines of its own.
      const found = mistakes(`# Title\n\n{{include: src/run.rs}}\n\n${example}\n`);
      assert(found.length, `Accepted: ${name}: ${example}`);
      for (const mistake of found) assert.match(mistake, /^[5-9]: /, `${name}: ${example}`);
      assert(found.some(mistake => message.test(mistake)), `${name}: ${example}\n${found.join('\n')}`);
    }
  }
  console.log(`${title}: ${rules.map(([name]) => name).join('; ')}`);
}

try {
  assert.equal(createRequire(import.meta.url).resolve('satteri'),
    createRequire(/** @type {string} */ (findPackageJSON('@astrojs/markdown-satteri', findPackageJSON('astro', import.meta.url)))).resolve('satteri'),
    'The check of a page and Astro have to read Markdown alike. Set satteri in package.json to the version that Astro uses');

  check('Names', [
    ['only the known ones', '{{version}} {{ tag }} {{commit}}', ['{{verison}}', '{{Version}}', '{{}}', '{{version: x}}', '{{file}}', '`{{nope}}`', '{{constructor}}'], /unknown name/],
    ['only of known projects', '{{sample.tag}} {{other.version}}', ['{{missing.tag}}', '{{__proto__.tag}}', '{{other.nope}}'], /unknown name/],
    ['closed in the same line', 'a \\{{ b', ['{{', 'a {{version b', '{{version\n}}'], /\{\{ without \}\}/],
    ['a file of the project', '[x]({{file: src/run.rs}}) [y]({{file: link-in.rs}})', ['{{file: src/missing.rs}}', '{{file: Src/run.rs}}', '{{file: src}}', '{{file: secret.txt}}'], /has no file/],
    ['no path that leads out', '{{file: src/run.rs}}', ['{{file: ../outside.txt}}', '{{file: src/../../outside.txt}}', '{{file: /etc/passwd}}', '{{file: ./src/run.rs}}', '{{file: %2e%2e/outside.txt}}', '{{include: ../outside.txt}}', '{{include: .git/config}}'], /has no file/],
    ['no link that leads out', '{{include: link-in.rs}}', ['{{include: link-out.txt}}', '{{file: link-out.txt}}', '{{include: link-git}}', '{{include: link-secret}}', '{{include: link-nowhere}}', '{{include: link-folder}}'], /is a link that does not lead to a file/],
    ['an include alone in its paragraph', '{{include: src/run.rs}}', ['See {{include: src/run.rs}}', '- {{include: src/run.rs}}', '> {{include: src/run.rs}}', '<div>\n{{include: src/run.rs}}\n</div>', ' {{include: src/run.rs}}'], /a paragraph of its own/],
    ['an include of text', '{{include: src/run.rs}}', ['{{include: src/bytes.bin}}'], /not valid/],
    ['the word names only after a language', '```txt names\n{{tag}}\n```', ['```names\n{{tag}}\n```', '``` names\n{{tag}}\n```'], /after the language/],
    ['in code only with the word names', '```sh\n{{nope}} {{\n```\n\n    {{nope}}\n\n```sh title="the names here"\n{{nope}}\n```', ['```sh names\n{{nope}}\n```', '```sh title="x" names\n{{nope}}\n```'], /unknown name/],
  ]);

  check('HTML', [
    ['no element that is not on the list', '<kbd>S</kbd> <sub>2</sub>\n\n<details>\n<summary>x</summary>\n\ny\n\n</details>', [
      '<script>alert(1)</script>', '<ScRiPt src="https://example.org/x.js"></ScRiPt>', 'text <script>x</script>', '<iframe src="https://example.org"></iframe>',
      '<IFRAME srcdoc="&lt;script&gt;"></IFRAME>', '<object data="x"></object>', '<embed src="x">', '<img src="https://example.org/x.png">', '<image src="x">',
      '<video src="x"></video>', '<audio src="x"></audio>', '<style>a { background: url(https://example.org) }</style>', '<link rel="stylesheet" href="https://example.org/x.css">',
      '<meta http-equiv="refresh" content="0;url=https://example.org">', '<base href="https://example.org/">', '<form action="https://example.org"></form>',
      '<button>x</button>', '<textarea></textarea>', '<select></select>', '<template><script>x</script></template>', '<noscript><p>x</p></noscript>', '<math><mi>x</mi></math>',
      '<dialog open></dialog>', '<x-element></x-element>', '<plaintext>', '![x](https://example.org/x.png)', '![x](second.md)'], /is not allowed/],
    ['no attribute that holds code', '<p title="onclick">x</p>', ['<p onclick="x()">x</p>', '<p ONCLICK="x()">x</p>', '<details ontoggle=x() open><summary>x</summary></details>', '<svg onload="x()"></svg>',
      '<svg><path onfocus="x()"/></svg>', '<p\nonclick="x()">x</p>', '<div>\n<p/onclick="x()">x</p>\n</div>'], /cannot have the attribute on/],
    ['no attribute that loads, sends or moves', '<p lang="en" dir="ltr">x</p>', ['<p srcdoc="x">x</p>', '<a href="#title" target="_blank">x</a>', '<a href="#title" ping="https://example.org">x</a>', '<a href="#title" download>x</a>',
      '<p autofocus tabindex="1">x</p>', '<p contenteditable>x</p>', '<p slot="x">x</p>', '<p name="x">x</p>', '<p data-astro-prefetch>x</p>', '<p is="x-y">x</p>'], /cannot have the attribute/],
    ['no style of its own', '| a |\n| :-: |\n| b |', ['<p style="background: url(https://example.org)">x</p>', '<p style="position: fixed">x</p>', '<table><tr><td style="text-align: center; color: red">x</td></tr></table>'], /cannot have (?:the attribute )?style/],
    ['only the classes of the site', '<div class="paths"><span class="label port">x</span></div>', ['<div class="sl-hidden">x</div>', '<div class="paths header">x</div>', '<p id="a b">x</p>', '<p id="">x</p>'], /cannot have (?:class|id)=/],
    ['a drawing without script, link or address', '<svg viewBox="0 0 9 9"><g class="wire"><path d="M0 0" transform="rotate(45 1 1)" fill="none" marker-end="url(#x)"/></g><text x="1">a</text></svg>', [
      '<svg><script>x</script></svg>', '<svg><SCRIPT>x</SCRIPT></svg>', '<svg><a href="https://example.org"><text>x</text></a></svg>', '<svg><a xlink:href="javascript:x"><text>x</text></a></svg>', '<svg><use href="#x"/></svg>',
      '<svg><image href="https://example.org"/></svg>', '<svg><foreignObject><p>x</p></foreignObject></svg>', '<svg><animate attributeName="href" to="javascript:x"/></svg>', '<svg><set attributeName="x"/></svg>',
      '<svg><style>x</style></svg>', '<svg><path fill="url(https://example.org#x)"/></svg>', '<svg><path fill="image-set(x)"/></svg>', '<svg><path style="x"/></svg>',
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"></svg>', '<svg xml:base="https://example.org"></svg>', '<svg xlink:title="x"></svg>'], /is not allowed|cannot have/],
    ['no field except in a task list', '- [x] a\n- [ ] b', ['<input>', '<input type="text">', '<input type="image" src="x">', '<input disabled>'], /<input>/],
    ['every element closed', '<div>\n\nx\n\n</div>\n\n<br>\n<hr/>', ['<div>\n\nx', '<b>x', '<div/>', '<figure><svg></figure>'], /is not closed/],
    ['nothing that a browser would have to repair', '<p title="a &amp; b">x</p>', ['<p title="a" title="b">x</p>', '<p a"b>x</p>', '<![CDATA[x]]>', '<?php x ?>'], /broken HTML/],
    ['no box of Starlight', 'a: b\n\n> note', [':::note\nx\n:::', '> :::tip\n> x\n> :::'], /:::, a box of Starlight/],
  ]);

  check('Links', [
    ['no address that runs or holds something', '[x](https://example.org/javascript:x)', ['[x](javascript:alert(1))', '[x](JaVaScRiPt:alert(1))', '<a href="javascript:alert(1)">x</a>', '<a href=" &#106;avascript&colon;x">x</a>', '<a href="java\nscript:x">x</a>', '<a href="java&Tab;script:x">x</a>',
      '<a href="&#1;javascript:x">x</a>', '[x](data:text/html,x)', '[x](vbscript:x)', '[x](blob:x)', '[x](file:///etc/passwd)', '[x](mailto:a@example.org)', '[x](http://example.org)', '[x][r]\n\n[r]: javascript:x'], /a link cannot lead to/],
    ['another site only in the plain form', '[x](https://example.org/a%20b)', ['[x](//example.org)', '[x](https:example.org)', '[x](https://user@example.org)', '[x](https://user:pass@example.org/)', '<a href="\\\\example.org">x</a>', '<a href="https:\\\\example.org">x</a>', '[x](https://)'], /has to start with https|has no valid address|leads to no file/],
    ['a page of this site only by its file', '[x](second.md) [y](../README.md) [z](./second.md#a)', ['[x](https://docs.example/open-control-docs/sample/)', '[x](https://DOCS.example/open-control-docs)'], /leads to this site/],
    ['no dead link', '[x](%73econd.md)', ['[x](missing.md)', '[x](second)', '[x](/docs/guide/second.md)', '[x](/second.md)', '[x](../../../outside.txt)', '[x](../draft.md)', '[x](%zz.md)', '[x]()', '[x](second.md?x)', '[x](../../src)'], /leads to|names no file|no valid address/],
    ['a file that is not on the site by its name', '[x]({{file: src/run.rs}})', ['[x](../../src/run.rs)', '[x](../site.json)'], /Write \{\{file: (?:src\/run\.rs|docs\/site\.json)\}\}/],
  ]);

  writeFileSync(join(project.root, 'secret.txt'), 'a\r\nb\rc');
  assert.equal(readText(join(project.root, 'secret.txt')), 'a\nb\nc', 'Every kind of line end counts as one line');

  // The title comes first, so these are pages of their own.
  for (const [text, expected] of /** @type {const} */ ([
    ['Text\n\n# Title\n', ['1: a page has to start with its title: # Title']], ['', ['1: a page has to start with its title: # Title']], ['---\ntitle: x\n---\n\n# Title\n', ['1: a page has to start with its title: # Title']],
    ['## Title\n', ['1: a page has to start with its title: # Title']], ['# Title\n\n# Another\n', ['3: a page has only one title']], ['# Title\n\n<h1>x</h1>\n', ['3: a page has only one title']],
    ['# Title\n\n{{nope}}\n\n[x](missing.md)\n\n<b>\n', [/^3: unknown name/, /^5: the link/, /^7: <b> is not closed/]],
  ])) {
    const found = mistakes(text);
    assert.equal(found.length, expected.length, found.join('\n'));
    expected.forEach((message, i) => typeof message === 'string' ? assert.equal(found[i], message) : assert.match(found[i], message));
  }
  console.log('Titles: exactly one, at the start; every mistake of a page is reported at once, with its line');

  /** @param {string} [name] */
  const withoutFile = name => ({ ...project, files: new Set([...project.files].filter(entry => entry !== name)) });
  /** @type {[string, (list: any) => any, RegExp, import('../src/sources.mjs').Project?][]} */
  const lists = [
    ['an unknown field of the list', data => ({ ...data, page: [] }), /the list: unknown field "page"/],
    ['an unknown field of a page', data => { data.pages[0].titel = 'x'; }, /pages\[0\]: unknown field "titel"/],
    ['an unknown field of a group', data => { data.pages[1].title = 'x'; }, /pages\[1\]: unknown field "title"/],
    ['a label outside a group', data => { data.pages[0].label = 'x'; }, /pages\[0\]: unknown field "label"/],
    ['a page without a label in a group', data => { delete data.pages[1].pages[0].label; }, /pages\[1\]\.pages\[0\]: needs the field "label"/],
    ['a page without a description', data => { delete data.pages[0].description; }, /needs the field "description"/],
    ['a group in a group', data => { data.pages[1].pages[0] = { pages: [] }; }, /pages\[1\]\.pages\[0\]: unknown field "pages"/],
    ['a page twice', data => { data.unpublished.push('guide/first.md'); }, /unpublished\[1\]: "guide\/first\.md" is listed twice/],
    ['an address twice', data => { data.pages[1].pages[0].address = '/'; }, /pages\[1\]\.pages\[0\]\.file: the address \/ is listed twice/],
    ['the address of a chapter twice', data => { data.archive.push('index.md'); }, /the address \/docs\/index\.html is listed twice/, { ...project, files: new Set([...project.files, 'docs/index.md']) }],
    ['a file outside the folder', data => { data.unpublished.push('../src/run.rs'); }, /has to be a path in docs\//],
    ['a file outside the project', data => { data.unpublished.push('../../outside.txt'); }, /has to be a path in docs\//],
    ['another way to write a path', data => { data.pages[0].file = 'guide/../guide/README.md'; }, /has to be a path in docs\//],
    ['a character that an address would escape', data => { data.unpublished.push('a b.md'); }, /has a character other than/],
    ['a listed file that is missing', () => undefined, /docs\/guide\/second\.md is missing/, withoutFile('docs/guide/second.md')],
    ['a file that is not listed', data => { data.unpublished = []; }, /not on the list: docs\/draft\.md/],
    ['a link in place of a page', data => { data.pages[0].file = 'link.md'; data.unpublished.push('guide/README.md'); }, /has to be a file, not a link/, { ...project, files: new Set([...project.files, 'docs/link.md']) }],
    ['a page that is not Markdown', data => { data.pages[0].file = 'data.json'; }, /has to end in \.md/],
    ['a file of a kind that runs', data => { data.files.push('page.html'); }, /has to end in/, { ...project, files: new Set([...project.files, 'docs/page.html']) }],
    ['an address outside the section', data => { data.pages[0].address = '/../other/'; }, /\.address: has to start and end with/],
    ['an address with capitals', data => { data.pages[0].address = '/Start/'; }, /\.address: has to start and end with/],
    ['an address without its last slash', data => { data.pages[0].address = '/start'; }, /\.address: has to start and end with/],
    ['an address in the Rust reference', data => { data.pages[0].address = '/api/x/'; }, /belongs to the Rust reference/],
    ['an unknown layout', data => { data.pages[0].layout = '../Layout.astro'; }, /layout: has to be one of: start/],
    ['a name in a text', data => { data.pages[0].description = 'Release {{tag}}'; }, /cannot use names/],
    ['a text that is not text', data => { data.pages[0].description = { toString: 'x' }; }, /has to be a line of text/],
    ['two groups of one name', data => { data.pages[1].label = 'More'; }, /the group "More" is listed twice/],
    ['two groups without a name', data => { delete data.pages[2].label; }, /only one group can be without a label/],
    ['an empty group', data => { data.pages.push({ label: 'x', pages: [] }); }, /a group needs a page/],
    ['a list that is not one', () => [], /has to be an object/],
  ];
  const listPath = join(project.root, 'docs/site.json');
  symlinkSync('guide/first.md', join(project.root, 'docs/link.md'));
  for (const extra of ['docs/page.html', 'docs/index.md']) write(join(project.root, extra), '');
  for (const [name, change, message, changed = project] of lists) {
    const data = structuredClone(listed);
    writeFileSync(listPath, JSON.stringify(change(data) ?? data));
    assert.throws(() => readList(changed), message, name);
  }
  writeFileSync(listPath, '{ "pages": [');
  assert.throws(() => readList(project), /sample: docs\/site\.json: .*JSON/);
  writeFileSync(listPath, '{ "pages": [], "__proto__": {} }');
  assert.throws(() => readList(project), /unknown field "__proto__"/);
  writeFileSync(listPath, JSON.stringify(listed));
  assert.throws(() => readList(withoutFile('docs/site.json')), /has no file docs\/site\.json/);
  console.log(`List: ${lists.map(([name]) => name).join('; ')}; broken JSON: refused`);

  for (const drawing of ['<svg onload="x()"></svg>', '<svg><script>x</script></svg>', '<svg><a href="https://example.org"/></svg>', '<p>x</p>', '<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>',
    '<?xml-stylesheet href="https://example.org/x.css"?><svg></svg>', '<svg><![CDATA[<script>x</script>]]></svg>', '<svg xmlns:x="http://www.w3.org/1999/xhtml"><x:script>x</x:script></svg>']) {
    writeFileSync(join(project.root, 'docs/picture.svg'), drawing);
    assert.throws(() => readList(project), /sample: docs\/picture\.svg: /, drawing);
  }
  writeFileSync(join(project.root, 'docs/picture.svg'), picture);
  assert.deepEqual(readList(project).addresses, list.addresses);
  console.log('Drawings in files of their own: scripts, links, entities, style sheets and hidden text refused');

  // The second check does not trust the first one.
  for (const html of ['<p onclick="x()">x</p>', '<script>x</script>', '<script type="module" src="https://example.org/x.js"></script>', '<script type="module" src="/open-control-docs/_astro/other.js"></script>',
    '<link rel="stylesheet" href="https://example.org/x.css">', '<p style="background:url(x)">x</p>', '<p style="--x:url(https://example.org)">x</p>', '<img src="x">', '<svg><style><img src=x onerror=x()></style></svg>']) {
    assert.throws(() => finishPage(html, file, guide), /after the site's own additions, /, html);
  }
  /** Load the pages without Astro. @param {(text: string) => string} render @param {typeof guide} [changed] */
  const loadPages = async (render, changed = guide) => {
    const store = new Map([['index', {}], ['sample', {}], ['sample/old', {}], ['samples', {}]]);
    const context = { config: { root: new URL(`file://${scratch}/`) }, store: { keys: () => [...store.keys()], delete: store.delete.bind(store), set: (/** @type {{ id: string }} */ entry) => store.set(entry.id, entry) },
      parseData: async (/** @type {{ data: unknown }} */ { data }) => data, renderMarkdown: async (/** @type {string} */ text) => ({ html: render(text), metadata: {} }) };
    await projectPages({ name: 'none', load: async () => {} }, changed).load(/** @type {any} */ (context));
    return [...store.keys()];
  };
  const targets = '<h2 id="a-heading">x</h2><p id="user-content-fn-1">x</p><p id="user-content-fnref-1">x</p>';
  await assert.rejects(loadPages(() => targets), { message: `Pages that cannot go into the site:\nsample: ${file}:7: the link "second.md#a-place" leads to a heading that is not there` });
  await assert.rejects(loadPages(() => '<iframe></iframe>'), /sample: docs\/guide\/README\.md: after the site's own additions, <iframe> is not allowed\n.*first\.md/s);
  assert.deepEqual(await loadPages(() => `${targets}<h2 id="a-place">x</h2>`), ['index', 'samples', 'sample', 'sample/start/first', 'sample/more/second']);
  console.log('Finished pages: checked once more; dead headings refused; the pages of the list replace those of the section and no others');

  // And a real site, built from the accepted examples.
  git(project.root, 'clean', '--quiet', '--force', 'docs');
  write(join(siteRoot, 'src/content.config.mjs'), `
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { projectPages } from '../../../src/pages.mjs';
import { readList } from '../../../src/list.mjs';
import { projectOf } from '../../../src/sources.mjs';
const [project, other] = ${JSON.stringify([project, other].map(({ name, root, repository, tag, pinned }) => ({ name, root, repository, tag, commit: pinned })))}.map(projectOf);
const guide = { origin: 'https://docs.example', site: '/open-control-docs/', section: 'sample/', project, projects: new Map([['sample', project], ['other', other]]), list: readList(project) };
export const collections = { docs: defineCollection({ loader: projectPages(docsLoader(), guide), schema: docsSchema({ extend: z.object({ layout: z.enum(['start']).optional() }) }) }) };
`);
  write(join(siteRoot, 'src/content/docs/index.md'), '---\ntitle: Home\n---\nHome\n');
  write(join(siteRoot, 'src/content/docs/sample/old.md'), '---\ntitle: Old\n---\nOld\n');
  const { default: starlight } = await import('@astrojs/starlight');
  /** @param {string} name */
  const component = name => fileURLToPath(new URL(`../src/${name}.astro`, import.meta.url));
  await build({
    root: siteRoot, configFile: false, logLevel: 'warn', site: 'https://docs.example', base: '/open-control-docs/', trailingSlash: 'always',
    integrations: [starlight({ title: 'Sample', pagefind: false, sidebar: sidebarOf(list, 'sample/', 'Sample 1.2.3'), markdown: { processedDirs: [join(project.root, 'docs')] },
      expressiveCode: { defaultProps: { wrap: true, preserveIndent: false } }, components: { Hero: component('Welcome'), MarkdownContent: component('Content') } })],
  });
  /** @param {string} path */
  const built = path => load(readFileSync(join(siteRoot, 'dist/sample', path, 'index.html'), 'utf8'));
  const $ = built('start/first');
  const main = $('main');
  assert.equal($('h1').text(), 'The first page of 1.2.3');
  assert.equal($('h1').length, 1);
  assert.equal($('title').text(), 'The first page of 1.2.3 | Sample');
  assert.equal($('meta[name=description]').attr('content'), 'The first page.');
  assert.match(main.text(), new RegExp(`Release v1\\.2\\.3 is commit ${project.commit}, and the other project has v1\\.2\\.3\\. Written: \\{\\{version\\}\\}\\.`));
  const blob = `https://github.com/owner/sample/blob/${project.pinned}/src/run.rs`;
  assert.deepEqual(main.find('.sl-markdown-content a').map((_, a) => $(a).attr('href')).get(), [
    '#a-heading', '/open-control-docs/sample/more/second/', '/open-control-docs/sample/more/second/#a-place', '#a-heading', '/open-control-docs/sample/docs/design.html#any',
    blob, `https://github.com/owner/other/blob/${other.pinned}/README.md#read`, 'https://example.org/a?b=c#d', '#user-content-fn-1', '/open-control-docs/sample/more/second/', '#footnote-label', '#user-content-fnref-1']);
  const code = main.find('pre').map((_, pre) => $(pre).find('.ec-line').map((_, line) => $(line).text().replace(/\n$/, '')).get().join('\n')).get();
  assert.deepEqual(code, [`echo '\${{ github.sha }}' {{version}} "<script>alert(1)</script>"`, 'git switch --detach refs/tags/v1.2.3 # {{tag}}', '{{indented}}', run.trimEnd(), fenced.trimEnd()]);
  assert.deepEqual(main.find('figure .title').map((_, title) => $(title).text()).get().filter(Boolean), ['src/run.rs', 'other: README.md']);
  assert.equal(main.find('.sl-heading-wrapper h2#a-heading').length, 1, 'A heading has no link of its own');
  assert.equal(main.find('td[style="text-align: right"] kbd').length, 1);
  assert.equal(main.find('input[type=checkbox][disabled]').length, 2);
  assert.equal(main.find('details p code').text(), '<script>');
  assert.equal(main.find('figure > svg path').attr('d'), 'M0 0L9 9');
  assert.deepEqual(main.find('script').map((_, script) => $(script).attr('src')).get().filter(src => !/^\/open-control-docs\/_astro\/ec\./.test(src)), []);
  assert.deepEqual($('nav.sidebar a[href*="/sample/"]').map((_, a) => `${$(a).closest('ul').closest('li').find('.group-label').text().trim()}: ${$(a).text().trim()}`).get(), ['Sample 1.2.3: First', 'More: Second']);
  const start = built('');
  assert.equal(start('.welcome.page h1#_top').text(), 'Start');
  assert.equal(start('h1').length, 1);
  assert.equal(start('.welcome.page .paths a').attr('href'), '/open-control-docs/sample/start/first/');
  assert.throws(() => built('old'), /ENOENT/);
  console.log(`A site built from the accepted examples of ${basename(project.root)}: names, links, code, headings, left column and start page`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
  rmSync(siteRoot, { recursive: true, force: true });
}
