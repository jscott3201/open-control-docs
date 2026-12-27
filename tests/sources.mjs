// What the build takes from a project is the pinned commit, or nothing, and Git writes nowhere but
// in the checkout. Small repositories in a temporary folder stand in for all the others.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchSource } from '../fetch-sources.mjs';
import { git, gitOutside, toolEnvironment } from '../src/processes.mjs';
import { checkPin, projectOf, requireCleanCheckout, requirePinned } from '../src/sources.mjs';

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

// A pin can be a later commit than the release, if that changes only texts. Each commit here has the
// files of its first parent with a few changes, and goes through the same steps as in a build.
function checkLaterTexts() {
  const root = repository('texts');
  git(root, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  /** @typedef {Record<string, [mode: string, content: string]|undefined>} Change */
  /** @param {string[]} parents @param {Change} change */
  const after = (parents, change) => {
    git(root, 'read-tree', parents[0]);
    for (const [path, entry] of Object.entries(change)) {
      const content = join(scratch, 'content');
      writeFileSync(content, entry?.[1] ?? '');
      if (entry) git(root, 'update-index', '--add', '--cacheinfo', `${entry[0]},${entry[0] === '160000' ? parents[0] : git(root, 'hash-object', '-w', content)},${path}`);
      else git(root, 'update-index', '--force-remove', path);
    }
    return identified(root, 'commit-tree', git(root, 'write-tree'), ...parents.flatMap(parent => ['-p', parent]), '-m', 'x');
  };
  /** @param {string} content @returns {[string, string]} */
  const plain = content => ['100644', content];
  const older = after([git(root, 'rev-parse', 'HEAD')], {
    'docs/page.md': plain('page'), 'docs/run.sh': ['100755', 'run'], 'docs/link.md': ['120000', 'page.md'], 'src/lib.rs': plain('lib'),
  });
  const released = after([older], { 'src/lib.rs': plain('released') });
  identified(root, 'tag', '--annotate', 'v1.2.3', '--message', 'release', released);
  const corrected = after([released], { 'docs/page.md': plain('corrected') });
  const developed = after([released], { 'docs/page.md': plain('new'), 'src/lib.rs': plain('new') });
  const undone = after([after([released], { 'src/lib.rs': plain('x') })], { 'src/lib.rs': plain('released'), 'docs/new.md': plain('new') });

  let checkouts = 0;
  /** @param {string} commit */
  const fetched = commit => {
    const source = { name: 'engine', repository: pathToFileURL(root).href, tag: 'v1.2.3', commit, root: join(scratch, `texts-${++checkouts}/engine`), local: undefined };
    fetchSource(source);
    assert.equal(git(source.root, 'rev-parse', 'HEAD'), commit);
    // A second run needs no fetch, and a reader still checks out the release.
    fetchSource({ ...source, repository: 'https://name.invalid' });
    assert.deepEqual([projectOf(source).commit, projectOf(source).pinned], [released, commit]);
  };
  const accepted = {
    'the release itself': released,
    'a corrected text': corrected,
    'a second correction': after([corrected], { 'docs/page.md': plain('again') }),
    'a new, a renamed and a deleted text': after([released], { 'docs/new.md': plain('new'), 'docs/guide/page.md': plain('page'), 'docs/page.md': undefined, 'docs/run.sh': undefined, 'docs/link.md': undefined }),
    'a merge of two corrections': after([corrected, after([released], { 'docs/new.md': plain('new') })], { 'docs/new.md': plain('new') }),
    'a change of code that was taken back': undone,
  };
  for (const [name, commit] of Object.entries(accepted)) assert.doesNotThrow(() => fetched(commit), name);

  /** @type {[string, string, RegExp][]} */
  const refused = [
    ['an older commit', older, /gave no history from the tag v1\.2\.3 to the commit [0-9a-f]{40} .* later commit\?$/],
    ['a commit beside the release, with its files', after([older], { 'src/lib.rs': plain('released') }), /is no later commit of the tag v1\.2\.3$/],
    ['a correction that starts before the release', after([older], { 'src/lib.rs': plain('released'), 'docs/page.md': plain('x') }), /is no later commit of the tag v1\.2\.3$/],
    ['a changed file outside the folder', after([corrected], { 'src/lib.rs': plain('x') }), /\nsrc\/lib\.rs is not in docs\/$/],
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
    ['another repository in place of the folder', after([released], { 'docs/page.md': undefined, 'docs/run.sh': undefined, 'docs/link.md': undefined, docs: ['160000', ''] }), /\ndocs is not in docs\/$/],
    ['a name that a log would read', after([released], { '::error::x\n##[error]y': plain('x') }), /:\n::error::x\\u\{a\}#\\u\{23\}\[error\]y is not in docs\/$/],
    ['many files', after([released], Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`x${i}`, plain('x')]))), /(?:\nx\d+ is not in docs\/){20}\nand 10 more$/],
  ];
  for (const [name, commit, message] of refused) assert.throws(() => fetched(commit), message, name);
  // The merge above is refused for its files alone. With those of the corrections, it is accepted.
  assert.doesNotThrow(() => fetched(after([corrected, developed], {})));
  console.log(`A later commit, accepted: ${Object.keys(accepted).join('; ')}\nA later commit, refused: ${refused.map(([name]) => name).join('; ')}`);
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

  const source = { name: 'engine', repository: pathToFileURL(upstream).href, tag: 'v1.2.3', commit: released,
    root: join(scratch, 'sources/engine'), local: undefined };
  const { root } = source;
  const text = join(root, 'text.md');
  const head = () => git(root, 'rev-parse', 'HEAD');
  fetchSource(source);
  assert.equal(head(), released);
  assert.equal(git(root, 'rev-list', '--count', '--all'), '1', 'Only the pinned commit is fetched');

  assert.throws(() => fetchSource({ ...source, commit: later }), /\ntext\.md is not in docs\/$/);
  assert.throws(() => fetchSource({ ...source, name: 'other', commit: later }), /of other, but the tag v1\.2\.3 is [0-9a-f]{40}$/);
  assert.throws(() => fetchSource({ ...source, commit: '0'.repeat(40) }), /did not give the tag v1\.2\.3 and the commit 0{40}/);
  assert.throws(() => fetchSource({ ...source, tag: 'v9.9.9' }), /did not give the tag v9\.9\.9/);
  assert.throws(() => requirePinned({ ...source, tag: 'v9.9.9' }), /tag v9\.9\.9 is missing/);
  assert.equal(head(), released, 'A refused pin leaves the checkout alone');
  assert.throws(() => requirePinned({ ...source, commit: later }), /is at .* not at/);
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
  assert.throws(() => requirePinned(source), /tag v1\.2\.3 is missing/);
  assert.throws(check, /did not give the tag v1\.2\.3/);
  renameSync(`${upstream}-away`, upstream);
  check();
  console.log('Checkout: clean accepted, a missing tag fetched; an edited, a staged and an untracked file and another commit refused');

  // A new pin moves the checkout, but never over someone's edit.
  const next = { ...source, tag: 'v1.2.4', commit: later };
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
  assert.throws(() => fetchSource({ ...next, commit: moved }), /The tag v1\.2\.4 was moved: it is [0-9a-f]{40} in .* and [0-9a-f]{40} in file:/);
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

  const tools = { PATH: '/bin', HOME: '/home', CARGO_BUILD_JOBS: '4' };
  assert.deepEqual(toolEnvironment({ ...tools, GITHUB_TOKEN: 'x', CARGO_REGISTRY_TOKEN: 'x', PYTHONPATH: 'x', RUSTFLAGS: 'x',
    RUSTDOCFLAGS: 'x', RUSTUP_TOOLCHAIN: 'x', RUSTC_WRAPPER: 'x', CARGO_TARGET_DIR: 'x', GIT_DIR: 'x' }),
  { ...tools, GIT_NO_REPLACE_OBJECTS: '1', PYTHONDONTWRITEBYTECODE: '1' });
  console.log('The tools of a project get no token and no flag of the caller');

  const pin = { repository: 'https://github.com/owner/project', tag: 'v1.2.3', commit: released };
  assert.deepEqual(checkPin('engine', pin), pin);
  assert.throws(() => checkPin('engine', undefined), /engine needs the address/);
  for (const name of ['Engine', 'an-engine', '../engine', '', '1engine']) assert.throws(() => checkPin(name, pin), /only small letters and digits/);
  for (const patch of [{ repository: upstream }, { repository: 'https://example.org/owner/project' }, { tag: 'main' },
    { tag: '--upload-pack=x' }, { tag: '1.2.3' }, { commit: released.slice(0, 8) }, { commit: 'main' }, { commit: '' }]) {
    assert.throws(() => checkPin('engine', { ...pin, ...patch }), /pins\.json: engine needs/);
  }
  console.log('Pin syntax: another host, a branch, a short commit, missing values and names that are no folder refused');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
