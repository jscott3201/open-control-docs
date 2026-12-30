// What a page of a project can do, and what stops the build. Such a page comes from a pull request in
// another repository, so each rule has an example that is refused and one that is accepted. Small
// projects in a temporary folder stand in for the real ones.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire, findPackageJSON } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../astro.config.mjs';
import starlight from '@astrojs/starlight';
import { build, sync } from 'astro';
import { load } from 'cheerio';
import { markdownToHtml } from 'satteri';
import { checkReferences } from '../src/api.mjs';
import { readList, sidebarOf } from '../src/list.mjs';
import { firstOf, logLine, unseen } from '../src/mistakes.mjs';
import { readText } from '../src/names.mjs';
import { finishPage, projectPages } from '../src/pages.mjs';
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
  const commit = git(root, 'rev-parse', 'HEAD');
  return { name, root, repository: `https://github.com/owner/${name}`, tag: 'v1.2.3', commit, checkout: commit, trial: false, local: undefined };
}

const pages = [
  { file: 'guide/README.md', address: '/', layout: 'start', description: 'The start.' },
  { pages: [{ label: 'First', file: 'guide/first.md', address: '/start/first/', description: 'The first page.' }] },
  { label: 'More', pages: [{ label: 'Second', file: 'guide/second.md', address: '/more/second/', description: 'The second page.' }, { label: 'Code', file: 'guide/code.md', address: '/more/code/', description: 'Code.' },
    { label: 'Forms', file: 'guide/forms.md', address: '/more/forms/', description: 'Forms.' }] },
];
const listed = { pages, chapters: ['README.md', 'design.md'], archive: ['old/note.md'], files: ['picture.svg', 'data.json'], unpublished: ['draft.md'] };
const picture = `<?xml version="1.0" encoding="UTF-8"?>
<!-- A line with an end. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><defs><marker id="end"><path d="M0 0L9 9"/></marker></defs>
  <path d="M0 0L9 9" stroke="#123" marker-end="url(#end)"/><text x="1" y="1" font-family="Arial, sans-serif">A</text></svg>
`;
const accepted = `# The first page of {{version}}

Release {{tag}} is commit \`{{commit}}\`, and the other project has {{other.tag}}. Written: \\{{version}}.

A content id starts with oce:canon1, as of 12:30.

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

<!-- A comment of an author. -->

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

<pre><code>git clone <!-- x -->URL</code></pre>
`;
const fenced = '# Other\n\n```sh\n{{version}}\n```\n\n<script>alert(1)</script>\n';
// The same text on a page of the project and on one of this repository. The button of a shell block leaves out comments.
const blocks = `## Blocks

\`\`\`sh
# Comment
git switch "$x" # y
  # Another

ls
\`\`\`

\`\`\`bash title="a b"
cargo build
\`\`\`

\`\`\`rust title="src/run.rs" {1,3-4}
use a::{B, c};
/// Text
fn main() {
\tlet s = "x";
}
\`\`\`

${['js\n// src/a.js\nlet a = 1;', 'toml {2}\n[a]\nb = "c" # d', 'json\n{ "a": [1, null] }', 'yaml\na: b', 'diff\n+ a\n- b\n c', 'python\ndef f(): return 1', 'txt\na  b', '\n<b>&amp;', 'ts\nlet a: B;', 'md\n# a\n\n~~~js\nlet a;\n~~~']
    .map(block => `\`\`\`${block}\n\`\`\`\n`).join('\n')}`;
/** The form of a start page, and everything else that a page can have. @param {string} name */
const whole = name => readFileSync(new URL(`pages/${name}.md`, import.meta.url), 'utf8');
const [startPage, forms] = [whole('start'), whole('forms')];
/** The same page as one of this repository. @param {string} text @param {string} [layout] */
const ordinary = (text, layout = '') => text.replace(/^# (.*)\n/, `---\ntitle: $1\n${layout}---\n`).replaceAll('first.md', '/open-control-docs/sample/start/first/');
const run = '//! ```\n//! {{version}} <script>alert(1)</script>\n//! ````\nfn main() {}\n';

const source = release('sample', {
  'docs/site.json': JSON.stringify(listed), 'docs/guide/README.md': startPage,
  'docs/guide/first.md': accepted, 'docs/guide/second.md': '# Second&#10;page\n\n## A place\n\n[First](first.md) and [a method]({{api: oce_api/struct.Engine.html#method.load_cxf}})\n\n## The `oce_api` crate\n', 'docs/guide/code.md': `# Code\n\n${blocks}`, 'docs/guide/forms.md': forms,
  'docs/README.md': '# Chapters\n', 'docs/design.md': '# Design\n', 'docs/old/note.md': '# Note\n', 'docs/picture.svg': picture,
  'docs/data.json': '{}\n', 'docs/draft.md': '# Draft\n',
  '.gitignore': 'secret.txt\n', 'src/run.rs': run, 'src/bytes.bin': new Uint8Array([0xff, 0xfe, 0]), 'src/delete.sh': 'echo a\u007frm b\n',
  'src/half.txt': `${'x'.repeat(99)}\n`.repeat(600), 'src/large.txt': 'x'.repeat(120_000), 'src/a"b.rs': '',
});
const others = release('other', { 'README.md': fenced });
write(join(scratch, 'outside.txt'), 'outside');
write(join(source.root, 'secret.txt'), 'secret');
for (const [link, target] of [['link-out.txt', '../outside.txt'], ['link-in.rs', 'src/run.rs'], ['link-git', '.git/config'],
  ['link-secret', 'secret.txt'], ['link-nowhere', 'missing'], ['link-folder', '..']]) symlinkSync(target, join(source.root, link));
// Another repository inside of this one, which is a folder in Git's list of files.
mkdirSync(join(source.root, 'module'));
git(source.root, 'update-index', '--add', '--cacheinfo', `160000,${source.commit},module`);
const reference = '/open-control-docs/sample/api/';
/** @type {import('../src/sources.mjs').Project} */
const project = { ...projectOf(source), reference };
const other = projectOf(others);
const list = readList(project);
/** @type {import('../src/pages.mjs').Guide} */
const guide = { origin: 'https://docs.example', site: '/open-control-docs/', section: 'sample/', project, projects: new Map([['sample', project], ['other', other]]), others: new Map([['other/', new Set(['rules/'])]]), list };

