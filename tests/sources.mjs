// What the build takes from a project is the pinned commit, or nothing, and Git writes nowhere but
// in the checkout. Small repositories in a temporary folder stand in for all the others.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import pins from '../pins.json' with { type: 'json' };
import { differences, listing } from '../differences.mjs';
import { fetchSource } from '../fetch-sources.mjs';
import { git, gitOutside, mostOutput, toolEnvironment } from '../src/processes.mjs';
import { checkPin, projectOf, readPins, requireCleanCheckout, requirePinned } from '../src/sources.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'site-sources-'));

/** @param {string} root @param {string[]} args */
function identified(root, ...args) {
  return git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args);
}

/** @param {string} root @param {string} content */
function commit(root, content) {
  writeFileSync(join(root, 'text.md'), content);
  git(root, 'add', '--all');
  identified(root, 'commit', '--quiet', '--message', content);
  return git(root, 'rev-parse', 'HEAD');
}

/** A repository with one commit, and this repository's rules for ignored files. @param {string} name */
function repository(name) {
  const root = join(scratch, name);
  gitOutside(scratch, 'init', '--quiet', '--template=', root);
  copyFileSync('.gitignore', join(root, '.gitignore'));
  commit(root, `first text of ${name}`);
  return root;
}

/** Every file of a repository with its content. @param {string} root */
function snapshot(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory()).map(entry => {
    const path = join(entry.parentPath, entry.name);
    return `${path} ${entry.isSymbolicLink() ? readlinkSync(path) : readFileSync(path, 'base64')}`;
  }).sort();
}

/** @param {string} path @param {string} content */
function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

