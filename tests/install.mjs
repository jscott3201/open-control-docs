// The commands in the guide. `checkInstall` compares the pages with them. Run by itself, this file
// executes them in a fresh clone, as a reader would: `npm run commands`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { load } from 'cheerio';
import pins from '../pins.json' with { type: 'json' };

const { repository, tag, commit } = pins.engine;
const version = tag.slice(1);
const sequence = 'crates/leverage/oce-author/tests/fixtures/text/econ_enable.oce';
const vectors = 'crates/leverage/oce-cli/tests/fixtures/inputs/verify/econ.vectors.json';
const quickstart = 'crates/oce-api/examples/quickstart.rs';

// Written out here, not taken from the pages: never execute HTML as shell input.
const commands = {
  install: [`git switch --detach refs/tags/${tag}
git rev-parse HEAD`,
  `cargo build --locked -p oce-cli
target/debug/oce --version`],
  sequence: [`target/debug/oce check ${sequence}`,
    `target/debug/oce verify \\
${vectors} \\
--subject ${sequence}`,
    'target/debug/oce check econ_enable.oce'],
  workflow: [`sequence=${sequence}
work=$(mktemp -d)
sed 's/^param dTHys : Real = 1$/param dTHys : Real = 3/' "$sequence" > "$work/wide.oce"
target/debug/oce validate "$work/wide.oce"
target/debug/oce check "$work/wide.oce"`,
  `target/debug/oce emit "$work/wide.oce" -o "$work/wide.jsonld"
target/debug/oce import "$work/wide.jsonld" -o "$work/back.oce"
target/debug/oce validate "$work/back.oce"
target/debug/oce check "$work/back.oce"`,
  `for model in "$sequence" "$work/back.oce"; do
  target/debug/oce replay "$model" - --retain-inputs <<'CSV'
time,TOut,TOutCut
0,300,295
60,294.5,295
120,293,295
180,294.5,295
240,296,295
CSV
done`],
  rust: ['cargo run --locked -p oce-api --example quickstart'],
};
const dependency = `[dependencies]
oce-api = { git = "${repository}", tag = "${tag}" }`;

/** @param {string} root The engine's section of the built site. */
export function checkInstall(root) {
  for (const [slug, expected] of Object.entries(commands)) {
    const $ = load(readFileSync(join(root, 'start', slug, 'index.html')));
    const blocks = $('main pre code').toArray().map(e =>
      $(e).find('.ec-line .code').toArray().map(line => $(line).text()).join('\n'));
    if (slug === 'rust') {
      assert.equal(blocks.length, 3);
      assert.equal(blocks.pop(), dependency, 'Wrong dependency pin');
      blocks.pop(); // The Quickstart. Its source is compared where the page is built.
    }
    assert.deepEqual(blocks, expected, `Wrong commands on the page start/${slug}`);
  }
}

