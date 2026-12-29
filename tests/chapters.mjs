// Where the links of a chapter lead, and which of them stop the build. The links of a guide page and
// those into the Rust reference have their tests in pages.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { findItem, namesIn } from '../src/declarations.mjs';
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
  origin: 'https://docs.example', site: '/open-control-docs/', section: 'sample/', projects: new Map(), others: new Map([['other/', new Set(['', 'rules/', 'docs/a.html'])]]),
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
  // Each takes less than half a second. If a search started over at each quote or line, it would take minutes.
  // So each runs in a program of its own, which is stopped at the limit, and before anything here reads a large file.
  const module = new URL('../src/declarations.mjs', import.meta.url).href;
  for (const [name, part, start] of [['a text without its end', '\\"', '"'], ['a declaration in every line', 'fn x() {}\n', ''], ['a here-document without a line', '<<A ', ''], ['macros in macros', 'macro_rules! x { ', '']]) {
    for (const file of ['x.rs', 'x.py', 'x.sh']) {
      const { error, status, stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', `
        import { namesIn } from ${JSON.stringify(module)};
        const [part, start] = ${JSON.stringify([part, start])};
        namesIn('${file}', start + part.repeat(Math.floor((${limits.source} - start.length) / part.length)));`],
      { timeout: 15_000, killSignal: 'SIGKILL', encoding: 'utf8' });
      assert(!error, `${file}: ${name} takes more than 15 seconds (${error?.message})`);
      assert.equal(status, 0, stderr);
    }
  }
  console.log('Source files of 1 MB, made to be slow: read in time');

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
    ['docs/design.md', '../src/deep/data.json#L14', `${there}src/deep/data.json#L14`],
    ['docs/design.md', '../src/deep/', `${there}src/deep`],
    ['docs/old/note.md', '../../src/run.rs', `${there}src/run.rs`],
    ['docs/design.md', '../src/run.rs#prepare', `${there}src/run.rs#L14`],
    ['docs/design.md', '../src/run.rs#Frame', `${there}src/run.rs#L10`],
    ['docs/design.md', '../src/run.rs#write', `${there}src/run.rs#L11`],
    ['docs/design.md', '../src/run.rs#enter', `${there}src/run.rs#L21`],
    ['docs/design.md', 'https://example.org/a?b#c', 'https://example.org/a?b#c'],
    ['docs/design.md', 'https://docs.example/open-control-docs/other/rules/#a', '/open-control-docs/other/rules/#a'],
    ['docs/design.md', 'https://docs.example/open-control-docs/other/docs/a.html', '/open-control-docs/other/docs/a.html'],
    ['docs/design.md', 'https://docs.example/open-control-docs/other/', '/open-control-docs/other/'],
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
    ['link with a question mark', ['design.md?x', 'design.md?x#a', '../src/run.rs?x', '?x'], /has a question mark, which only a link that leaves the site can have$/],
    ['page of another section', ['https://docs.example/open-control-docs/other/new/', 'https://docs.example/open-control-docs/other/rules', 'https://docs.example/open-control-docs/other/rules/?x'], /leads to no page of the section other\/ in its pinned version$/],
    ['address', ['javascript:x', 'http://example.org', 'mailto:a@example.org', '//example.org', 'https://docs.example/open-control-docs/', ''], /cannot lead to|has to start with https|leads to this site|names no file|no valid address/],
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

  // A build reads a source file once, however many links name an item of it. A file with the old size and time
  // counts as the same one, so a second reading would show here.
  const changing = join(root, 'src/changing.rs');
  const line = () => linked('[x](../src/changing.rs#a)', 'docs/design.md')?.replace(there, '');
  const [once, later] = [new Date(1e12), new Date(2e12)];
  utimesSync(changing, once, once);
  assert.equal(line(), 'src/changing.rs#L1');
  writeFileSync(changing, '\nfn a() {}');
  utimesSync(changing, once, once);
  assert.equal(line(), 'src/changing.rs#L1');
  // An edit counts at once, which `npm run dev` needs: one of the same length, and one that takes the item away or brings it back.
  utimesSync(changing, later, later);
  assert.equal(line(), 'src/changing.rs#L2');
  writeFileSync(changing, 'fn other() {}\n');
  assert.throws(line, /src\/changing\.rs has no declarations of a\./);
  writeFileSync(changing, '\n\n\nfn a() {}\n');
  assert.equal(line(), 'src/changing.rs#L4');

  /** The mistakes of a chapter in a project with these files besides, all of one text. @param {string[]} names @param {string} text @param {string[]} links */
  const crowded = (names, text, links) => {
    const project = { ...guide.project, files: new Set([...guide.project.files, ...names]) };
    for (const name of names) writeFileSync(join(root, name), text);
    const $ = markdown(links.map(href => `[x](${href})`).join('\n\n'));
    try {
      linkChapter($, 'docs/design.md', { ...guide, project });
    } catch (error) {
      return /** @type {Error} */ (error).message.split('\n').slice(1);
    }
    return [];
  };
  const large = Array.from({ length: limits.sources / limits.source + 2 }, (_, i) => `src/large-${i}.sh`);
  const manyLines = Array.from({ length: limits.source / 10 }, (_, i) => `a${String(i).padStart(7, '0')}=\n`).join('');
  assert.equal(manyLines.length, limits.source);
  assert(namesIn('x.sh', manyLines).length < manyLines.length, 'What a build keeps of a file is not longer than the file');
  assert.deepEqual(crowded(large, manyLines, large.map(name => `../${name}#none`)), large.map((name, i) => i < 20
    ? `docs/design.md: the link "../${name}#none": ${name} has no declarations of none. A link needs the name of exactly one`
    : `docs/design.md: the link "../${name}#none": ${name}: with this file, the links to items need 21000000 bytes of source files. At most 20000000 are possible in one build`));
  const items = Array.from({ length: limits.items + 1 }, (_, i) => `a${i}`);
  const itemLinks = items.map(name => `../src/items.rs#${name}`);
  const itemText = items.map(name => `fn ${name}() {}\n`).join('');
  assert.deepEqual(crowded(['src/items.rs'], itemText, [...itemLinks.slice(1), ...itemLinks.slice(1)]), [], 'The same item counts once');
  assert.deepEqual(crowded(['src/items.rs'], itemText, itemLinks),
    ['docs/design.md: the link "../src/items.rs#a2000": src/items.rs: with a2000, the links name more than 2000 items of source files, which is the most for one build']);
  const shown = crowded([], '', Array(limits.mistakes + 7).fill('missing.md'));
  assert.deepEqual([shown.length, shown.at(-1)], [limits.mistakes + 1, 'docs/design.md: and 7 more']);
  console.log('Limits of a build: the bytes of source files, the items in them, and the mistakes that are shown');

  /** @param {string} file @param {string} text @param {string} name */
  const linesOf = (file, text, name) => namesIn(file, text).split('\n').flatMap((found, i) => found === name ? [i + 1] : []);
  const python = '"""\ndef a(): pass\n"""\n# def a(): pass\nclass B:\n    async def a(self): pass\nC: int = 1\nD = "\'"\nD == 1\ntry:\n    pass\nfinally: \n    pass\nE: "B"\n';
  const shell = '# a() {\ncat <<\'END\' > x\na() {\nEND\n"\na() {\n"\necho $# \\" ; # a() {\na() {\n  :\n}\nfunction b\n{\n  C=1\n}\nreadonly C=2\necho <<< "$C"\nd() ( : )\n';
  assert.deepEqual(['a', 'B', 'C', 'D', 'try', 'finally', 'E'].map(name => linesOf('x.py', python, name)), [[6], [5], [7], [8], [], [], [14]]);
  assert.deepEqual(['a', 'b', 'C', 'd'].map(name => linesOf('x.sh', shell, name)), [[9], [12], [16], [18]]);
  console.log('Lines of items in Rust, Python and shell: comments, texts and macros left out');

  assert.deepEqual(['b', 'c', 'd', '', 'a\nb'].map(name => findItem('\na\nb\nb\n\nc', name)),
    [{ count: 2, line: 3 }, { count: 1, line: 6 }, { count: 0, line: 0 }, { count: 0, line: 0 }, { count: 0, line: 0 }]);
} finally {
  rmSync(root, { recursive: true, force: true });
}