// The texts of a release can come from a later commit, if that changes nothing else. Each commit here has
// the files of its first parent with a few changes, and goes through the same steps as in a build.
function checkLaterTexts() {
  const root = repository('texts');
  git(root, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  /** @typedef {Record<string, [mode: string, content: string]|undefined>} Change */
  // Git gives two commits with the same content in one second the same name, so each has a message of its own.
  let commits = 0;
  /** @param {string[]} parents @param {Change} change */
  const after = (parents, change) => {
    git(root, 'read-tree', parents[0]);
    for (const [path, entry] of Object.entries(change)) {
      const content = join(scratch, 'content');
      writeFileSync(content, entry?.[1] ?? '');
      if (entry) git(root, 'update-index', '--add', '--cacheinfo', `${entry[0]},${entry[0] === '160000' ? parents[0] : git(root, 'hash-object', '-w', content)},${path}`);
      else git(root, 'update-index', '--force-remove', path);
    }
    return identified(root, 'commit-tree', git(root, 'write-tree'), ...parents.flatMap(parent => ['-p', parent]), '-m', `commit ${++commits}`);
  };
  /** @param {string} content @returns {[string, string]} */
  const plain = content => ['100644', content];
  const older = after([git(root, 'rev-parse', 'HEAD')], {
    'docs/site.json': plain('{}'), 'docs/page.md': plain('page'), 'docs/run.sh': ['100755', 'run'], 'docs/link.md': ['120000', 'page.md'], 'src/lib.rs': plain('lib'),
  });
  const released = after([older], { 'src/lib.rs': plain('released') });
  identified(root, 'tag', '--annotate', 'v1.2.3', '--message', 'release', released);
  const corrected = after([released], { 'docs/page.md': plain('corrected') });
  const developed = after([released], { 'docs/page.md': plain('new'), 'src/lib.rs': plain('new') });
  const undone = after([after([released], { 'src/lib.rs': plain('x') })], { 'src/lib.rs': plain('released'), 'docs/new.md': plain('new') });

  /** Name the commit that has the corrections of the release. @param {string} commit */
  const branch = commit => git(root, 'update-ref', 'refs/heads/site/v1.2.3', commit);
  let checkouts = 0;
  /** @param {string} checkout @param {boolean} [trial] */
  const sourceOf = (checkout, trial = false) => ({ name: 'engine', repository: pathToFileURL(root).href, tag: 'v1.2.3', commit: released, checkout, trial,
    root: join(scratch, `texts-${++checkouts}/engine`), local: undefined });
  /** @param {ReturnType<typeof sourceOf>} source */
  const fetched = source => {
    fetchSource(source);
    assert.equal(git(source.root, 'rev-parse', 'HEAD'), source.checkout);
    // A second run needs no fetch, and a reader still checks out the release.
    fetchSource({ ...source, repository: 'https://name.invalid' });
    assert.deepEqual([projectOf(source).commit, projectOf(source).pinned], [released, source.checkout]);
  };
  const accepted = {
    'the release itself': released,
    'a corrected text': corrected,
    'a second correction': after([corrected], { 'docs/page.md': plain('again') }),
    'a new, a renamed and a deleted text': after([released], { 'docs/new.md': plain('new'), 'docs/guide/page.md': plain('page'), 'docs/page.md': undefined, 'docs/run.sh': undefined, 'docs/link.md': undefined }),
    'a merge of two corrections': after([corrected, after([released], { 'docs/new.md': plain('new') })], { 'docs/new.md': plain('new') }),
    'a change of code that was taken back': undone,
  };
  for (const [name, commit] of Object.entries(accepted)) {
    branch(commit);
    assert.doesNotThrow(() => fetched(sourceOf(commit)), name);
  }

  /** @type {[string, string, RegExp][]} */
  const refused = [
    ['an older commit', older, /gave no history from the tag v1\.2\.3 to the commit [0-9a-f]{40}\. That has to be a later one, on the branch site\/v1\.2\.3$/],
    ['a commit beside the release, with its files', after([older], { 'src/lib.rs': plain('released') }), /does not come after the release v1\.2\.3$/],
    ['a correction that starts before the release', after([older], { 'src/lib.rs': plain('released'), 'docs/page.md': plain('x') }), /does not come after the release v1\.2\.3$/],
    ['a changed file outside the folder', after([corrected], { 'src/lib.rs': plain('x') }), /\nsrc\/lib\.rs is not in docs\/$/],
    ...['crates/a/src/lib.rs', 'Cargo.lock', 'scripts/docs/stage.py', 'tools/golden-gen/goldens/a.json'].map(path => /** @type {[string, string, RegExp]} */ (
      [`a change of ${path}`, after([corrected], { [path]: plain('x') }), RegExp(`:\n${path.replace('.', '\\.')} is not in docs/$`)])),
    ['a merge that brings in something else', after([corrected, developed], { 'src/lib.rs': plain('new') }), /\nsrc\/lib\.rs is not in docs\/$/],
    ['a merge into the work after the release', after([developed, corrected], {}), /\nsrc\/lib\.rs is not in docs\/$/],
    ['a file renamed out of the folder', after([released], { 'docs/page.md': undefined, 'page.md': plain('page') }), /\npage\.md is not in docs\/$/],
    ['a file renamed into the folder', after([released], { 'src/lib.rs': undefined, 'docs/lib.rs': plain('released') }), /\nsrc\/lib\.rs is not in docs\/$/],
    ['folders with almost the same name', after([released], { 'Docs/page.md': plain('x'), 'docs-old/page.md': plain('x'), 'src/docs/page.md': plain('x') }), /\nDocs\/page\.md .*\ndocs-old\/page\.md .*\nsrc\/docs\/page\.md is not in docs\/$/],
    ['a text that becomes a program', after([released], { 'docs/page.md': ['100755', 'page'] }), /\ndocs\/page\.md is a program, not a plain file$/],
    ['a program that becomes a text', after([released], { 'docs/run.sh': plain('run') }), /\ndocs\/run\.sh was a program in the release$/],
    ['a link in place of a text', after([released], { 'docs/page.md': ['120000', '../src/lib.rs'] }), /\ndocs\/page\.md is a link, not a plain file$/],
    ['a text in place of a link', after([released], { 'docs/link.md': plain('x') }), /\ndocs\/link\.md was a link in the release$/],
    ['a link that leads elsewhere', after([released], { 'docs/link.md': ['120000', '../src/lib.rs'] }), /\ndocs\/link\.md is a link, not a plain file$/],
    ['another repository in the folder', after([released], { 'docs/other': ['160000', ''] }), /\ndocs\/other is another repository, not a plain file$/],
    ['another repository in place of the folder', after([released], { 'docs/page.md': undefined, 'docs/run.sh': undefined, 'docs/link.md': undefined, 'docs/site.json': undefined, docs: ['160000', ''] }), /\ndocs is not in docs\/$/],
    ['a name that a log would read', after([released], { '::error::x\n##[error]y': plain('x') }), /:\n\\u\{3a\}:error::x\\u\{a\}#\\u\{23\}\[error\]y is not in docs\/$/],
    ['a drawing without the list that has it checked', after([released], { 'docs/site.json': undefined, 'docs/drawing.svg': plain('<svg><script/></svg>') }), /has no docs\/site\.json, which a corrected text needs$/],
    ['many files', after([released], Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`x${i}`, plain('x')]))), /(?:\nx\d+ is not in docs\/){20}\nand 10 more$/],
  ];
  for (const [name, commit, message] of refused) {
    branch(commit);
    assert.throws(() => fetched(sourceOf(commit)), message, name);
    assert.throws(() => fetched(sourceOf(commit, true)), Error, `As a trial: ${name}`);
  }
  // The merge above is refused for its files alone. With those of the corrections, it is accepted.
  const merged = after([corrected, developed], {});
  branch(merged);
  assert.doesNotThrow(() => fetched(sourceOf(merged)));

  // What the list of differences says. A corrected line that development has in the same file counts as there.
  const changedLines = after([released], { 'docs/page.md': plain('new line\n\nshared'), 'docs/new.md': plain('a\nb'), 'docs/list.md': plain('x'), 'docs/run.sh': undefined, 'docs/link.md': undefined });
  const elsewhere = after([released], { 'docs/page.md': plain('  shared\npage\nmore'), 'docs/new.md': plain('a\nb'), 'docs/link.md': undefined });
  assert.deepEqual(differences(root, released, changedLines, elsewhere), [
    { path: 'docs/link.md', state: 'deleted', missing: [] },
    { path: 'docs/list.md', state: 'new', missing: ['development does not have this file'] },
    { path: 'docs/new.md', state: 'new', missing: [] },
    { path: 'docs/page.md', state: 'changed', missing: ['+ new line', '- page'] },
    { path: 'docs/run.sh', state: 'deleted', missing: ['development still has this file'] },
  ]);
  const reordered = after([changedLines], { 'docs/page.md': plain('shared\nnew line') });
  const missing = (/** @type {string} */ from, /** @type {string} */ to, /** @type {string} */ development) => differences(root, from, to, development).map(entry => entry.missing);
  assert.deepEqual(missing(changedLines, reordered, elsewhere), [['the same lines as in the release, in another order or number. Compare the file yourself']]);
  assert.deepEqual(missing(changedLines, reordered, reordered), [[]]);
  assert.deepEqual(missing(changedLines, after([changedLines], { 'docs/page.md': plain('page') }), elsewhere), [['- shared']], 'The line that is gone in both is no question');
  assert.deepEqual(differences(root, released, changedLines, changedLines).filter(({ missing }) => missing.length), [], 'Development has everything');
  assert.deepEqual(differences(root, released, released, elsewhere), []);
  // The release has no new file, so what was taken out of one is found in its first version.
  const firstVersion = after([corrected], { 'docs/new.md': plain('kept\nwrong\ngone') });
  const secondVersion = after([after([firstVersion], { 'docs/page.md': plain('x') })], { 'docs/new.md': plain('kept\nright') });
  assert.deepEqual(differences(root, released, secondVersion, after([released], { 'docs/new.md': plain('wrong') })).at(0), { path: 'docs/new.md', state: 'new', missing: ['+ kept', '+ right', '- wrong'] });
  const pinnedTexts = { root, tag: 'v1.2.3', commit: released, checkout: changedLines };
  assert.deepEqual(listing(pinnedTexts, elsewhere, new Map([['docs/page.md', '/page/']])), [
    `Texts of ${changedLines} that differ from the release v1.2.3, compared with development at ${elsewhere}.`,
    '+ is a corrected line that development does not have, and - one that was taken out here and is still there.',
    'The release does not have a new file, so - counts there from the first version of the file after the release.',
    '', 'docs/link.md (deleted): no page', '', 'docs/list.md (new): not on the site', '    development does not have this file', '', 'docs/new.md (new): not on the site',
    '', 'docs/page.md (changed): /page/', '    + new line', '    - page', '', 'docs/run.sh (deleted): no page', '    development still has this file',
    '', '5 files differ from the release. Development does not have all of 3:', '  docs/list.md', '  docs/page.md', '  docs/run.sh',
  ]);
  assert.equal(listing({ ...pinnedTexts, checkout: corrected }, corrected, new Map()).at(-1), '1 file differs from the release. Development has all of it.');

  // Only the branch for corrections keeps a commit.
  assert.doesNotThrow(() => fetched(sourceOf(corrected)), 'The branch has moved on');
  const unmerged = after([corrected], { 'docs/page.md': plain('unmerged') });
  git(root, 'update-ref', 'refs/heads/a-pull-request', unmerged);
  const notMerged = /is not on the branch site\/v1\.2\.3\. Merge the correction there first, and name the commit that it has then$/;
  assert.throws(() => fetched(sourceOf(unmerged)), notMerged);
  branch(released);
  assert.throws(() => fetched(sourceOf(unmerged)), notMerged);
  git(root, 'update-ref', '-d', 'refs/heads/site/v1.2.3');
  assert.throws(() => fetched(sourceOf(unmerged)), /That has to be a later one, on the branch site\/v1\.2\.3$/);
  const tried = sourceOf(unmerged, true);
  fetched(tried);
  assert.throws(() => requirePinned({ ...tried, trial: false }), notMerged);
  branch(unmerged);
  fetched({ ...tried, trial: false });
  console.log(`A later commit, accepted: ${Object.keys(accepted).join('; ')}\nA later commit, refused: ${refused.map(([name]) => name).join('; ')}`);
  console.log('A corrected text on the branch of the release accepted, also behind its end; on another branch refused, except in a trial');
}

