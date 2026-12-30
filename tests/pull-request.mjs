// A pull request in a project, up to the message that its author reads. First what section.mjs takes from a
// checkout, and what it refuses of it. Then the engine's section, built from commits that each have one mistake
// more than the pinned texts, and once from one without a mistake.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { load } from 'cheerio';
import { calledCommit, checkout, fetchSite, plainEnvironment, requireCheckout } from '../section.mjs';
import { git, gitOutside } from '../src/processes.mjs';
import { rootAlone } from '../src/sources.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'site-pull-request-'));
// Astro moves what it built into its place, which has to be on the same disk as the site.
mkdirSync('sources', { recursive: true });
const built = mkdtempSync(join('sources', 'test-pull-request-'));
process.once('exit', () => {
  for (const folder of [scratch, built]) rmSync(folder, { recursive: true, force: true });
});

/** @param {string} path @param {string} content */
function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** Commit everything that is in a folder. @param {string} root @param {string} message */
function commit(root, message) {
  git(root, 'add', '--all');
  git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--allow-empty', '--message', message);
  return git(root, 'rev-parse', 'HEAD');
}

/** A new repository. @param {string} name */
function repository(name) {
  const root = join(scratch, name);
  gitOutside(scratch, 'init', '--quiet', '--template=', '--initial-branch=main', root);
  return root;
}

const [a, b] = ['a', 'b'].map(digit => digit.repeat(40));
const called = 'jscott3201/open-control-docs/.github/workflows/section.yml';

