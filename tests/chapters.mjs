// Where the links of a chapter lead, and which of them stop the build. The links of a guide page and
// those into the Rust reference have their tests in pages.mjs.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { itemsOf } from '../src/declarations.mjs';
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
pub unsafe extern "C" fn enter() {}
#[cfg(unix)]
pub extern "C" fn twin() {}
#[cfg(windows)]
pub fn twin() {}
`;
/** @type {Record<string, string>} */
const files = {
  'docs/README.md': '', 'docs/design.md': '', 'docs/draft.md': '', 'docs/old/note.md': '', 'docs/guide/first.md': '', 'docs/picture.svg': '',
  'README.md': '', 'src/run.rs': run, 'src/deep/data.json': '', 'src/large.rs': 'x'.repeat(limits.source + 1),
  'src/a#b/x.txt': '', 'src/a?b/x.txt': '', 'src/a%41/x.txt': '', 'src/a b/x.txt': '', 'src/changing.rs': 'fn a() {}\n',
};
/** @type {Record<string, string | Uint8Array>} */
const contents = { ...files, 'src/bytes.rs': new Uint8Array([0xff, 0xfe, 0]) };
for (const [file, text] of Object.entries(contents)) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
/** @type {import('../src/pages.mjs').Guide} */
const guide = {
  origin: 'https://docs.example', site: '/open-control-docs/', section: 'sample/', projects: new Map(),
  project: { name: 'sample', root, repository: 'https://github.com/owner/sample', version: '1.2.3', tag: 'v1.2.3', commit: 'a', pinned: 'b', files: new Set(Object.keys(contents)) },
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
    ['docs/design.md', '../src/run.rs#enter', `${there}src/run.rs#L21`],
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
    ['folder by a name that an address would read in another way', ['../src/a%23b', '../src/a%3Fb', '../src/a%2541', '../src/a%20b/'], /the project sample has no file src\/a/],
    ['place in a folder', ['../src/deep#go', '../src/deep/#go'], /src\/deep is a folder, which has no place #go$/],
    ['item of a source file', ['../src/run.rs#missing', '../src/run.rs#prepare()', '../src/run.rs#.*'], /src\/run\.rs has no declarations of /],
    ['line of a source file', ['../src/run.rs#L14', '../src/run.rs#L14-L16'], /: #L14\S* is a line of src\/run\.rs\. A link names a declaration, not a line$/],
    ['item with two declarations', ['../src/run.rs#new', '../src/run.rs#twin'], /src\/run\.rs has 2 declarations of (?:new|twin)\./],
    ['item of a file that is too large', ['../src/large.rs#x'], /^docs\/design\.md: the link "\.\.\/src\/large\.rs#x": src\/large\.rs: the file has 1000001 bytes\. At most 1000000 are possible$/],
    ['item of a file that is not text', ['../src/bytes.rs#x'], /^docs\/design\.md: the link "\.\.\/src\/bytes\.rs#x": src\/bytes\.rs: .*not valid/],
    ['address', ['javascript:x', 'http://example.org', 'mailto:a@example.org', '//example.org', 'https://docs.example/open-control-docs/', 'design.md?x', ''], /cannot lead to|has to start with https|leads to this site|names no file|no valid address/],
  ];
  // markdown-it makes no link of some of these, so they are put in afterwards.
  for (const [kind, links, message] of broken) {
    for (const href of links) {
      const $ = markdown('[x](y)');
      $('a').attr('href', href);
      assert.throws(() => linkChapter($, 'docs/design.md', guide), error => {
        const [heading, line, ...more] = /** @type {Error} */ (error).message.split('\n');
        assert.deepEqual([heading, more], ['Links that lead nowhere:', []]);
        assert(line.startsWith(`docs/design.md: the link "${href}"`) || line.startsWith('docs/design.md: a link cannot lead to'), line);
        assert.match(line, message, `${kind}: ${href}`);
        return true;
      }, `${kind}: ${href}`);
    }
  }
  assert.throws(() => linked('[a](missing.md) [b](README.md) ![c](missing.svg)', 'docs/design.md'), { message: `Links that lead nowhere:
docs/design.md: the link "missing.md" leads to no file of the project
docs/design.md: the link "missing.svg" leads to no file of the project` });
  console.log(`Links of a chapter that stop the build, each with its message: a broken ${broken.map(([kind]) => kind).join(', ')}`);

  // A build reads a source file once, however many links name an item of it.
  const changing = '[x](../src/changing.rs#a)';
  assert.equal(linked(changing, 'docs/design.md'), `${there}src/changing.rs#L1`);
  writeFileSync(join(root, 'src/changing.rs'), '\nfn a() {}\n');
  assert.equal(linked(changing, 'docs/design.md'), `${there}src/changing.rs#L1`);

  /** @param {string} file @param {string} text @param {string} name */
  const linesOf = (file, text, name) => itemsOf(file, text).get(name) ?? [];
  const python = '"""\ndef a(): pass\n"""\n# def a(): pass\nclass B:\n    async def a(self): pass\nC: int = 1\nD = "\'"\nD == 1\ntry:\n    pass\nfinally: \n    pass\nE: "B"\n';
  const shell = '# a() {\ncat <<\'END\' > x\na() {\nEND\n"\na() {\n"\necho $# \\" ; # a() {\na() {\n  :\n}\nfunction b\n{\n  C=1\n}\nreadonly C=2\necho <<< "$C"\nd() ( : )\n';
  assert.deepEqual(['a', 'B', 'C', 'D', 'try', 'finally', 'E'].map(name => linesOf('x.py', python, name)), [[6], [5], [7], [8], [], [], [14]]);
  assert.deepEqual(['a', 'b', 'C', 'd'].map(name => linesOf('x.sh', shell, name)), [[9], [12], [16], [18]]);
  console.log('Lines of items in Rust, Python and shell: comments, texts and macros left out');

  // Each takes less than half a second. If a search started over at each quote or line, it would take minutes.
  /** @param {string} part @param {string} [start] */
  const longest = (part, start = '') => start + part.repeat(Math.floor((limits.source - start.length) / part.length));
  for (const [name, text] of [['a text without its end', longest('\\"', '"')], ['a declaration in every line', longest('fn x() {}\n')], ['a here-document without a line', longest('<<A ')], ['macros in macros', longest('macro_rules! x { ')]]) {
    for (const file of ['x.rs', 'x.py', 'x.sh']) {
      const before = performance.now();
      itemsOf(file, text);
      const time = performance.now() - before;
      assert(time < 15_000, `${file}: ${name} took ${time} ms`);
    }
  }
  assert.equal(linesOf('x.rs', longest('fn x() {}\n'), 'x').at(-1), 100_000);
  console.log('Source files of 1 MB, made to be slow: read in time');
} finally {
  rmSync(root, { recursive: true, force: true });
}