try {
  // As in a hook of another repository: from here on, Git's own variables lead there.
  const bystander = repository('bystander');
  const untouched = snapshot(bystander);
  Object.assign(process.env, {
    GIT_DIR: join(bystander, '.git'), GIT_COMMON_DIR: join(bystander, '.git'), GIT_WORK_TREE: bystander,
    GIT_INDEX_FILE: join(bystander, '.git/index'), GIT_OBJECT_DIRECTORY: join(bystander, '.git/objects'), GIT_PREFIX: 'x/',
  });

  const upstream = repository('upstream');
  git(upstream, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  const released = commit(upstream, 'released');
  identified(upstream, 'tag', '--annotate', 'v1.2.3', '--message', 'release');
  const later = commit(upstream, 'later');
  identified(upstream, 'tag', '--annotate', 'v1.2.4', '--message', 'next release');

  const source = { name: 'engine', repository: pathToFileURL(upstream).href, tag: 'v1.2.3', commit: released, checkout: released, trial: false,
    root: join(scratch, 'sources/engine'), local: undefined };
  const { root } = source;
  const text = join(root, 'text.md');
  const head = () => git(root, 'rev-parse', 'HEAD');
  fetchSource(source);
  assert.equal(head(), released);
  assert.equal(git(root, 'rev-list', '--count', '--all'), '1', 'Only the pinned commit is fetched');

  /** A pin that names another commit for the tag. @param {string} commit */
  const at = commit => ({ commit, checkout: commit });
  assert.throws(() => fetchSource({ ...source, ...at(later) }), /names commit [0-9a-f]{40} for the tag v1\.2\.3 of engine, but the tag is [0-9a-f]{40}$/);
  assert.throws(() => fetchSource({ ...source, checkout: later, trial: true }), /\ntext\.md is not in docs\/$/);
  assert.throws(() => fetchSource({ ...source, name: 'other', checkout: later, trial: true }), /the texts of other cannot be corrected without a new release$/);
  assert.throws(() => fetchSource({ ...source, ...at('0'.repeat(40)) }), /did not give the tag v1\.2\.3 and the commit 0{40}/);
  assert.throws(() => fetchSource({ ...source, tag: 'v9.9.9' }), /did not give the tag v9\.9\.9/);
  assert.throws(() => requirePinned({ ...source, tag: 'v9.9.9' }), /for the tag v9\.9\.9 of engine, but the tag is missing/);
  assert.equal(head(), released, 'A refused pin leaves the checkout alone');
  assert.throws(() => requirePinned({ ...source, ...at(later) }), /is at .* not at/);
  assert.throws(() => requirePinned({ ...source, local: root }), /DOCS_SOURCE_ENGINE is only for npm run dev/);
  assert.throws(() => fetchSource({ ...source, local: root }), /DOCS_SOURCE_ENGINE is only for npm run dev/);
  // A pin without a section here is fetched like the others, and gives the names of a page.
  assert.deepEqual(projectOf(source), { name: 'engine', root, repository: source.repository, tag: 'v1.2.3', version: '1.2.3',
    commit: released, pinned: released, files: new Set(['.gitignore', 'text.md']) });
  assert.throws(() => projectOf({ ...source, root: join(scratch, 'sources/none') }), /No sources of engine\. Run: npm run sources/);
  assert.throws(() => projectOf({ ...source, root: scratch, local: scratch }), /No sources of engine\. Check DOCS_SOURCE_ENGINE/);
  console.log('Pins: fetched one commit; refused another commit, an unknown commit, an unknown tag and a local checkout');

  // The rest needs no network: move the project out of the way.
  renameSync(upstream, `${upstream}-away`);
  fetchSource(source);
  const check = () => fetchSource(source);
  writeFileSync(text, 'edited');
  assert.throws(check, /has changes:\n M text\.md/);
  git(root, 'add', 'text.md');
  assert.throws(check, /has changes:\nM {2}text\.md/);
  git(root, 'restore', '--source=HEAD', '--staged', '--worktree', 'text.md');
  check();
  writeFileSync(join(root, 'new.md'), 'untracked');
  assert.throws(check, /has changes:\n\?\? new\.md/);
  rmSync(join(root, 'new.md'));
  assert.throws(() => requireCleanCheckout(root, later), /is at .* not at/);
  git(root, 'update-ref', '-d', 'refs/tags/v1.2.3');
  assert.throws(() => requirePinned(source), /for the tag v1\.2\.3 of engine, but the tag is missing/);
  assert.throws(check, /did not give the tag v1\.2\.3/);
  renameSync(`${upstream}-away`, upstream);
  check();
  console.log('Checkout: clean accepted, a missing tag fetched; an edited, a staged and an untracked file and another commit refused');

  // A new pin moves the checkout, but never over someone's edit.
  const next = { ...source, tag: 'v1.2.4', ...at(later) };
  writeFileSync(text, 'edited');
  assert.throws(() => fetchSource(next), /text\.md/);
  git(root, 'restore', 'text.md');
  fetchSource(next);
  assert.equal(head(), later);
  console.log('A new pin moves a clean checkout and leaves an edited one alone');

  // Git can show one commit in place of another. A build has to see through that.
  git(root, 'replace', later, released);
  git(root, 'read-tree', '-u', '--reset', released);
  assert.throws(() => requirePinned(next), /has changes:\nM {2}text\.md/);
  git(root, 'read-tree', '-u', '--reset', later);
  git(root, 'replace', '--delete', later);

  const moved = commit(upstream, 'moved');
  identified(upstream, 'tag', '--force', '--annotate', 'v1.2.4', '--message', 'moved');
  assert.throws(() => fetchSource({ ...next, ...at(moved) }), /The tag v1\.2\.4 was moved: it is [0-9a-f]{40} in .* and [0-9a-f]{40} in file:/);
  assert.equal(head(), later);
  console.log('A replaced commit and a tag that was moved are refused');

  checkLaterTexts();

  // The checkout stands inside another repository, and Git would go up to that one, or through a link.
  const outer = repository('outer');
  const clone = repository('clone');
  const inner = { ...source, root: join(outer, 'sources/engine') };
  const attempt = () => fetchSource(inner);
  /** @type {[string, () => void, RegExp][]} */
  const states = [
    ['an empty .git', () => mkdirSync(join(inner.root, '.git'), { recursive: true }), /\.git is damaged/],
    ['a .git without HEAD', () => { attempt(); rmSync(join(inner.root, '.git/HEAD')); }, /\.git is damaged/],
    ['a .git file that names a clone', () => write(join(inner.root, '.git'), `gitdir: ${join(clone, '.git')}\n`), /folder of its own/],
    ['a link from .git to a clone', () => { mkdirSync(inner.root, { recursive: true }); symlinkSync(join(clone, '.git'), join(inner.root, '.git')); }, /folder of its own/],
    ['a link from the checkout to a clone', () => { mkdirSync(join(outer, 'sources')); symlinkSync(clone, inner.root); }, /folder of its own/],
    ['a link from the folder above to other clones', () => { mkdirSync(join(scratch, 'clones')); renameSync(clone, join(scratch, 'clones/engine')); symlinkSync(join(scratch, 'clones'), join(outer, 'sources')); }, /folder of its own/],
  ];
  for (const [name, prepare, expected] of states) {
    prepare();
    const before = [snapshot(outer), snapshot(scratch).filter(entry => entry.startsWith(join(scratch, 'clone')))];
    assert(before[1].length > 5, name);
    assert.throws(attempt, expected, name);
    assert.throws(() => requirePinned(inner), /not a git repository|folder of its own/, name);
    assert.deepEqual([snapshot(outer), snapshot(scratch).filter(entry => entry.startsWith(join(scratch, 'clone')))], before, `Written with ${name}`);
    rmSync(join(outer, 'sources'), { recursive: true });
  }
  attempt();
  requireCleanCheckout(outer, git(outer, 'rev-parse', 'HEAD'));
  assert.deepEqual(snapshot(bystander), untouched, 'The variables of Git led to another repository');
  console.log(`Other repositories untouched, with Git's variables set and with ${states.map(([name]) => name).join(', ')}`);

  // A page that is built here has to be one that everyone else gets, whatever ignores it.
  const pages = repository('pages');
  const accepted = git(pages, 'rev-parse', 'HEAD');
  for (const file of ['dist/index.html', 'sources/engine/text.md', '.astro/types.d.ts', 'node_modules/a/index.js',
    'domutils-compat/node_modules/a/index.js']) write(join(pages, file), '');
  requireCleanCheckout(pages, accepted);
  const page = 'src/content/docs/engine';
  process.env.XDG_CONFIG_HOME = join(scratch, 'settings');
  write(join(scratch, 'settings/git/ignore'), 'everywhere.md\n');
  write(join(pages, '.git/info/exclude'), 'here.md\n');
  for (const file of [`${page}/sources/page.md`, `${page}/dist/page.md`, `${page}/node_modules/page.md`, 'tests/node_modules/a.mjs', `${page}/everywhere.md`, `${page}/here.md`]) {
    write(join(pages, file), 'planted');
    assert.throws(() => requireCleanCheckout(pages, accepted), { message: new RegExp(`has changes:\n\\?\\? ${file}$`) });
    rmSync(join(pages, file));
  }
  write(join(pages, page, 'own/.gitignore'), '*\n');
  write(join(pages, page, 'own/page.md'), 'planted');
  assert.throws(() => requireCleanCheckout(pages, accepted), /own\/\.gitignore\n\?\? .*own\/page\.md/);
  console.log('A page in a folder "sources", "dist" or "node_modules", or one that a list outside the repository ignores, stops the build');

  // The list of a project's files can be long. What is too long is refused with the command, not with ENOBUFS.
  const large = repository('large');
  const blob = git(large, 'hash-object', '-w', 'text.md');
  /** Plant files in the index. @param {number} count */
  const plant = count => execFileSync('git', ['update-index', '--index-info'],
    { cwd: large, env: toolEnvironment(), input: Array.from({ length: count }, (_, i) => `100644 ${blob}\tdocs/${'long-name-'.repeat(20)}${i}.md\n`).join('') });
  plant(10_000);
  assert(git(large, 'ls-files').length > 2_000_000, 'More than Node takes by itself');
  plant(Math.ceil(mostOutput / 200));
  assert.throws(() => git(large, 'ls-files', '--cached'), { message: new RegExp(`^git ls-files --cached: the answer has more than ${mostOutput} bytes, in \\S+large$`) });
  console.log('A list of files over 2 MB is read, and one over the limit is refused with the command and the limit');

  const tools = { PATH: '/bin', HOME: '/home', CARGO_BUILD_JOBS: '4' };
  assert.deepEqual(toolEnvironment({ ...tools, GITHUB_TOKEN: 'x', CARGO_REGISTRY_TOKEN: 'x', PYTHONPATH: 'x', RUSTFLAGS: 'x',
    RUSTDOCFLAGS: 'x', RUSTUP_TOOLCHAIN: 'x', RUSTC_WRAPPER: 'x', CARGO_TARGET_DIR: 'x', GIT_DIR: 'x' }),
  { ...tools, GIT_NO_REPLACE_OBJECTS: '1', PYTHONDONTWRITEBYTECODE: '1' });
  console.log('The tools of a project get no token and no flag of the caller');

  const pin = { repository: 'https://github.com/owner/project', tag: 'v1.2.3', commit: released };
  assert.deepEqual(checkPin('engine', pin), pin);
  assert.deepEqual(checkPin('engine', { ...pin, texts: later }), { ...pin, texts: later });
  assert.throws(() => checkPin('engine', undefined), /engine needs the address/);
  for (const name of ['Engine', 'an-engine', '../engine', '', '1engine']) assert.throws(() => checkPin(name, pin), /only small letters and digits/);
  for (const patch of [{ repository: upstream }, { repository: 'https://example.org/owner/project' }, { tag: 'main' },
    { tag: '--upload-pack=x' }, { tag: '1.2.3' }, { commit: released.slice(0, 8) }, { commit: 'main' }, { commit: '' }, { texts: 'site/v1.2.3' }, { texts: '' }]) {
    assert.throws(() => checkPin('engine', { ...pin, ...patch }), /pins\.json: engine needs/);
  }
  assert.throws(() => checkPin('other', { ...pin, texts: later }), /pins\.json: the texts of other cannot be corrected without a new release$/);
  assert.throws(() => checkPin('engine', { ...pin, ...{ trial: later } }), /engine has an unknown field trial$/);

  const pinFile = join(scratch, 'pins.json');
  for (const [text, message] of /** @type {[string, RegExp][]} */ ([
    ['{ "engine": ', /JSON/], ['', /JSON/], ['{ x\n::error::y', /^\S+pins\.json: [^\n]*JSON/],
    ['[]', /has to be an object with an entry for each project$/], ['null', /has to be an object/], ['"engine"', /has to be an object/],
    [JSON.stringify({ engine: 'x'.repeat(10_000) }), /has 10013 bytes\. At most 10000 are possible$/],
  ])) {
    writeFileSync(pinFile, text);
    assert.throws(() => readPins(pinFile), error => error instanceof Error && error.message.startsWith(pinFile) && message.test(error.message) && !error.message.includes('\n'), text.slice(0, 40));
  }
  writeFileSync(pinFile, JSON.stringify({ engine: pin }));
  assert.deepEqual(readPins(pinFile), { engine: pin });
  console.log('A damaged or oversized pins.json refused, with its name');

  /** What the build takes, with these variables. @param {Record<string, string>} variables */
  const taken = variables => execFileSync(process.execPath, ['--input-type=module', '--eval', "const { engine } = await import('./src/sources.mjs'); console.log(engine.checkout, engine.trial)"],
    { env: { ...toolEnvironment(), CI: '', ...variables }, encoding: 'utf8', stdio: 'pipe' }).trim();
  assert.equal(taken({ DOCS_TRIAL_ENGINE: later }), `${later} true`);
  assert.match(taken({ CI: 'true' }), /^[0-9a-f]{40} false$/);
  for (const variables of /** @type {Record<string, string>[]} */ ([{ DOCS_TRIAL_ENGINE: later, CI: 'true' }, { DOCS_TRIAL_ENGINE: 'main' }])) {
    assert.throws(() => taken(variables), /DOCS_TRIAL_ENGINE takes a full commit, for a trial on one's own machine and never in CI/);
  }
  console.log('A trial takes a full commit, and none in CI');
  // The commit of a pull request is built in CI too, and it is no trial.
  for (const CI of ['', 'true']) assert.equal(taken({ DOCS_SECTION_ENGINE: later, CI }), `${later} false`);
  for (const variables of /** @type {Record<string, string>[]} */ ([{ DOCS_SECTION_ENGINE: 'main' }, { DOCS_SECTION_ENGINE: later.slice(1) }, { DOCS_SECTION_ENGINE: `${later}/..` },
    { DOCS_SECTION_ENGINE: later, DOCS_TRIAL_ENGINE: later }, { DOCS_SECTION_ENGINE: later, DOCS_SOURCE_ENGINE: 'sources/engine' }])) {
    assert.throws(() => taken(variables), /DOCS_SECTION_ENGINE takes a full commit, without a trial or a local checkout/);
  }
  console.log('The commit of a pull request is a full one, without a trial or a local checkout beside it');
  /** What a page says of its version, with these variables. @param {Record<string, string>} [variables] @param {string} [change] */
  const said = (variables, change = 'edition') => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '--eval',
    `const { documented, edition, statements } = await import('./src/identity.mjs');
    const say = (of, editing) => [...statements(of, editing), documented(editing)]; console.log(JSON.stringify(say(${change})))`],
  { env: { ...toolEnvironment(), CI: '', ...variables }, encoding: 'utf8', stdio: 'pipe' }));
  const own = git('.', 'rev-parse', 'HEAD').slice(0, 8);
  assert.equal(said().at(-1), `Documentation: not released · ${own}`);
  assert.equal(said({ DOCS_RELEASE: 'v12' }).at(-1), 'Documentation: v12');
  for (const DOCS_RELEASE of ['', 'v0', 'v01', '1', 'v1.0', 'V1', 'v1 ', 'not released']) {
    assert.throws(() => said({ DOCS_RELEASE }), /DOCS_RELEASE has to be the number of a documentation release, such as v1/, DOCS_RELEASE);
  }
  // A trial can be of a later commit, and of the release's own.
  for (const DOCS_TRIAL_ENGINE of [later, pins.engine.commit]) {
    assert.throws(() => said({ DOCS_RELEASE: 'v1', DOCS_TRIAL_ENGINE }), /A documentation release cannot be built from a trial/);
  }
  // With whatever texts, the version is the release's. A trial shows that with any pins.
  const engineRelease = `Engine ${pins.engine.tag.slice(1)} · ${pins.engine.commit}`;
  assert.equal(said()[0], engineRelease);
  assert.deepEqual(said({ DOCS_TRIAL_ENGINE: later }).slice(0, 2), [engineRelease, `Text from commit ${later.slice(0, 8)}, later than the release`]);
  assert.deepEqual(said({ DOCS_TRIAL_ENGINE: pins.engine.commit }), [engineRelease, `Documentation: not released · ${own}`]);
  assert.deepEqual(said({}, `{ release: 'Engine 1.2.3', revision: '${released}', texts: '${later}' }`).slice(0, 2),
    [`Engine 1.2.3 · ${released}`, `Text from commit ${later.slice(0, 8)}, later than the release`]);
  assert.deepEqual(said({}, `{ release: 'Engine 1.2.3', revision: '${released}' }, true`),
    [`Local edits based on ${released}`, `Documentation: local edits based on ${own}`]);
  console.log('A page names the commit of the release, that of later texts, and the documentation release, if there is one');
  console.log('Pin syntax: another host, a branch, a short commit, missing values and names that are no folder refused');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