function checkCalledCommit() {
  const root = repository('workflows');
  let count = 0;
  /** The commit that a project with these workflows calls. @param {Record<string, string>} files */
  const read = files => {
    rmSync(join(root, '.github'), { recursive: true, force: true });
    for (const [name, content] of Object.entries(files)) write(join(root, '.github/workflows', name), content);
    commit(root, `workflows ${++count}`);
    return calledCommit(root);
  };
  /** A workflow whose job has these lines. @param {...string} lines */
  const job = (...lines) => `on: pull_request\njobs:\n  first:\n    runs-on: ubuntu-24.04\n    steps: [{ run: 'true' }]\n  docs:\n${lines.map(line => `    ${line}\n`).join('')}`;
  const call = `uses: ${called}@${a}`;
  const good = job(call, 'with: { section: engine }');
  const escaped = called.replace('section', '\\x73ection');
  /** A workflow of this size with as many keys as fit. @param {number} size */
  const many = size => {
    const keys = ['on: push\nenv:\n'];
    for (let length = keys[0].length, i = 0; length + 10 <= size; i++, length += 10) keys.push(` k${String(i).padStart(5, '0')}: \n`);
    return keys.join('').padEnd(size, '\n');
  };
  // A comment that ends, for GitHub, at a character that is no end of a line here.
  const hidden = ['\r', '\u0085', '\u2028', '\u2029'];
  /** @type {Record<string, string>[]} */
  const accepted = [
    { 'gate.yml': good }, { 'gate.yaml': good }, { 'gate.yml': good.replaceAll('\n', '\r\n') },
    { 'gate.yml': job(`${call} # v1`) }, { 'gate.yml': job(`uses: "${called}@${a}"`) }, { 'gate.yml': job('uses: >-', `  ${called}@${a}`) },
    { 'gate.yml': good, 'other.yml': good, 'none.yml': 'on: push\n', 'empty.yml': '', 'notes.md': `uses: ${called}@${b}\n` },
    // Only a job calls a workflow. These are a comment, the text of a command, and a name.
    { 'gate.yml': `# uses: ${called}@main\n${good}` },
    { 'gate.yml': good, 'other.yml': job('runs-on: ubuntu-24.04', 'steps:', '  - run: |', `      uses: ${called}@${b}`) },
    { 'gate.yml': good, 'other.yml': job('runs-on: ubuntu-24.04', `name: ${called}@main`) },
    ...["if: needs.first.result == 'success'", 'if: true', 'if: ${{ !cancelled() }}', "if: ${{ github.event_name != 'push' }}", 'needs: first', 'needs: [first]']
      .map(line => ({ 'gate.yml': job(line, call) })),
    { 'gate.yml': `${job('needs: first', 'if: always()', call)}`.replace('  first:\n', '  first:\n    if: false\n') },
    { 'gate.yml': job(call, 'with: { section: engine, pinned: false }') }, { 'gate.yml': job(call, 'with: { SECTION: engine, Pinned: false }') },
    { 'gate.yml': job('name: "the \\"docs\\""', call) }, { 'gate.yml': job("name: 'the ''docs'''", call) },
    // As large as one file and all together can be. With many keys, a comparison of each with every other one would
    // take many times as long as the rest of this test, so nobody would miss it. No time is measured here.
    { 'gate.yml': good, 'keys.yml': many(200_000), 'more.yml': many(200_000), 'rest.yml': many(500_000 - 400_000 - good.length) },
  ];
  for (const files of accepted) assert.equal(read(files), a, JSON.stringify(files));

  const notOne = /^\.github\/workflows\/gate\.yml: the job docs has to call \S+@ with a full commit of 40 characters, not "[^\p{Control}]*"$/u;
  const fixed = /^\.github\/workflows\/gate\.yml: the job docs has a condition that is the same for every run/;
  const twice = new RegExp(`at more than one commit: ${a} \\(\\S+gate\\.yml: the job docs\\), ${b} \\(\\S+other\\.yml: the job docs\\)$`);
  /** @type {[Record<string, string>, RegExp][]} */
  const refused = [
    [{}, /^No job of a workflow in \.github\/workflows\/ calls jscott3201\/open-control-docs/],
    [{ 'notes.md': good }, /^No job/],
    [{ 'gate.yml': job('runs-on: ubuntu-24.04', 'steps:', '  - run: |', `      ${call}`) }, /^No job/],
    [{ 'gate.yml': job('runs-on: ubuntu-24.04', 'steps:', `  - ${call}`) }, /^No job/],
    [{ 'gate.yml': `on: pull_request\n# ${call}\n` }, /^No job/],
    [{ 'gate.yml': good, 'other.yml': job(`uses: ${called}@${b}`) }, twice],
    [{ 'gate.yml': good, 'other.yml': job(`uses: "${escaped}@${b}"`) }, twice],
    [{ 'gate.yml': good, 'other.yml': job(`"\\x75ses": ${called}@${b}`) }, twice],
    [{ 'gate.yml': `${good}  again:\n    uses: ${called}@${b}\n` }, /at more than one commit: .*the job docs\), .*the job again\)$/],
    [{ 'big.yml': many(200_001) }, /^\.github\/workflows\/big\.yml has 200001 bytes\. At most 200000 are possible$/],
    [{ 'a.yml': many(200_000), 'b.yml': many(200_000), 'c.yml': many(100_000), 'd.yml': 'on: push\n' }, /^\.github\/workflows\/d\.yml: with this file, the workflows have 500009 bytes together\. At most 500000 are possible$/],
    [Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`w${i}.yml`, 'on: push\n'])), /has 101 workflow files\. At most 100/],
    [{ 'gate.yml': good, 'other.yml': 'jobs: [' }, /^\.github\/workflows\/other\.yml: it is no plain YAML: /],
    [{ 'gate.yml': good.replace('on:', 'jobs: {}\non:') }, /^\.github\/workflows\/gate\.yml: it is no plain YAML: /],
    [{ 'gate.yml': `${good}a: &a [x, x, x, x, x, x, x, x, x, x]\n${['b', 'c', 'd', 'e'].map((name, i) => `${name}: &${name} [${Array(10).fill(`*${'abcd'[i]}`).join(', ')}]\n`).join('')}` }, /^\.github\/workflows\/gate\.yml: .*alias/],
    [{ 'gate.yml': '['.repeat(200_000) }, /^\.github\/workflows\/gate\.yml: /],
    ...[
      `${called}@main`, `${called}@v1`, called, `${called}@${a.slice(1)}`, `${called}@${a}a`, `${called}@${a.toUpperCase()}`, `${called}@${a}/../x`,
      `${called}@--upload-pack=x`, `${called}@$(touch x)`, `${called}@\${{ inputs.commit }}`, `${called}@${a}#x`, `${called}@${a} x`, `${called}@${a}@${b}`,
      `other/${called}@${a}`, `./${called}@${a}`, `${called.toUpperCase()}@${a}`, `${called}@\u009b2J::error::x`, `${called}@${a}\n`,
    ].map(uses => /** @type {[Record<string, string>, RegExp]} */ ([{ 'gate.yml': job(`uses: ${JSON.stringify(uses).replace('\u009b', '\\u009b')}`) }, notOne])),
    ...['if: false', 'if: ${{ false }}', "if: 'false'", 'if:', "if: ''", 'if: 0', 'if: ${{ !true }}', "if: ${{ 'a' == 'b' }}", 'if: ${{ false && true }}', 'if: ${{ null }}']
      .map(line => /** @type {[Record<string, string>, RegExp]} */ ([{ 'gate.yml': job(line, call) }, fixed])),
    ...['needs: first', 'needs: [first]', "needs: first\n    if: github.event_name == 'pull_request'"]
      .map(line => /** @type {[Record<string, string>, RegExp]} */ ([{ 'gate.yml': job(line, call).replace('  first:\n', '  first:\n    if: false\n') }, fixed])),
    ...['true', "'true'", "'false'", "'${{ true }}'", 'null']
      .map(value => /** @type {[Record<string, string>, RegExp]} */ ([{ 'gate.yml': job(call, `with: { section: engine, pinned: ${value} }`) }, /the job docs sets the input pinned/])),
    ...['PINNED', 'Pinned', '"pinne\\x44"']
      .map(name => /** @type {[Record<string, string>, RegExp]} */ ([{ 'gate.yml': job(call, `with: { section: engine, ${name}: true }`) }, /the job docs sets the input pinned/])),
    [{ 'gate.yml': job(call, 'with:', "  ${{ 'pinned' }}: true") }, /the job docs has an input whose name is no plain word/],
    [{ 'gate.yml': job(call, 'with: { section: engine, pinned: false, PINNED: true }') }, /gate\.yml: it is no plain YAML: the key "PINNED" is there twice$/],
    // The call is left out with the first job, also if one between them runs. GitHub reads `needs` in any case.
    ...['needs: FIRST', 'needs: [between]', "needs: between\n    if: needs.between.result == 'always()'"]
      .map(line => /** @type {[Record<string, string>, RegExp]} */ ([{
        'gate.yml': `${job(line, call).replace('  first:\n', '  first:\n    if: false\n')}  between:\n    needs: first\n    if: always()\n    runs-on: ubuntu-24.04\n    steps: [{ run: 'true' }]\n`,
      }, fixed])),
    // What GitHub's parser would read in another way than the one here.
    ...hidden.map(character => /** @type {[Record<string, string>, RegExp]} */ ([{ 'gate.yml': job(`${call} # v1${character}    if: false`) },
      new RegExp(`^\\.github/workflows/gate\\.yml:7: the character U\\+${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')} (?:without a line feed behind it )?cannot stand in a workflow`)])),
    [{ 'gate.yml': `\ufeff${good}` }, /gate\.yml:1: the character U\+FEFF cannot/],
    [{ 'gate.yml': job(call, 'with: { section: engine, ?pinned: true }') }, /"\?pinned" cannot start with \?/],
    [{ 'gate.yml': job(call, 'with: { section: engine, ? :pinned }') }, /":pinned" cannot start with \?/],
    [{ 'gate.yml': job(`name: &a:1 docs`, call) }, /the name of an anchor has only letters/],
    [{ 'gate.yml': `%YAML 1.1\n---\n${good}` }, /a line cannot start with %/],
    [{ 'gate.yml': `${good}  last:\n    name: |\n      x` }, /needs a line feed at its end/],
    [{ 'gate.yml': job(call, 'name: "x\\', '', '  y"') }, /a line in quotation marks cannot end with/],
    [{ 'gate.yml': `- ${call}\n` }, /a workflow is a map/],
    // For GitHub, the text goes on to the mark in the comment, and the call is part of it.
    ...[['"the gate\\"', '"'], ["'the gate''", "'"]].map(([name, end]) => /** @type {[Record<string, string>, RegExp]} */ ([
      { 'gate.yml': good.replace('  docs:\n', `    name: ${name}\n  docs:\n`) + `  # ${end}\n` }, /gate\.yml: it is no plain YAML: the text .* has no closing quotation mark/])),
  ];
  for (const [files, message] of refused) assert.throws(() => read(files), { message }, JSON.stringify(files).slice(0, 300));
  // A link in place of a workflow is not followed.
  rmSync(join(root, '.github'), { recursive: true, force: true });
  write(join(root, 'gate.yml'), good);
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  symlinkSync('../../gate.yml', join(root, '.github/workflows/gate.yml'));
  commit(root, 'link');
  assert.throws(() => calledCommit(root), /has to be a file, not a link/);
  console.log(`Read the called commit, and refused ${refused.length + 1} workflow folders that name none or not one`);
}