function exercise() {
  mkdirSync('sources', { recursive: true });
  const scratch = mkdtempSync(resolve('sources/reader-'));
  const cwd = join(scratch, 'open-control-engine');
  // The pages say target/debug, so an inherited target directory would run something else.
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, TMPDIR: scratch, CARGO_TERM_QUIET: 'true' };
  delete env.CARGO_TARGET_DIR;
  /** @param {string} tool @param {...string} args */
  const run = (tool, ...args) => execFileSync(tool, args, { cwd, env, encoding: 'utf8' }).trim();
  /** Paste blocks into one shell. @param {string[]} blocks */
  const paste = blocks => run('bash', '-euc', blocks.join('\n'));
  /** @param {string} output */
  const reports = output => output.split(/\n(?=\{)/).map(text => JSON.parse(text));
  try {
    execFileSync('git', ['clone', '--quiet', '--depth=1', '--branch', tag, '-c', 'advice.detachedHead=false', repository, cwd], { stdio: 'inherit' });
    assert.equal(paste([commands.install[0]]), commit);
    assert.equal(paste([commands.install[1]]), `oce ${version}`);

    const [check] = reports(paste([commands.sequence[0]]));
    assert(check.ok && check.block_count === 2);
    const [{ body }] = reports(paste([commands.sequence[1]]));
    assert.equal(body.status, 'pass');
    assert.deepEqual(body.scenarios.map((/** @type {any} */ s) => [s.name, s.frames.executed, s.instants.passed]),
      [['warm_outside_air', 11, 11], ['cool_outside_air', 11, 11]]);
    const missing = spawnSync('bash', ['-euc', commands.sequence[2]], { cwd, env, encoding: 'utf8' });
    assert.equal(missing.status, 2);
    const refusal = JSON.parse(missing.stdout);
    assert.equal(refusal.ok, false);
    assert.equal(refusal.errors[0].code, 'not-found');
    console.log(`${tag}, commit ${commit}: oce ${version}, both 11-frame cases and exit 2 not-found passed`);

    const output = reports(paste(commands.workflow));
    const traces = output.map(report => report.trace).filter(Boolean);
    const checks = output.filter(report => 'block_count' in report).map(report => report.content_id);
    assert.equal(checks.length, 2);
    assert.notEqual(checks[0], check.content_id);
    assert.equal(checks[1], checks[0], 'The variant keeps its content ID through CXF');
    assert.deepEqual(traces.map(trace => [trace.status, trace.outputs[0].values]), [
      [[0, 0, 0, 0, 0], [false, false, true, true, false]],
      [[0, 0, 0, 0, 0], [false, false, false, false, false]],
    ]);
    console.log('Threshold variant: CXF round trip and both five-frame replays passed');

    // No block of the guide, but the pages describe what these commands say.
    const cli = 'target/debug/oce';
    const { counts } = JSON.parse(run(cli, 'points', '--all', sequence, '--json'));
    assert.deepEqual([counts.listed, counts.declarations, counts.connectors, counts.required_inputs,
      counts.receipts, counts.aliases], [0, 3, 5, 2, 1, 1]);
    const fixtures = 'crates/leverage/oce-bind/tests';
    const request = JSON.parse(readFileSync(join(cwd, fixtures, 'request.json'), 'utf8'));
    /** @param {number} status */
    const bind = status => {
      const decision = spawnSync(cli, ['bind', '-', '--subject', `${fixtures}/gain.cxf.json`,
        '--index', `${fixtures}/equipment.json`, '--json'], { cwd, input: JSON.stringify(request), encoding: 'utf8' });
      assert.equal(decision.status, status);
      return JSON.parse(decision.stdout);
    };
    assert.equal(bind(0).result.rows[0].selected.point, 'urn:x');
    request.host.domains = [];
    const gap = bind(1);
    assert.equal(gap.findings[0].code, 'binding-refused');
    assert.deepEqual(gap.result.rows[0].reasons, [['missing-kind', 'urn:x']]);
    request.unexpected = true;
    const invalid = bind(2);
    assert.equal(invalid.errors[0].code, 'invalid-request');
    assert(!('result' in invalid));
    console.log('Inventory roles and offline binding exits 0, 1 and 2 passed');

    const frames = paste(commands.rust);
    const lines = frames.split('\n');
    assert.equal(lines.length, 5);
    for (const [i, line] of lines.entries()) {
      assert(line.startsWith(`frame ${i + 1} at ${i}: `));
      assert(line.includes(`.oa_temperature_delta", Real(${6 - i}.0)`));
    }
    assert.equal(run('git', 'status', '--porcelain', '--untracked-files=all'), '', 'The commands changed the checkout');

    // A project of one's own, with the dependency from the page and the example's source.
    const consumer = join(scratch, 'host-example');
    mkdirSync(join(consumer, 'src'), { recursive: true });
    const manifest = join(consumer, 'Cargo.toml');
    writeFileSync(manifest, `[package]\nname = "host-example"\nversion = "0.1.0"\nedition = "2024"\n\n${dependency}\n`);
    copyFileSync(join(cwd, quickstart), join(consumer, 'src/main.rs'));
    run('cargo', 'generate-lockfile', '--manifest-path', manifest);
    const lock = readFileSync(join(consumer, 'Cargo.lock'), 'utf8');
    assert(lock.includes(`name = "oce-api"\nversion = "${version}"\nsource = "git+${repository}?tag=${tag}#${commit}"`));
    assert.equal(run('cargo', 'run', '--locked', '--target-dir', join(cwd, 'target'), '--manifest-path', manifest), frames);
    console.log(`A project of one's own: oce-api from ${tag}, the same five frames`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  console.time('Commands of the guide');
  exercise();
  console.timeEnd('Commands of the guide');
}
