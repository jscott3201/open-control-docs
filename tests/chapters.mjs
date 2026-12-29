// Where the links of a chapter lead, and which of them stop the build. The links of a guide page and
// those into the Rust reference have their tests in pages.mjs.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { linesOf } from '../src/declarations.mjs';
import { limits } from '../src/names.mjs';
import { linkChapter, markdown } from '../src/reference.mjs';

const root = mkdtempSync(join(tmpdir(), 'site-chapters-'));
const run = `/// fn prepare() is in a comment.
/* fn prepare() {} */
const TEXT: &str = "
fn prepare() {}
";
const RAW: &str = r#"
fn prepare() {} // "
"#;
const QUOTE: char = '"';
struct Frame<'a>(&'a str);
macro_rules! write {
    ($x:tt) => { fn prepare() { [$x] } };
}
pub(crate) const unsafe fn prepare() {}
impl Frame<'_> {
    fn new() {}
}
impl Other {
    fn new() {}
}
`;
/** @type {Record<string, string>} */
const files = {
  'docs/README.md': '', 'docs/design.md': '', 'docs/draft.md': '', 'docs/old/note.md': '', 'docs/guide/first.md': '', 'docs/picture.svg': '',
  'README.md': '', 'src/run.rs': run, 'src/deep/data.json': '', 'src/large.rs': 'x'.repeat(limits.source + 1),
};
for (const [file, text] of Object.entries(files)) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
/** @type {import('../src/pages.mjs').Guide} */
const guide = {
  origin: 'https://docs.example', site: '/open-control-docs/', section: 'sample/', projects: new Map(),
  project: { name: 'sample', root, repository: 'https://github.com/owner/sample', version: '1.2.3', tag: 'v1.2.3', commit: 'a', pinned: 'b', files: new Set(Object.keys(files)) },
  list: { pages: [], groups: [], chapters: ['docs/README.md', 'docs/design.md'], archive: ['docs/old/note.md'], files: ['docs/picture.svg'], unpublished: ['docs/draft.md'],
    addresses: new Map([['docs/README.md', '/docs/index.html'], ['docs/design.md', '/docs/design.html'], ['docs/old/note.md', '/docs/old/note.html'], ['docs/guide/first.md', '/start/first/'], ['docs/picture.svg', '/docs/picture.svg']]) },
};
/** The address of the first link or picture. @param {string} text @param {string} file */
function linked(text, file) {
  const $ = markdown(text);
  linkChapter($, file, guide);
  return $('a').attr('href') ?? $('img').attr('src');
}

try {
  const here = '/open-control-docs/sample/';
  const there = 'https://github.com/owner/sample/blob/b/';
  for (const [file, href, address] of [
    ['docs/design.md', 'README.md', `${here}docs/index.html`],
    ['docs/design.md', './old/note.md#a', `${here}docs/old/note.html#a`],
    ['docs/design.md', '#a', `${here}docs/design.html#a`],
    ['docs/old/note.md', '#a', `${here}docs/old/note.html#a`],
    ['docs/old/note.md', '../design.md', `${here}docs/design.html`],
    ['docs/old/note.md', '../../docs/design.md', `${here}docs/design.html`],
    ['docs/design.md', 'guide/first.md#a', `${here}start/first/#a`],
    ['docs/design.md', '../README.md', `${there}README.md`],
    ['docs/design.md', '../README.md#a-heading', `${there}README.md#a-heading`],
    ['docs/design.md', '../src/deep', `${there}src/deep`],
    ['docs/design.md', '../src/deep/', `${there}src/deep`],
    ['docs/old/note.md', '../../src/run.rs', `${there}src/run.rs`],
    ['docs/design.md', '../src/run.rs#prepare', `${there}src/run.rs#L14`],
    ['docs/design.md', '../src/run.rs#Frame', `${there}src/run.rs#L10`],
    ['docs/design.md', '../src/run.rs#write', `${there}src/run.rs#L11`],
    ['docs/design.md', 'https://example.org/a?b#c', 'https://example.org/a?b#c'],
  ]) assert.equal(linked(`[x](${href})`, file), address, `${file}: ${href}`);
  assert.equal(linked('![x](picture.svg)', 'docs/design.md'), `${here}docs/picture.svg`);

  /** @type {[kind: string, links: string[], message: RegExp][]} */
  const broken = [
    ['page', ['missing.md', 'design', 'Design.md', '/docs/design.md'], /leads to no file of the project$/],
    ['page by a path from the root', ['/design.md'], /leads to a file that is not on the site$/],
    ['page that is not on the site', ['draft.md'], /leads to a file that is not on the site$/],
    ['source file', ['../src/missing.rs', '../src/Run.rs', '../src/missing.rs#prepare', '../sr', '../src/run.rs/', '../missing/', '../.git/config'], /the project sample has no file /],
    ['path that leads out', ['../../outside.md', '../../sample/README.md'], /leads to no file of the project$/],
    ['item of a source file', ['../src/run.rs#missing', '../src/run.rs#L14', '../src/run.rs#prepare()', '../src/run.rs#.*'], /src\/run\.rs has no declarations of /],
    ['item with two declarations', ['../src/run.rs#new'], /src\/run\.rs has 2 declarations of new\./],
    ['item of a file that is too large', ['../src/large.rs#x'], /has 1000001 bytes/],
    ['address', ['javascript:x', 'http://example.org', 'mailto:a@example.org', '//example.org', 'https://docs.example/open-control-docs/', 'design.md?x', ''], /cannot lead to|has to start with https|leads to this site|names no file|no valid address/],
  ];
  // markdown-it makes no link of some of these, so they are put in afterwards.
  for (const [kind, links, message] of broken) {
    for (const href of links) {
      const $ = markdown('[x](y)');
      $('a').attr('href', href);
      assert.throws(() => linkChapter($, 'docs/design.md', guide), error => {
        const [heading, line, ...more] = /** @type {Error} */ (error).message.split('\n');
        assert.deepEqual([heading, more], ['Links of a chapter that lead nowhere:', []]);
        assert.match(line, /^docs\/design\.md: /);
        assert.match(line, message, `${kind}: ${href}`);
        return true;
      }, `${kind}: ${href}`);
    }
  }
  assert.throws(() => linked('[a](missing.md) [b](README.md) ![c](missing.svg)', 'docs/design.md'), { message: `Links of a chapter that lead nowhere:
docs/design.md: the link "missing.md" leads to no file of the project
docs/design.md: the link "missing.svg" leads to no file of the project` });
  console.log(`Links of a chapter that stop the build, each with its message: a broken ${broken.map(([kind]) => kind).join(', ')}`);

  const python = '"""\ndef a(): pass\n"""\n# def a(): pass\nclass B:\n    async def a(self): pass\nC: int = 1\nD = "\'"\nD == 1\ntry:\n    pass\nfinally: \n    pass\n';
  const shell = '# a() {\ncat <<\'END\' > x\na() {\nEND\n"\na() {\n"\necho $# \\" ; # a() {\na() {\n  :\n}\nfunction b\n{\n  C=1\n}\nreadonly C=2\necho <<< "$C"\nd() ( : )\n';
  assert.deepEqual(['a', 'B', 'C', 'D', 'try', 'finally'].map(name => linesOf('x.py', python, name)), [[6], [5], [7], [8], [], []]);
  assert.deepEqual(['a', 'b', 'C', 'd'].map(name => linesOf('x.sh', shell, name)), [[9], [12], [16], [18]]);
  console.log('Lines of items in Rust, Python and shell: comments, texts and macros left out');
} finally {
  rmSync(root, { recursive: true, force: true });
}