function checkFolder() {
  const root = repository('project');
  write(join(root, 'docs/page.md'), 'page');
  write(join(root, '.gitignore'), '/target/\n');
  commit(root, 'page');
  requireCheckout(root);
  write(join(root, 'target/x'), 'ignored');
  requireCheckout(root);
  assert.throws(() => requireCheckout(join(root, 'docs')), /docs is not the root of a Git checkout$/);
  assert.throws(() => requireCheckout(join(scratch, 'absent')), /absent is not the root/);
  write(join(root, 'docs/new.md'), 'new');
  assert.throws(() => requireCheckout(root), /Commit these changes first:\n\?\? docs\/new\.md$/);
  for (let i = 0; i < 25; i++) write(join(root, `docs/new${i}.md`), 'new');
  assert.throws(() => requireCheckout(root), /\nand 6 more$/);
  commit(root, 'new');
  write(join(root, 'docs/page.md'), 'edited');
  assert.throws(() => requireCheckout(root), / M docs\/page\.md$/);

  // The command itself, whose arguments an older or a newer version of it writes.
  /** @param {string[]} args */
  const run = (...args) => spawnSync(process.execPath, [resolve('section.mjs'), ...args], { cwd: scratch, encoding: 'utf8' });
  /** @type {[string[], RegExp][]} */
  const cases = [
    [[], /Usage:/], [['engine'], /Usage:/], [['engine', root, '--there'], /Usage:/], [['engine', root, '--here', 'x'], /Usage:/],
    [['library', root], /The site has no section "library"\. It has: engine/], [['../engine', root], /no section "\.\.\/engine"/],
    [['\u001b[2Jx', root], /no section "\\u\{1b\}\[2Jx"/], [['__proto__', root], /no section "__proto__"/],
    [['engine', 'absent'], /absent is not the root of a Git checkout/], [['engine', 'project'], / M docs\/page\.md/], [['engine', root, '--here'], / M docs\/page\.md/],
  ];
  for (const [args, message] of cases) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 1, args.join(' '));
    assert.equal(stdout, '');
    assert.match(stderr, message);
    assert(!stderr.includes('    at '), 'The message is shown without a stack');
  }
  assert.deepEqual(plainEnvironment({ PATH: '/bin', DOCS_TRIAL_ENGINE: a, DOCS_RELEASE: 'v1', CHECK_EXTERNAL: '1', CI: 'true' }), { PATH: '/bin', CI: 'true' });
  console.log(`Refused uncommitted files, and ${cases.length} wrong calls of section.mjs`);
}