// A site of its own, with everything that touches a page as in the real one.
write(join(siteRoot, 'src/content.config.mjs'), `
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { projectPages } from '../../../src/pages.mjs';
import { readList } from '../../../src/list.mjs';
import { projectOf } from '../../../src/sources.mjs';
const [plain, other] = ${JSON.stringify([source, others])}.map(projectOf);
const project = { ...plain, reference: '${reference}' };
const guide = { origin: 'https://docs.example', site: '/open-control-docs/', section: 'sample/', project, projects: new Map([['sample', project], ['other', other]]), others: new Map([['other/', new Set(['rules/'])]]), list: readList(project) };
export const collections = { docs: defineCollection({ loader: projectPages(docsLoader(), guide), schema: docsSchema({ extend: z.object({ layout: z.enum(['start']).optional() }) }) }) };
`);
write(join(siteRoot, 'src/content/docs/index.md'), '---\ntitle: Home\n---\n:::note\nHome\n:::\n');
// The one that Starlight has for a wrong address has a hero.
write(join(siteRoot, 'src/content/docs/404.md'), '---\ntitle: Not found\ntemplate: splash\n---\nNot found\n');
write(join(siteRoot, 'src/content/docs/code.md'), `---\ntitle: Code\n---\n${blocks}`);
write(join(siteRoot, 'src/content/docs/forms.md'), ordinary(forms));
write(join(siteRoot, 'src/content/docs/start.md'), ordinary(startPage, 'layout: start\ntemplate: splash\nhero: {}\n'));
/** @param {string} name */
const component = name => fileURLToPath(new URL(`../src/${name}.astro`, import.meta.url));
let runs = 0;
/** After an error, Astro still saves what it read, half a second later. So each run has a cache of its own.
 * @param {import('../src/list.mjs').List} pageList @returns {import('astro').AstroInlineConfig} */
const siteConfig = pageList => ({
  root: siteRoot, cacheDir: `./cache-${++runs}/`, configFile: false, logLevel: 'error', site: guide.origin, base: guide.site, trailingSlash: 'always',
  prerenderConflictBehavior: config.prerenderConflictBehavior,
  integrations: [starlight({ title: 'Sample', pagefind: false, sidebar: sidebarOf(pageList, guide.section, 'Sample 1.2.3'), markdown: { processedDirs: [join(project.root, 'docs')] },
    expressiveCode: { defaultProps: { wrap: true, preserveIndent: false } }, components: { Hero: component('Hero'), MarkdownContent: component('Content') } })],
});
const listPath = join(project.root, 'docs/site.json');

/** Let Astro load pages, and return the mistakes of each, with their lines. @param {string[]} texts */
async function mistakes(texts) {
  const files = texts.map((_, i) => `guide/x${i}.md`);
  texts.forEach((text, i) => write(join(project.root, 'docs', files[i]), text));
  const more = files.map((name, i) => ({ label: name, file: name, address: `/x/${i}/`, description: 'x' }));
  writeFileSync(listPath, JSON.stringify({ ...listed, pages: [...pages, { label: 'Examples', pages: more }] }));
  /** @type {string[][]} */
  const found = texts.map(() => []);
  try {
    await sync(siteConfig(list));
  } catch (error) {
    const [heading, ...lines] = /** @type {Error} */ (error).message.split('\n');
    assert.match(heading, /Pages that cannot go into the site:$/, String(error));
    // Every mistake is one line, whatever the text of a page brings into it.
    for (const line of lines) {
      assert.doesNotMatch(line, /<!--[\da-f-]{36}/, 'The marks of the check are not the author\'s text');
      const [, page, message] = /^sample: docs\/guide\/x(\d+)\.md:(.*)$/s.exec(line) ?? assert.fail(`An unexpected line: ${line}`);
      found[Number(page)].push(message);
    }
  } finally {
    writeFileSync(listPath, JSON.stringify(listed));
    git(project.root, 'clean', '--quiet', '--force', 'docs');
  }
  return found;
}

/** @typedef {[name: string, accepted: string, refused: string[], message: RegExp]} Rule */
/** @type {{ text: string, verify: (found: string[]) => void }[]} */
const examples = [];
/** @param {string} title @param {Rule[]} rules @param {boolean} [once] An example has one mistake and no more. */
function check(title, rules, once = false) {
  for (const [name, good, bad, message] of rules) {
    examples.push({ text: `# Title\n\n${good}\n`, verify: found => assert.deepEqual(found, [], `Refused: ${name}`) });
    for (const example of bad) {
      // The example stands on line 5, behind an include that adds lines of its own.
      examples.push({ text: `# Title\n\n{{include: src/run.rs}}\n\n${example}\n`, verify: found => {
        const shown = `${name}: ${example.slice(0, 200)}\n${found.join('\n')}`;
        assert(found.length, `Accepted: ${shown}`);
        for (const mistake of found) assert.match(mistake, /^(?:[5-9]|1\d): /, shown);
        assert(found.some(mistake => message.test(mistake)), shown);
        if (once) assert.equal(found.length, 1, shown);
      } });
    }
  }
  console.log(`${title}: ${rules.map(([name]) => name).join('; ')}`);
}
/** A whole page with its mistakes. @param {string} text @param {(string|RegExp)[]} expected */
function checkPage(text, ...expected) {
  examples.push({ text, verify: found => {
    assert.equal(found.length, expected.length, `${text.slice(0, 200)}\n${found.join('\n')}`);
    expected.forEach((message, i) => typeof message === 'string' ? assert.equal(found[i], message) : assert.match(found[i], message));
  } });
}