// GitHub gives a commit of a fork under the name of the repository that it was forked from.
function checkSiteCommit() {
  const origin = repository('site');
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  write(join(origin, '.gitignore'), '/sources/\n');
  const first = commit(origin, 'first');
  const own = join(scratch, 'own');
  gitOutside(scratch, 'clone', '--quiet', origin, own);
  write(join(origin, 'page.md'), 'second');
  const second = commit(origin, 'second');
  git(origin, 'checkout', '--quiet', '-b', 'fork', first);
  const foreign = commit(origin, 'of a fork');
  git(own, 'checkout', '--quiet', '-b', 'feature');
  write(join(own, 'feature.md'), 'feature');
  const feature = commit(own, 'feature');
  for (const wanted of [first, second, feature, second]) {
    const root = fetchSite(wanted, origin, own);
    assert.equal(git(root, 'rev-parse', 'HEAD'), wanted);
    assert.equal(existsSync(join(root, 'feature.md')), wanted === feature);
  }
  for (const wanted of [foreign, a]) {
    assert.throws(() => fetchSite(wanted, origin, own), new RegExp(`The commit ${wanted} is not on the branch main of `));
    assert(!existsSync(join(own, 'sources/open-control-docs', wanted)));
  }
  assert.equal(git(own, 'rev-parse', 'HEAD'), feature);
  assert.equal(git(own, 'status', '--porcelain'), '');
  const edited = fetchSite(second, origin, own);
  write(join(edited, 'page.md'), 'edited');
  assert.throws(() => checkout(edited, own, feature), /page\.md/);
  console.log('Took the site at commits of main and of the own branch, and refused one that is only on a fork');
}

// The brief of a project's own check: each mistake stops the build, and the message names the file.
function checkMistakes() {
  const project = join(scratch, 'engine');
  const pinned = git('sources/engine', 'rev-parse', 'HEAD');
  checkout(project, resolve('sources/engine'), pinned);
  const list = 'docs/site.json';
  /** @param {string} file @param {(text: string) => string} change */
  const edit = (file, change) => writeFileSync(join(project, file), change(readFileSync(join(project, file), 'utf8')));
  /** @param {string} file @param {string} text */
  const append = (file, text) => edit(file, content => `${content}\n${text}\n`);
  /** @param {string} from @param {string} to */
  const entry = (from, to) => ({ kind: 'moved', from, to, reason: 'A test' });
  /** @param {...object} entries */
  const moved = (...entries) => writeFileSync(join(project, 'docs/moved.json'), JSON.stringify(entries));
  /** A section of a chapter moves to a page of the guide. */
  const leave = () => {
    edit('docs/architecture.md', text => {
      const [section] = /^## The crate map\n[^]*?(?=^## )/m.exec(text) ?? assert.fail('The chapter has no such section');
      return text.replace(section, '');
    });
    append('docs/guide/design.md', '## Crates\n\nWhere they are.');
  };
  /** Build the section from what stands in the project now. @param {string} name @param {string} out */
  const build = (name, out) => {
    const revision = commit(project, name);
    checkout(rootAlone('engine'), project, revision);
    git(project, 'checkout', '--quiet', '--detach', pinned);
    const { status, stdout, stderr } = spawnSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build', '--outDir', out], {
      env: { ...plainEnvironment(process.env), DOCS_SECTION_ENGINE: revision, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' }, encoding: 'utf8',
    });
    return { status, output: `${stdout}${stderr}` };
  };
  /** @type {[string, () => void, RegExp][]} */
  const mistakes = [
    ['a broken link in a page', () => append('docs/guide/install.md', '[x](missing.md)'), /docs\/guide\/install\.md:\d+: the link "missing\.md" leads to no file of the project/],
    ['a link to a heading that is not there', () => append('docs/guide/install.md', '[x](sequence.md#missing)'), /docs\/guide\/install\.md:\d+: .*sequence\.md#missing/],
    ['a broken link in a chapter', () => append('docs/architecture.md', '[x](missing.md)'), /docs\/architecture\.md\b.*the link "missing\.md" leads to no file of the project/],
    ['a link to no page of another section', () => append('docs/guide/install.md', '[x](https://jscott3201.github.io/open-control-docs/library/missing/)'), /docs\/guide\/install\.md:\d+: the link "\S+\/library\/missing\/" leads to/],
    ['an unknown name', () => append('docs/guide/install.md', '{{versoin}}'), /docs\/guide\/install\.md:\d+: .*versoin/],
    // The next five are what the engine tested itself, in scripts/docs/test_check_links.py.
    ['a page that is not in the list', () => write(join(project, 'docs/guide/new.md'), '# New\n'), /docs\/site\.json: .*not on the list: docs\/guide\/new\.md/],
    ['a file in the list that is not there', () => rmSync(join(project, 'docs/architecture.md')), /docs\/site\.json: .*docs\/architecture\.md is missing in the project/],
    ['a file that is twice in the list', () => edit(list, text => text.replace(/"chapters": \[/, '$& "guide/rust.md",')), /docs\/site\.json: .*"guide\/rust\.md" is listed twice/],
    ['a path of a file that is not there', () => append('docs/guide/install.md', '[x]({{file: missing.toml}})'), /docs\/guide\/install\.md:\d+: .*missing\.toml/],
    ['an included file that is not there', () => append('docs/guide/install.md', '{{include: missing.rs}}'), /docs\/guide\/install\.md:\d+: .*missing\.rs/],
    ['an entry that leads to no page', () => moved(entry('/docs/architecture.html#the-crate-map', '/docs/missing.html#the-crate-map')), /engine: docs\/moved\.json: entry 1, \/docs\/architecture\.html#the-crate-map: leads to a page that the section does not have: \/docs\/missing\.html$/],
    ['an entry that leads to no heading', () => { leave(); moved(entry('/docs/architecture.html#the-crate-map', '/explore/design/#missing')); }, /engine: docs\/moved\.json: entry 1, \/docs\/architecture\.html#the-crate-map: leads to a heading that is not there: \/explore\/design\/#missing$/],
    ['an entry for a heading that has not moved', () => moved(entry('/docs/architecture.html#the-crate-map', '/explore/design/')), /engine: docs\/moved\.json: entry 1, \/docs\/architecture\.html#the-crate-map: the page still has this name, so it needs no entry$/],
    ['an entry for a page below a file', () => moved(entry('/docs/diagrams/pipeline.svg/', '/docs/architecture.html')), /engine: docs\/moved\.json: entry 1, \/docs\/diagrams\/pipeline\.svg\/: the site has a file at \/docs\/diagrams\/pipeline\.svg$/],
    ['no list', () => rmSync(join(project, list)), /docs\/site\.json/],
  ];
  for (const [name, plant, message] of mistakes) {
    plant();
    const { status, output } = build(name, join(built, 'refused'));
    assert.notEqual(status, 0, `The section was built with ${name}`);
    const line = output.split('\n').find(text => message.test(text));
    assert(line, `${name}: no line of the output names the file:\n${output.slice(-3000)}`);
    console.log(`Refused ${name}: ${line.trim()}`);
  }
  append('docs/guide/install.md', '[x](sequence.md) {{version}} [y]({{file: Cargo.toml}})');
  write(join(project, 'docs/design/new.md'), '# New\n');
  edit(list, text => text.replace(/"unpublished": \[/, '$& "design/new.md",'));
  leave();
  // The section had one below it, and another chapter has one of that name, which has a number on the page that prints all.
  const below = 'durability-is-the-hosts';
  const entries = [entry('/docs/architecture.html#the-crate-map', '/explore/design/#crates'), entry('/print.html#the-crate-map', '/explore/design/#crates'), entry('/start/before/', '/start/install/'),
    { kind: 'gone', from: `/docs/architecture.html#${below}`, reason: 'A test' }, { ...entry(`/print.html#${below}-1`, `/print.html#${below}`), kind: 'renamed' }];
  moved(...entries);
  const out = join(built, 'accepted');
  const { status, output } = build('no mistake', out);
  assert.equal(status, 0, output.slice(-3000));
  assert(existsSync(join(out, 'build.json')));
  // What such a build says of itself: the commit, and that it is one section and no release.
  const { build: said } = JSON.parse(readFileSync(join(out, 'build.json'), 'utf8'));
  const revision = git(rootAlone('engine'), 'rev-parse', 'HEAD');
  assert.deepEqual([said.alone, said.revision, said.trial, said.documentation], ['engine', revision, undefined, undefined]);
  assert(!Object.hasOwn(said.pins, 'engine') && Object.hasOwn(said.pins, 'library'));
  const page = readFileSync(join(out, 'engine/start/install/index.html'), 'utf8');
  assert(page.includes(`/blob/${revision}/Cargo.toml`) && page.includes(`· ${revision}`));
  // What moved leads on, from the chapter, from the page that prints all of them, and from a page that is gone.
  for (const path of ['docs/architecture.html', 'print.html']) {
    const $ = load(readFileSync(join(out, 'engine', path)));
    assert.deepEqual($('main p.moved').map((_, e) => [e.attribs.id, $(e).find('a').attr('href'), $(e).find('a').text()]).get(), ['the-crate-map', '/open-control-docs/engine/explore/design/#crates', 'Crates'], path);
  }
  assert.equal(load(readFileSync(join(out, 'engine/start/before/index.html')))('link[rel=canonical]').attr('href'), 'https://jscott3201.github.io/open-control-docs/engine/start/install/');
  assert(!readFileSync(join(out, 'sitemap-0.xml'), 'utf8').includes('/start/before/'));
  // The links and the old book, as tests/alone.mjs reads them for a pull request, and with one heading that no entry names.
  const cwd = join(scratch, 'read');
  gitOutside(scratch, 'clone', '--quiet', resolve('.'), cwd);
  for (const [name, target] of [['sources', 'sources'], ['node_modules', 'node_modules'], ['dist', out]]) symlinkSync(resolve(target), join(cwd, name));
  const program = "const { checkReferences, readPages } = await import('./tests/references.mjs'); readPages(); checkReferences();";
  const read = () => spawnSync(process.execPath, ['--input-type=module', '--eval', program],
    { cwd, env: { ...plainEnvironment(process.env), DOCS_SECTION_ENGINE: revision }, encoding: 'utf8' });
  const { status: right, stderr } = read();
  assert.equal(right, 0, stderr);
  const chapter = join(out, 'engine/docs/architecture.html');
  writeFileSync(chapter, readFileSync(chapter, 'utf8').replace(`<span id="${below}"></span>`, ''));
  assert.match(read().stderr, new RegExp(`The old heading docs/architecture\\.html#${below} is not on engine/docs/architecture\\.html\\. If it was renamed, moved or removed, docs/moved\\.json`));
  const release = spawnSync(process.execPath, ['--input-type=module', '--eval', "await import('./src/identity.mjs')"],
    { env: { ...plainEnvironment(process.env), DOCS_SECTION_ENGINE: revision, DOCS_RELEASE: 'v1' }, encoding: 'utf8' });
  assert.match(release.stderr, /A documentation release cannot be built from a pull request/);
  console.log('Built the section with the same places filled in rightly, and no documentation release from it');
}

checkCalledCommit();
checkFolder();
checkSiteCommit();
checkMistakes();