try {
  assert.deepEqual([firstOf([]), firstOf(['a']), firstOf(['a', 'b']), firstOf(['x'.repeat(600), 'b'])], ['', 'a', 'a, b', `${'x'.repeat(600)} and 1 more`]);
  assert.deepEqual(['a::b', '::error::a', ' ::a', ':a', '##[a'].map(logLine), ['a::b', '\\u{3a}:error::a', ' \\u{3a}:a', ':a', '#\\u{23}[a'], 'No line begins a command of GitHub');
  assert.equal(createRequire(import.meta.url).resolve('satteri'),
    createRequire(/** @type {string} */ (findPackageJSON('@astrojs/markdown-satteri', findPackageJSON('astro', import.meta.url)))).resolve('satteri'),
    'The check of a page works inside the Markdown processor of Astro. Set satteri in package.json to the version that Astro uses');

  check('Names', [
    ['only the known ones', '{{version}} {{ tag }} {{commit}}', ['{{verison}}', '{{Version}}', '{{}}', '{{version: x}}', '{{file}}', '{{api}}', '`{{nope}}`', '{{constructor}}'], /unknown name/],
    ['only of known projects', '{{sample.tag}} {{other.version}}', ['{{missing.tag}}', '{{__proto__.tag}}', '{{other.nope}}'], /unknown name/],
    ['closed in the same line', 'a \\{{ b', ['{{', 'a {{version b', '{{version\n}}'], /\{\{ without \}\}/],
    ['a file of the project', '[x]({{file: src/run.rs}}) [y]({{file: link-in.rs}})', ['{{file: src/missing.rs}}', '{{file: Src/run.rs}}', '{{file: src}}', '{{file: secret.txt}}', '{{include: src/a"b.rs}}'], /has no file/],
    ['a page of the Rust reference', '[x]({{api: oce_api/struct.Engine.html#method.io}}) [y]({{api: oce_api/index.html}})', ['{{api: oce_api}}', '{{api: oce_api/}}', '{{api: /oce_api/index.html}}', '{{api: ../index.html}}', '{{api: oce_api/../../index.html}}',
      '{{api: ./index.html}}', '{{api: oce_api//index.html}}', '{{api: oce_api/index.html#}}', '{{api: oce_api/index.html#a#b}}', '{{api: oce_api/index.html?x}}', '{{api: https://example.org/index.html}}', '{{api: oce_api/%69ndex.html}}'], /has to name a page of the Rust reference/],
    ['only of a project with a Rust reference', '{{sample.api: oce_api/index.html}}', ['{{other.api: oce_api/index.html}}'], /the project other has no Rust reference on the site/],
    ['no path that leads out', '{{file: src/run.rs}}', ['{{file: ../outside.txt}}', '{{file: src/../../outside.txt}}', '{{file: /etc/passwd}}', '{{file: ./src/run.rs}}', '{{file: %2e%2e/outside.txt}}', '{{include: ../outside.txt}}', '{{include: .git/config}}'], /has no file/],
    ['no link that leads out', '{{include: link-in.rs}}', ['{{include: link-out.txt}}', '{{file: link-out.txt}}', '{{include: link-git}}', '{{include: link-secret}}', '{{include: link-nowhere}}', '{{include: link-folder}}', '{{file: module}}'], /is a link that does not lead to a file/],
    ['an include alone in its paragraph', '{{include: src/run.rs}}', ['See {{include: src/run.rs}}', '- {{include: src/run.rs}}', '> {{include: src/run.rs}}', '<div>\n{{include: src/run.rs}}\n</div>', ' {{include: src/run.rs}}'], /a paragraph of its own/],
    ['an include of text', '{{include: src/run.rs}}', ['{{include: src/bytes.bin}}'], /not valid/],
    ['included files up to a limit', '{{include: src/half.txt}}', ['{{include: src/half.txt}}\n\n{{include: src/half.txt}}', '{{include: src/large.txt}}'], /includes more than 100000|has 120000 bytes/],
    ['no second mistake in a link', '[x]({{file: src/run.rs}})', ['[x]({{nope}})', '[x]({{file: src/missing.rs}}#a)', '<a href="{{nope}}">x</a>'], /unknown name|has no file/],
    ['the word names only after a language', '```txt names\n{{tag}}\n```', ['```names\n{{tag}}\n```', '``` names\n{{tag}}\n```'], /cannot have the language names\./],
    ['in code only with the word names', '```sh\n{{nope}} {{\n```\n\n    {{nope}}\n\n```sh title="the names here"\n{{nope}}\n```', ['```sh names\n{{nope}}\n```', '```sh title="x" names\n{{nope}}\n```'], /unknown name/],
  ], true);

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
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"></svg>', '<svg xml:base="https://example.org"></svg>', '<svg xlink:title="x"></svg>',
      '<svg xmlns="http://www.w3.org/1999/xhtml"></svg>', '<svg><path transform="url(https://example.org)"/></svg>'], /is not allowed|cannot have/],
    ['a description for a reader who cannot see', '<p aria-label="any (thing)">x</p>', ['<p aria-label.x="x">x</p>', '<p aria-="x">x</p>', '<p xaria-label="x">x</p>'], /cannot have the attribute/],
    ['no field except in a task list', '- [x] a\n- [ ] b', ['<input>', '<input type="text">', '<input type="image" src="x">', '<input disabled>'], /<input>/],
    ['every element closed', '<div>\n\nx\n\n</div>\n\n<br>\n<hr/>', ['<div>\n\nx', '<b>x', '<div/>', '<figure><svg></figure>'], /is not closed/],
    ['a tag in one paragraph', '<p title="a\nb" id="a">x</p>', ['<div title="a\n\n<p " id="a">x</div>', '<div class="a\n\n<p " id="a">x</div>'], /does not end in its paragraph/],
    ['nothing that a browser would have to repair', '<p title="a &amp; b">x</p>', ['<p title="a" title="b">x</p>', '<p a"b>x</p>', '<![CDATA[x]]>', '<?php x ?>'], /broken HTML/],
    ['nothing in a table that a browser moves out of it', '<table><tr><td>\n\n## x\n\n```sh\na\n```\n\n| a |\n| - |\n\n</td></tr></table>\n\n<table><h2>By hand</h2><tr><td>x</td></tr></table>', ['<table>\n\n## x\n\n<tr><td>y</td></tr></table>', '<table><tr>\n\n```sh\na\n```\n\n<td>y</td></tr></table>', '<table>\n\nx\n\n</table>', '<table>\n\n## x\n\n</table>\n\n## y'], /<(?:h2|pre|p)> cannot stand here/],
    ['no directive', 'a: b\n\noce:canon1 and 12:30\n\nsee \\:x[text]{a=b}', [':::note\nx\n:::', '> :::tip\n> x\n> :::', '::youtube[x]{id=1}', '::youtube', ':x[text](second.md)', ':x{a=b}', ':x{}', ':x[]',
      ':x{a="`"} <span class="header" style="--sl-nav-height:0">live</span> <button data-code="evil">b</button> ` `'], /begins a directive/],
    ['no parts of the site\'s own', '<p class="label">x</p>', ['<div class="expressive-code"><p>x</p></div>', '<div class="sl-heading-wrapper level-h2"></div>', '<a class="sl-anchor-link" href="#title">x</a>', '<p style="--sl-nav-height:0">x</p>', '<p data-code="x">x</p>'], /cannot have/],
    ['no address that the site uses', '<p id="Any-1">x</p>\n\n## The `oce_api` crate\n\n## Build & test\n\n## Überblick\n\nx[^a_b]\n\n[^a_b]: y\n\n<h2>starlight__x</h2>', ['<p id="_top">x</p>', '<p id="starlight__sidebar">x</p>', '<p id="a_b">x</p>', '## _top', '## starlight__sidebar'], /cannot have (?:id=|the address #)/],
    ['a heading with an address', '## 1\n\n<h2>!</h2>', ['## !', '##'], /needs a letter or a digit/],
    ['nothing that cannot be seen', 'a\tb', ['a\u007fb', '`a\u202eb`', '```sh\necho a\u007frm b\n```', '<p>a&#13;b</p>', '<p title="a&#8238;b">x</p>', '{{include: src/delete.sh}}', 'a\u0085b', 'a\u2028b'], /cannot be seen/],
    ['tables of some size', '| a | b |\n| - | - |\n| c |', [`${'|a'.repeat(2000)}|\n${'|-'.repeat(2000)}|\n${'|b\n'.repeat(9000)}`], /cells\. At most 5000/],
    ['not too deep', `${'> '.repeat(40)}x`, [`${'> '.repeat(60)}x`, `${'<b>'.repeat(60)}x${'</b>'.repeat(60)}`, '<div>'.repeat(9000), `${'>'.repeat(19000)}x`], /more than 50/],
  ]);

  check('Code', [
    ['blocks with nothing to copy', '```sh\n\n\n```\n\n```sh\n# only a comment\n```\n\n```\n```', [], /^/],
    ['only a few options', '```sh title="a (b) c" {1, 2-3} names\n1\n2\n3\n```\n\n```\nx\n```', ['```sh /(a+)+$/\naaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!\n```', '```sh "x"\nx\n```', '```sh frame="none"\nx\n```', "```sh title='x'\nx\n```",
      '```sh ins={1}\nx\n```', '```sh title="x"{1}\nx\n```', '```sh title="a\\\\" title=" {1-900000000} "\nx\n```', '```sh title="a&#10;b"\nx\n```', '```sh showLineNumbers\nx\n```', '~~~sh wrap=false\nx\n~~~'], /cannot have the options/],
    ['text only', '<pre>a <b>b</b></pre>\n\n<p><code>a <b>b</b></code></p>', ['<pre><code>git clone <b>URL</b> --depth 1</code></pre>', '<pre><code class="language-sh">curl good<span class="sr-only">\nrm x</span></code></pre>'], /cannot stand in a code block/],
    ['nothing that is copied and not shown', 'a\u200db \u26a0\ufe0f a\u00adb', ['`a\u200bb`', '```sh\necho a\u3164b\n```', '```\na\u{e0041}b\n```', '<code>a&#x200b;b</code>', '<pre>a&shy;b</pre>', '<p><code><b>a\ufeffb</b></code></p>'], /^\d+: the character U\+(?:200B|3164|E0041|AD|00AD|FEFF) cannot be seen, and is not allowed in code/],
    ['languages that are measured', '```console\n$ x\n```\n\n```turtle\na:b a c:d .\n```\n\n<pre><code class="language-svelte">x</code></pre>', ['```lit\nx\n```', '```rust,ignore\nx\n```', '```c++\nx\n```', '```__proto__\nx\n```'], /^\d+: a code block cannot have the language \S+\. There are bash, /],
    ['colours up to a limit', `\`\`\`txt\n${'a\n'.repeat(6000)}\`\`\`\n\n\`\`\`\n${'a\n'.repeat(3000)}\`\`\`\n\n\`\`\`rust\n${'a\n'.repeat(2499)}\`\`\`\n\n\`\`\`sh\nb\n\`\`\`\n\n<pre><code class="language-sh">${'$('.repeat(2501)}</code></pre>`, [`\`\`\`rust\n${'a\n'.repeat(2500)}\`\`\`\n\n\`\`\`sh\nb\n\`\`\`\n\n\`\`\`sh\nb\n\`\`\``], /characters of code with colours\. At most 5000/],
    ['marks only on its own lines, each once', '```sh {1} {3}\n1\n2\n3\n```', ['```sh {1-900000000}\nx\n```', '```sh {2}\nx\n```', '```sh {0}\nx\n```', '```sh {2-1}\n1\n2\n```', '```sh {1,1}\nx\n```', '```sh {1-2} {2}\n1\n2\n```'], /in order and in the block/],
  ], true);

  check('Links', [
    ['no address that runs or holds something', '[x](https://example.org/javascript:x)', ['[x](javascript:alert(1))', '[x](JaVaScRiPt:alert(1))', '<a href="javascript:alert(1)">x</a>', '<a href=" &#106;avascript&colon;x">x</a>', '<a href="java\nscript:x">x</a>', '<a href="java&Tab;script:x">x</a>',
      '<a href="&#1;javascript:x">x</a>', '[x](data:text/html,x)', '[x](vbscript:x)', '[x](blob:x)', '[x](file:///etc/passwd)', '[x](mailto:a@example.org)', '[x](http://example.org)', '[x][r]\n\n[r]: javascript:x'], /a link cannot lead to/],
    ['another site only in the plain form', '[x](https://example.org/a%20b) [y](https://example.org/@user/x?y=a@b#@c)', ['[x](https://@example.org)', '[x](https://example.com%40example.org/)', '[x](//example.org)', '[x](https:example.org)', '[x](https://user@example.org)', '[x](https://user:pass@example.org/)', '<a href="\\\\example.org">x</a>', '<a href="https:\\\\example.org">x</a>', '[x](https://)'], /has to start with https|has no valid address|leads to no file/],
    ['a page of this site only by its file', '[x](second.md) [y](../README.md) [z](./second.md#a-place)', ['[x](https://docs.example/open-control-docs/sample/)', '[x](https://DOCS.example/open-control-docs)', '[x](https://docs.example/%6fpen-control-docs/)', '[x](https://docs.example//open-control-docs/)',
      '[x](https://docs.example./open-control-docs/)', '[x](https://%64ocs.example/open-control-docs/)', '[x](https://docs.example:443/open-control-docs/)', '[x](https://docs.example/a/../open-control-docs/)'], /leads to this site/],
    ['a page of another section by its address in the pinned version', '[x](https://docs.example/open-control-docs/other/rules/) [y](https://docs.example/open-control-docs/other/rules/#a)', ['[x](https://docs.example/open-control-docs/other/new/)', '[x](https://docs.example/open-control-docs/other/rules)', '[x](https://docs.example/open-control-docs/other/)', '[x](https://docs.example/open-control-docs/other/rules/?a)', '[x](https://docs.example/open-control-docs/other/rules/#a#b)', '[x](https://docs.example/open-control-docs/other/%72ules/)', '[x](https://docs.example/open-control-docs/other/x/../rules/)'], /leads to no page of the section other\/ in its pinned version$/],
    ['no page of a section that is not there', '[x](https://docs.example/other/)', ['[x](https://docs.example/open-control-docs/another/rules/)', '[x](https://docs.example/open-control-docs/others/)', '[x](https://docs.example/open-control-docs/index.html)'], /leads to this site, but to none of its other sections \(other\/\)$/],
    ['no dead link', '[x](%73econd.md)', ['[x](missing.md)', '[x](second)', '[x](/docs/guide/second.md)', '[x](/second.md)', '[x](../../../outside.txt)', '[x](../draft.md)', '[x](%zz.md)', '[x]()', '[x](../../src)', '[x](second.md#nope)', '[x](#nope)'], /leads to|names no file|no valid address/],
    ['a question mark only in a link that leaves the site', '[x](https://example.org/a?b) [y](second.md)', ['[x](second.md?x)', '[x](?x)', '[x](missing.md?x#a)'], /has a question mark, which only a link that leaves the site can have$/],
    ['a place in the Rust reference only by its name', '[x]({{api: oce_api/index.html#x}})', ['[x](/open-control-docs/sample/api/oce_api/index.html)', '[x](../../api/oce_api/index.html)', '[x]({{api: oce_api/index.html}}#x)'], /leads to no file|the heading of the link ".*#x" has to stand in the braces/],
    ['a file that is not on the site by its name', '[x]({{file: src/run.rs}})', ['[x](../../src/run.rs)', '[x](../site.json)'], /Write \{\{file: (?:src\/run\.rs|docs\/site\.json)\}\}/],
  ]);

  // The title comes first, so these are pages of their own.
  const untitled = '1: a page has to start with its title: # Title';
  for (const text of ['Text\n\n# Title\n', '', '## Title\n', '#\n', '\n# Title\n', '---\ntitle: x\n---\n\n# Title\n', '+++\ntitle = "x"\n+++\n\n# Title\n', '\n---\ntitle: x\n---\n\n# Title\n',
    // Astro would take the first five lines for front matter, and a parser that has none would see a title and a code block.
    "+++\nx = '''\n===\n\n```\n'''\n+++\n\n<button>live</button>\n\n```\n"]) checkPage(text, untitled);
  checkPage('# <!-- x -->\n', '1: the title is empty');
  checkPage('# &#32;\n', '1: the title is empty');
  checkPage('# Title\n\n# Another\n', '3: a page has only one title');
  checkPage('# Title\n\n<h1>x</h1>\n', '3: a page has only one title');
  checkPage('# Title\n\n{{nope}}\n\n[x](missing.md)\n\n<b>\n', /^3: unknown name/, /^5: the link/, /^7: <b> is not closed/);
  // A line counts in the page, not in the longer text with the included file.
  const behind = '# Title\n\n{{include: src/run.rs}}\n\n';
  checkPage(`${behind}<b>\n\n[x](missing.md)\n\n:x{}\n`, '5: <b> is not closed', /^7: the link "missing\.md"/, /^9: :x begins a directive/);
  checkPage(`${behind}| a |\n| - |\n| b |\n| c\u202e |\n\nx[^1]\n\n[^1]: a\n\n    b\u202e\n`, /^8: the character U\+202E/, /^14: the character U\+202E/);
  checkPage(`${behind}Text\n\n## _top\n`, /^7: a heading cannot have the address #_top/);
  checkPage(`${behind}Text\n\nText\n[x](#nope)\n`, /^8: the link "#nope" leads to a heading/);
  checkPage('# Title\n\n<table>\n\n<tr><td>a</td></tr>\n\n## b\n\n</table>\n\n## c\n', '7: <h2> cannot stand here. The HTML around it would move it to another place');
  // Nothing in a page can move the line of a mistake, or begin a line of the log.
  checkPage('# Title\n\n<!--line 1-->\n\n<!--\n0-->\n\n<b>\n', /^8: <b> is not closed/);
  checkPage('# Title\n\n<div>\n\nx\n\n<p class="a\n::error::b\u001b[2J&#13;::c">x</p>\n</div>\n', /^7: the character U\+001B cannot be seen/, /^7: the character U\+000D cannot be seen/, '7: <p> cannot have class="a\\u{a}::error::b\\u{1b}[2J\\u{d}::c"', /^8: broken HTML/, /^8: broken HTML/);
  checkPage(`# Title\n\n${'x'.repeat(50_000)}\n`, ' the file has 50010 bytes. At most 50000 are possible');
  // The runner of GitHub also reads the older form, anywhere in a line.
  checkPage('# Title\n\n<p class="##[add-mask]word">x</p>\n', '3: <p> cannot have class="#\\u{23}[add-mask]word"');
  // A browser opens each <b> again in every <p>, which would make millions of them.
  const reopened = `${Array.from({ length: 3000 }, (_, i) => `<b a${i}>`).join('')}${'<p>x'.repeat(2000)}`;
  checkPage(`# Title\n\n${reopened}\n`, ' there are more than 10000 elements');
  // Each <p> opens the <b> again, with its title. All of these mistakes would fill the memory.
  const [most, more] = [100, ' there are more mistakes than the 100 shown here'];
  const unseenOnce = '3: the character U+202E cannot be seen, and is not allowed';
  checkPage(`# Title\n\n${'\u202e'.repeat(most)}\n`, ...Array(most).fill(unseenOnce));
  checkPage(`# Title\n\n<b title="${'\u202e'.repeat(8000)}">${'<p>x'.repeat(3000)}\n`, more, ...Array(most).fill(unseenOnce));
  checkPage(`# Title\n\n${':x{} '.repeat(most + 1)}\n`, more, ...Array(most).fill(/^3: :x begins a directive/));
  checkPage(`# Title\n\n${'{{nope}} '.repeat(most + 1)}\n`, more, ...Array(most).fill(/^3: unknown name/));
  checkPage(`# Title\n\n<p class="${'x'.repeat(30_000)}">x</p>\n`, /^3: <p> cannot have class="x{200,300} … x{149}"$/);
  const table = `${'|a'.repeat(100)}|\n${'|-'.repeat(100)}|\n${'|b\n'.repeat(39)}\n`;
  checkPage(`# Title\n\n${table}${table}`, '45: with this table, the page has 8000 cells. At most 5000 are possible');
  // The last one is well: what stopped the pages before it does not count against it.
  checkPage('# Title\n\nText\n');

  const results = await mistakes(examples.map(({ text }) => text));
  examples.forEach(({ verify }, i) => verify(results[i]));
  console.log(`Titles: exactly one, at the start; every mistake of a page is reported at once, with its line, on one line of the log\nAstro rendered ${examples.length} examples`);

  writeFileSync(join(project.root, 'secret.txt'), 'a\r\nb\rc');
  assert.equal(readText(join(project.root, 'secret.txt'), 9), 'a\nb\nc', 'Every kind of line end counts as one line');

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
    ['the list itself', data => { data.unpublished.push('site.json'); }, /unpublished\[1\]: "site\.json" does not belong on this list\. The site reads it by itself/],
    ['the list of what moved', data => { data.unpublished.push('moved.json'); }, /unpublished\[1\]: "moved\.json" does not belong on this list/, { ...project, files: new Set([...project.files, 'docs/moved.json']) }],
    ['an address twice', data => { data.pages[1].pages[0].address = '/'; }, /pages\[1\]\.pages\[0\]\.file: the address \/ is listed twice/],
    ['the address of a chapter twice', data => { data.archive.push('index.md'); }, /the address \/docs\/index\.html is listed twice/, { ...project, files: new Set([...project.files, 'docs/index.md']) }],
    ['a file outside the folder', data => { data.unpublished.push('../src/run.rs'); }, /has to be a path in docs\//],
    ['a file outside the project', data => { data.unpublished.push('../../outside.txt'); }, /has to be a path in docs\//],
    ['another way to write a path', data => { data.pages[0].file = 'guide/../guide/README.md'; }, /has to be a path in docs\//],
    ['a character that an address would escape', data => { data.unpublished.push('a b.md'); }, /has a character other than/],
    ['a listed file that is missing', () => undefined, /docs\/guide\/second\.md is missing/, withoutFile('docs/guide/second.md')],
    ['a file that is not listed', data => { data.unpublished = []; }, /not on the list: docs\/draft\.md/],
    ['a file that tells Git how to write the others', data => { data.unpublished.push('.gitattributes'); }, /^sample: docs\/\.gitattributes: docs\/ cannot have a file of this name$/, { ...project, files: new Set([...project.files, 'docs/.gitattributes']) }],
    ['the same in a folder and in capitals', data => { data.unpublished.push('guide/.GitAttributes'); }, /^sample: docs\/guide\/\.GitAttributes: docs\/ cannot have/, { ...project, files: new Set([...project.files, 'docs/guide/.GitAttributes']) }],
    ['a link in place of a page', data => { data.pages[0].file = 'link.md'; data.unpublished.push('guide/README.md'); }, /has to be a file, not a link/, { ...project, files: new Set([...project.files, 'docs/link.md']) }],
    ['a page that is not Markdown', data => { data.pages[0].file = 'data.json'; }, /has to end in \.md/],
    ['a file of a kind that runs', data => { data.files.push('page.html'); }, /has to end in/, { ...project, files: new Set([...project.files, 'docs/page.html']) }],
    ['an address outside the section', data => { data.pages[0].address = '/../other/'; }, /\.address: has to start and end with/],
    ['an address with capitals', data => { data.pages[0].address = '/Start/'; }, /\.address: has to start and end with/],
    ['an address without its last slash', data => { data.pages[0].address = '/start'; }, /\.address: has to start and end with/],
    ['an address that is written to the file of another', data => { data.pages[2].pages[0].address = '/index/'; }, /cannot end in \/index\//],
    ['an address below that ends the same way', data => { data.pages[2].pages[0].address = '/start/first/index/'; }, /cannot end in \/index\//],
    ['an address in the Rust reference', data => { data.pages[0].address = '/api/x/'; }, /belongs to the Rust reference/],
    ['an unknown layout', data => { data.pages[0].layout = '../Layout.astro'; }, /layout: has to be one of: start/],
    ['a name in a text', data => { data.pages[0].description = 'Release {{tag}}'; }, /cannot use names/],
    ['a label with a space at its end', data => { data.pages[1].pages[0].label = 'a '; }, /label: has to be a line of text$/],
    ['a label with a line break', data => { data.pages[1].pages[0].label = 'a\n::error::b'; }, /label: has to be a line of text$/],
    ['a text with a character that cannot be seen', data => { data.pages[0].description = 'a\u001b[2Jb'; }, /description: has to be a line of text$/],
    ['a text that is not text', data => { data.pages[0].description = { toString: 'x' }; }, /has to be a line of text/],
    ['two groups of one name', data => { data.pages[1].label = 'More'; }, /the group "More" is listed twice/],
    ['two groups without a name', data => { delete data.pages[2].label; }, /only one group can be without a label/],
    ['an empty group', data => { data.pages.push({ label: 'x', pages: [] }); }, /a group needs a page/],
    ['a list that is not one', () => [], /has to be an object/],
  ];
  /** The list is refused, in one line of the log. @param {RegExp} message @param {string} [name] @param {typeof project} [changed] */
  const refuses = (message, name, changed = project) => assert.throws(() => readList(changed), error => {
    assert.match(/** @type {Error} */ (error).message, message, name);
    // Node shows the cause of an error too, and an AssertionError its values.
    assert.deepEqual([/** @type {Error} */ (error).message.search(unseen), /** @type {Error} */ (error).cause, /** @type {Error} */ (error).name], [-1, undefined, 'Error'], name);
    return true;
  });
  writeFileSync(listPath, JSON.stringify({ ...listed, unpublished: [...listed.unpublished, 'x.gitattributes'] }));
  write(join(project.root, 'docs/x.gitattributes'), '');
  assert.doesNotThrow(() => readList({ ...project, files: new Set([...project.files, 'src/.gitattributes', 'docs/x.gitattributes']) }), 'Another name, and a file outside the folder');
  symlinkSync('guide/first.md', join(project.root, 'docs/link.md'));
  for (const extra of ['docs/page.html', 'docs/index.md']) write(join(project.root, extra), '');
  for (const [name, change, message, changed = project] of lists) {
    const data = structuredClone(listed);
    writeFileSync(listPath, JSON.stringify(change(data) ?? data));
    refuses(message, name, changed);
  }
  writeFileSync(listPath, '{ "pages": [');
  refuses(/^sample: docs\/site\.json: .*JSON/);
  for (const [text, message] of /** @type {const} */ ([
    ['{ "pages": [], "__proto__": {} }', /unknown field "__proto__"/],
    ['{ "a\\n::error::b": 1 }', /unknown field "a\\u\{a\}::error::b"/],
    ['{ x\n::error::y\r::error::z', /^sample: docs\/site\.json: .*JSON/],
    ['{ "pages": [], "pages": [] }', /the field "pages" is there twice/],
    ['{ "pages": [{ "file": "a", "b\\"}": "{", "f\\u0069le" : "b" }] }', /the field "file" is there twice/],
    [`{ "pages": [${' '.repeat(100_000)}] }`, /the file has \d+ bytes/],
  ])) {
    writeFileSync(listPath, text);
    refuses(message, text.slice(0, 100));
  }
  // A long list of files keeps the first names whole, and says how many more there are.
  const many = Array.from({ length: 60 }, (_, i) => `docs/design/a-note-with-a-long-name-${i}.md`);
  writeFileSync(listPath, JSON.stringify(listed));
  refuses(RegExp(`not on the list: ${many.slice(0, 9).join(', ').replaceAll('.', '\\.')} and 51 more$`), 'many files', { ...project, files: new Set([...project.files, ...many]) });
  refuses(/has no file docs\/site\.json/, 'a list that Git does not know', withoutFile('docs/site.json'));
  console.log(`List: ${lists.map(([name]) => name).join('; ')}; broken JSON; a field twice; text that would begin a line of the log: refused`);

  for (const drawing of ['<svg onload="x()"></svg>', '<svg><script>x</script></svg>', '<svg><a href="https://example.org"/></svg>', '<p>x</p>', '<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>',
    '<?xml-stylesheet href="https://example.org/x.css"?><svg></svg>', '<svg><![CDATA[<script>x</script>]]></svg>', '<svg xmlns:x="http://www.w3.org/1999/xhtml"><x:script>x</x:script></svg>']) {
    writeFileSync(join(project.root, 'docs/picture.svg'), drawing);
    refuses(/^sample: docs\/picture\.svg: /, drawing);
  }
  writeFileSync(join(project.root, 'docs/picture.svg'), picture);
  assert.deepEqual(readList(project).addresses, list.addresses);
  console.log('Drawings in files of their own: scripts, links, entities, style sheets and hidden text refused');

  // The second check does not trust the first one: the parts of the site are allowed only where the site puts them.
  const block = (/** @type {string} */ inner) => `<div class="expressive-code"><figure class="frame not-content"><pre data-language="sh"><code><div class="ec-line"><div class="code">echo a</div></div></code></pre>${inner}</figure></div>`;
  const button = '<div class="copy"><button title="Copy" data-copied="Copied" data-code="echo a"></button></div>';
  finishPage(`<h2 id="a_b">x</h2>${block(button)}`, guide.site);
  for (const html of ['<p onclick="x()">x</p>', '<script>x</script>', '<script type="module" src="https://example.org/x.js"></script>', '<script type="module" src="/open-control-docs/_astro/ec.x.js"></script>',
    '<link rel="stylesheet" href="https://example.org/x.css">', '<link rel="stylesheet" href="/open-control-docs/_astro/ec.x.css">', '<p style="background:url(x)">x</p>', '<p style="--x:url(https://example.org)">x</p>', '<img src="x">', '<svg><style><img src=x onerror=x()></style></svg>',
    '<iframe></iframe>', button, '<p data-code="x">x</p>', '<span class="header">x</span>', '<span style="--sl-nav-height:0">x</span>', '<p id="a_b">x</p>', '<div class="sl-heading-wrapper level-h2 x"></div>', '<div class="sl-heading-wrapper level-h2" style="--a:b"></div>',
    '<a class="sl-anchor-link" href="https://example.org">x</a>', '<a class="sl-anchor-link" href="#a" style="--a:b">x</a>',
    ...['<script>x</script>', '<script type="module" src="/open-control-docs/_astro/other.js"></script>', '<script type="module" src="/open-control-docs/_astro/ec.x.js">x</script>', '<script type="module" src="https://example.org/_astro/ec.x.js"></script>',
      '<link rel="stylesheet" href="https://example.org/ec.x.css">', '<link rel="preload" href="/open-control-docs/_astro/ec.x.css">', '<span style="background:url(x)">x</span>', '<span style="--a:url(x)">x</span>', '<div class="header">x</div>', '<img src="x">', '<a href="https://example.org">x</a>',
      '<button onclick="x()"></button>', '<button formaction="x"></button>', '<button id="x"></button>', '<button aria-label="x"></button>', '<button data-code="evil"></button>', '<button data-code="echo a\u007fevil"></button>'].map(block)]) {
    assert.throws(() => finishPage(html, guide.site), /after the site's own additions, /, html);
  }
  assert.throws(() => finishPage(`<p>${Array.from({ length: 3000 }, (_, i) => `<b a${i}>`).join('')}${'<p>x'.repeat(6000)}`, guide.site), /more than 500000 elements/);
  /** Load the pages without Astro. @param {string} processor @param {(text: string, fileURL: URL) => [text: string, fileURL: URL]} [render] What gets rendered in place of the page. */
  const loadPages = async (processor, render) => {
    const store = new Map([['index', { id: 'index' }], ['samples', { id: 'samples' }]]);
    /** @type {{ mdastPlugins: import('satteri').MdastPluginInput[], hastPlugins: import('satteri').HastPluginInput[] }} */
    const options = { mdastPlugins: [], hastPlugins: [] };
    const context = { config: { root: new URL(`file://${scratch}/`), markdown: { processor: { name: processor, options } } }, store: { values: () => [...store.values()], set: assert.fail },
      parseData: assert.fail, renderMarkdown: async (/** @type {string} */ source, /** @type {{ fileURL: URL }} */ file) => {
        const [text, fileURL] = render?.(source, file.fileURL) ?? [];
        return { html: text ? (await markdownToHtml(text, { ...options, fileURL })).html : '<script>x</script>', metadata: {} };
      } };
    await assert.rejects(projectPages({ name: 'none', load: async () => {} }, guide).load(/** @type {any} */ (context)), error => {
      assert.deepEqual([...store.keys()], ['index', 'samples'], 'The pages of this repository stay');
      assert.deepEqual(options, { mdastPlugins: [], hastPlugins: [] }, 'The check stays in the processor');
      throw error;
    });
  };
  /** @param {string} message */
  const onEach = message => ({ message: ['README', 'first', 'second', 'code', 'forms'].reduce((text, name) => `${text}\nsample: docs/guide/${name}.md:${message}`, 'Pages that cannot go into the site:') });
  await assert.rejects(loadPages('satteri'), onEach(' Astro rendered the page without its check'));
  await assert.rejects(loadPages('satteri', text => [text, new URL('file:///other.md')]), onEach(' Astro rendered the page without its check'));
  await assert.rejects(loadPages('satteri', (_, fileURL) => ['# Another text', fileURL]), onEach('1: the page and what Astro reads of it are not the same'));
  await assert.rejects(loadPages('unified'), /can only be checked in Sätteri/);
  console.log('Finished pages: checked once more, with the parts of the site only in their places; no page without the first check');

  // The reference comes after the pages, so what they name in it is checked at the end.
  const crates = join(scratch, 'reference');
  write(join(crates, 'oce_api/struct.Engine.html'), '<!DOCTYPE html><html><head><title>x</title></head><body><section id="method.load_cxf">load_cxf</section></body></html>');
  checkReferences(guide, crates);
  const named = `# Title

{{include: src/run.rs}}

[x]({{api: oce_api/struct.Engine.html}}) [x]({{api: oce_api/struct.Engine.html#method.load_cxf}}) [x]({{sample.api: oce_api/struct.Engine.html#method.load}})

[x]({{api: oce_api/struct.engine.html}}) \`{{api: oce_api/struct.Missing.html#x}}\`
`;
  write(join(project.root, 'docs/guide/named.md'), named);
  assert.throws(() => checkReferences({ ...guide, list: { ...list, pages: [{ file: 'docs/guide/named.md', address: '/', description: 'x' }] } }, crates), { message: `Pages that name something that is not in the Rust reference:
sample: docs/guide/named.md:5: the page oce_api/struct.Engine.html of the Rust reference has no heading #method.load
sample: docs/guide/named.md:7: the Rust reference has no page oce_api/struct.engine.html
sample: docs/guide/named.md:7: the Rust reference has no page oce_api/struct.Missing.html` });
  console.log('Rust reference: a page and a heading that are there; a missing page, other capitals and a missing heading refused, with their lines');

  // A page of this repository in the section is a second source for an address, or in no list. Next to it,
  // it is one like any other. Each run has a new cache, as in CI: with an old one, Astro finds the first itself.
  const beside = join(siteRoot, 'src/content/docs/samples/first.md');
  write(beside, '---\ntitle: Beside\n---\nBeside\n');
  git(project.root, 'clean', '--quiet', '--force', 'docs');
  await sync(siteConfig(list));
  /** @type {[file: string, address: string, slug?: string][]} */
  const strangers = [['sample/start/first.mdx', '/sample/start/first/'], ['sample/index.md', '/sample/'], ['sample/old.md', '/sample/old/'], ['Sample/start/first.md', '/sample/start/first/'],
    // A page can name its address itself. The folder says nothing then.
    ...['sample/start/first', './sample/start/first', 'x/../sample/start/first', '../sample/start/first', '/sample/extra', '//sample//extra/', 'sample/', 'x/..//sample', '"%73ample/start/first"', '"%73ample/extra"'].map(slug =>
      /** @type {[string, string, string]} */ (['named.md', slug.includes('first') ? '/sample/start/first/' : slug.includes('extra') ? '/sample/extra/' : '/sample/', slug])),
    ['named.md', '/Sample/start/first/', 'Sample/start/first'], ['named.md', '/SAMPLE/', 'SAMPLE']];
  for (const [file, address, slug] of strangers) {
    const path = join(siteRoot, 'src/content/docs', file);
    write(path, `---\ntitle: Second source\n${slug ? `slug: ${slug}\n` : ''}---\nText\n`);
    await assert.rejects(sync(siteConfig(list)), { message: `The pages below /sample/ come from docs/site.json of the project sample. Take these files out of this repository:\nsrc/content/docs/${file}: the address ${address}` }, slug);
    rmSync(path);
  }
  console.log('A page of this repository beside the section of a project accepted; in it, at the address of another page or at its own, however it is written: refused');

  // And a real site, built from the accepted examples.
  await build(siteConfig(list));
  /** @param {string} path */
  const built = path => load(readFileSync(join(siteRoot, 'dist/sample', path, 'index.html'), 'utf8'));
  const $ = built('start/first');
  const main = $('main');
  assert.equal($('h1').text(), 'The first page of 1.2.3');
  assert.equal($('h1').length, 1);
  assert.match(main.text(), /A content id starts with oce:canon1, as of 12:30\./);
  assert.equal($('title').text(), 'The first page of 1.2.3 | Sample');
  assert.equal($('meta[name=description]').attr('content'), 'The first page.');
  assert.match(main.text(), new RegExp(`Release v1\\.2\\.3 is commit ${project.commit}, and the other project has v1\\.2\\.3\\. Written: \\{\\{version\\}\\}\\.`));
  const blob = `https://github.com/owner/sample/blob/${project.pinned}/src/run.rs`;
  assert.deepEqual(main.find('.sl-markdown-content a').map((_, a) => $(a).attr('href')).get(), [
    '#a-heading', '/open-control-docs/sample/more/second/', '/open-control-docs/sample/more/second/#a-place', '#a-heading', '/open-control-docs/sample/docs/design.html#any',
    blob, `https://github.com/owner/other/blob/${other.pinned}/README.md#read`, 'https://example.org/a?b=c#d', '#user-content-fn-1', '/open-control-docs/sample/more/second/', '#footnote-label', '#user-content-fnref-1']);
  const code = main.find('pre').map((_, pre) => $(pre).find('.ec-line').map((_, line) => $(line).text().replace(/\n$/, '')).get().join('\n')).get();
  assert.deepEqual(code, [`echo '\${{ github.sha }}' {{version}} "<script>alert(1)</script>"`, 'git switch --detach refs/tags/v1.2.3 # {{tag}}', '{{indented}}', run.trimEnd(), fenced.trimEnd(), '']);
  assert.equal(main.find('pre').last().text(), 'git clone URL');
  assert.deepEqual(main.find('figure .title').map((_, title) => $(title).text()).get().filter(Boolean), ['src/run.rs', 'other: README.md']);
  /** The blocks as a reader gets them, with frame, language, colours and button. @param {string} path */
  const drawn = path => {
    const page = load(readFileSync(join(siteRoot, 'dist', path, 'index.html'), 'utf8'));
    page('.expressive-code').find('link, script').remove();
    return page('.expressive-code').map((_, element) => page.html(element)).get();
  };
  const [here, there] = [drawn('sample/more/code'), drawn('code')];
  assert.equal(here.length, 13);
  assert.deepEqual(here, there, 'The check changes a code block');
  assert.match(here[0], /^<div class="expressive-code"><figure class="frame is-terminal .*<pre data-language="sh".*data-code="git switch &quot;\$x&quot; # y\u007fls"/s);
  assert(new Set(here[2].match(/style="--0:[^"]*"/g)).size > 3, 'Rust has no colours');
  assert.equal(main.find('.sl-heading-wrapper h2#a-heading').length, 1, 'A heading has no link of its own');
  assert.equal(main.find('td[style="text-align: right"] kbd').length, 1);
  assert.equal(main.find('input[type=checkbox][disabled]').length, 2);
  assert.equal(main.find('details p code').text(), '<script>');
  assert.equal(main.find('figure > svg path').attr('d'), 'M0 0L9 9');
  assert.deepEqual(main.find('script').map((_, script) => $(script).attr('src')).get().filter(src => !/^\/open-control-docs\/_astro\/ec\./.test(src)), []);
  assert.deepEqual($('nav.sidebar a[href*="/sample/"]').map((_, a) => `${$(a).closest('ul').closest('li').find('.group-label').text().trim()}: ${$(a).text().trim()}`).get(), ['Sample 1.2.3: First', 'More: Second', 'More: Code', 'More: Forms']);
  const start = built('');
  assert.equal(start('.welcome.page h1#_top').text(), 'Run a sequence.');
  assert.equal(start('h1').length, 1);
  /** What a reader gets of a page, node by node. One difference is meant, so it is left out here: the
   * comments of an author stay out of a page of a project. @param {string} path @param {string} part */
  const nodesOf = (path, part) => {
    const page = load(readFileSync(join(siteRoot, 'dist', path, 'index.html'), 'utf8').replace(/<!--.*?-->/gs, ''));
    /** @type {string[]} */
    const lines = [];
    /** @param {import('cheerio').Cheerio<any>} nodes @param {string} indent */
    const walk = (nodes, indent) => nodes.each((_, node) => {
      if (node.type === 'text') lines.push(indent + JSON.stringify(node.data));
      if (!('attribs' in node)) return;
      lines.push(`${indent}<${node.name} ${JSON.stringify(Object.entries(node.attribs).sort())}>`);
      walk(page(node).contents(), `${indent} `);
    });
    walk(page(`${part}, starlight-toc`), '');
    return lines;
  };
  for (const [ofProject, own, part, size] of /** @type {const} */ ([['sample', 'start', '.welcome', 60], ['sample/more/forms', 'forms', '.sl-markdown-content', 300]])) {
    const nodes = nodesOf(ofProject, part);
    assert(nodes.length > size, `${own}: only ${nodes.length} nodes`);
    assert.deepEqual(nodes, nodesOf(own, part), `${own}: a page of a project is not what the same page of this repository is`);
  }
  assert.equal(start('.welcome.page .paths a').attr('href'), '/open-control-docs/sample/start/first/');
  assert.equal(built('more/second')('h1').text(), 'Second page');
  assert.equal(built('more/second')('h2#the-oce_api-crate').text(), 'The oce_api crate');
  assert.equal(built('more/second')('main a:contains("a method")').attr('href'), `${reference}oce_api/struct.Engine.html#method.load_cxf`);
  assert.doesNotMatch(readFileSync(join(siteRoot, 'dist/sample/start/first/index.html'), 'utf8'), /comment of an author/i);
  // A directive is refused in a page of the project, and still works in one of this repository.
  assert.equal(load(readFileSync(join(siteRoot, 'dist/index.html'), 'utf8'))('main aside.starlight-aside').length, 1);

  // The site shows no hero but that of a start page. Without a message, this page would have no title.
  write(beside, '---\ntitle: Beside\nhero:\n  title: Large\n---\nBeside\n');
  await assert.rejects(build({ ...siteConfig(list), logLevel: 'silent' }), /The page samples\/first has the field hero, which this site shows only in the layout start/);
  rmSync(beside);

  // Astro only warns when two pages have one address, and drops one.
  write(join(siteRoot, 'src/pages/sample/start/first/index.astro'), '<p>x</p>\n');
  await assert.rejects(build(siteConfig(list)), /sample\/start\/first/);
  console.log(`A hero outside of a start page: refused\nTwo pages at one address: refused\nA site built from the accepted examples of ${project.name}: names, links, code, headings, left column and start page`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
  rmSync(siteRoot, { recursive: true, force: true });
}
