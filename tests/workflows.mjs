// The workflows of this repository can only read, get no secret, and run only what a full commit names.
// section.yml runs code of a pull request in another repository, so it has more rules, and each of them is
// broken once in a copy here, which has to be refused.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire, findPackageJSON } from 'node:module';
import { join } from 'node:path';

// Starlight brings the parser. It is no package that this repository asks for by itself.
const { parseDocument } = createRequire(findPackageJSON('@astrojs/starlight', import.meta.url) ?? '')('yaml');
const folder = '.github/workflows';
const own = './.github/workflows/section.yml';

/** Every value of a workflow with the way to it. @param {unknown} value @param {string[]} [at] @returns {{ at: string[], value: unknown }[]} */
const valuesOf = (value, at = []) => [{ at, value }, ...typeof value === 'object' && value !== null
  ? Object.entries(value).flatMap(([key, child]) => valuesOf(child, [...at, key])) : []];

/** @param {string} text */
function read(text) {
  const document = parseDocument(text, { version: '1.2', merge: false });
  assert.deepEqual([...document.errors, ...document.warnings], [], 'The file is no plain YAML');
  return document.toJS();
}

/** What is wrong with any workflow here. @param {string} text @returns {string[]} */
function mistakes(text) {
  const workflow = read(text);
  const values = valuesOf(workflow);
  const found = [];
  if (JSON.stringify(workflow.permissions) !== '{"contents":"read"}') found.push('the token has to read contents and nothing else');
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (job.permissions && JSON.stringify(job.permissions) !== '{"contents":"read"}') found.push(`the job ${name} has other permissions`);
  }
  for (const event of ['pull_request_target', 'workflow_run', 'issue_comment']) {
    if (JSON.stringify(workflow.on).includes(event)) found.push(`the event ${event} lends rights to a pull request`);
  }
  // The parser drops comments, so they are read from the lines. One for each use: a second one has its own.
  for (const [line, value] of text.matchAll(/^.*\buses: *(\S+@\S+).*$/gm)) {
    if (!/ # v?\d+\.\d+\.\d+$/.test(line)) found.push(`a comment has to name the version of ${value}`);
  }
  for (const { at, value } of values) {
    const key = at.at(-1);
    if (key === 'secrets') found.push(`${at.join('.')}: there are no secrets`);
    if (typeof value !== 'string') continue;
    if (/\bsecrets\b|\bgithub\s*(?:\.\s*token|\[)|toJSON\(\s*github\s*\)/i.test(value) && key !== 'description') found.push(`${at.join('.')}: it reads a secret or the token`);
    if (key === 'run' && value.includes('${{')) found.push(`${at.join('.')}: a value goes into the shell. Use env`);
    if (key === 'uses' && value !== own) {
      if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(value)) found.push(`${at.join('.')}: ${value} is not at a full commit`);
      if (value.startsWith('actions/checkout@')) {
        const step = at.slice(0, -1).reduce((node, name) => node[name], workflow);
        if (step.with?.['persist-credentials'] !== false) found.push(`${at.join('.')}: the token stays in the checkout`);
      }
    }
  }
  return found;
}

/** What is wrong with the workflow that other projects call. @param {string} text @returns {string[]} */
function mistakesInSection(text) {
  const workflow = read(text);
  const found = mistakes(text);
  if (Object.keys(workflow.on).join() !== 'workflow_call') found.push('only another workflow can start it');
  if (Object.keys(workflow.on.workflow_call ?? {}).join() !== 'inputs') found.push('it takes inputs and nothing else');
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (job.permissions) found.push(`the job ${name} sets permissions of its own`);
    if (!(job['timeout-minutes'] <= 20)) found.push(`the job ${name} has no time limit of 20 minutes`);
    if (!/^ubuntu-\d+\.\d+$/.test(job['runs-on'])) found.push(`the job ${name} runs on another machine than GitHub's`);
    if (job.uses) found.push(`the job ${name} calls another workflow`);
  }
  for (const { at, value } of valuesOf(workflow)) {
    const [key = ''] = at.slice(-1);
    if (['container', 'services', 'environment', 'continue-on-error', 'cache'].includes(key)) found.push(`${at.join('.')}: not here`);
    if (typeof value === 'string' && /^actions\/(?:cache|upload-|deploy-)/.test(value)) found.push(`${at.join('.')}: it writes something that another run reads`);
  }
  return found;
}

for (const file of readdirSync(folder)) assert.deepEqual(mistakes(readFileSync(join(folder, file), 'utf8')), [], file);

const text = readFileSync(join(folder, 'section.yml'), 'utf8');
assert.deepEqual(mistakesInSection(text), []);
const checkout = 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0';
/** @type {[string, string|RegExp, string, RegExp][]} */
const violations = [
  ['a trigger with rights', /^on:\n/m, 'on:\n  pull_request_target:\n', /pull_request_target lends rights/],
  ['a trigger of its own', /^on:\n/m, 'on:\n  pull_request:\n', /only another workflow can start it/],
  ['a write permission', 'contents: read', 'contents: write', /the token has to read contents/],
  ['one more permission', 'contents: read', 'contents: read\n  id-token: write', /the token has to read contents/],
  ['every permission', 'permissions:\n  contents: read', 'permissions: write-all', /the token has to read contents/],
  ['no permissions', 'permissions:\n  contents: read\n', '', /the token has to read contents/],
  ['a write permission of a job', '    timeout-minutes: 20', '    timeout-minutes: 20\n    permissions:\n      contents: write', /the job section has other permissions/],
  ['a declared secret', '    inputs:\n', '    secrets:\n      token:\n        required: true\n    inputs:\n', /there are no secrets/],
  ['a used secret', 'EVENT: ${{ github.event_name }}', 'EVENT: ${{ secrets.TOKEN }}', /reads a secret or the token/],
  ['the token', 'EVENT: ${{ github.event_name }}', 'EVENT: ${{ github.token }}', /reads a secret or the token/],
  ['the token by another name', 'EVENT: ${{ github.event_name }}', "EVENT: ${{ github['token'] }}", /reads a secret or the token/],
  ['an action at a tag', checkout, 'actions/checkout@v6.1.0', /actions\/checkout@v6\.1\.0 is not at a full commit/],
  ['an action at a branch', checkout, 'actions/checkout@main', /is not at a full commit/],
  ['an action at a short commit', checkout, 'actions/checkout@d23441a', /is not at a full commit/],
  ['an action without its version', checkout, checkout.replace(/ #.*/, ''), /a comment has to name the version/],
  ['a token in the checkout', 'persist-credentials: false', 'persist-credentials: true', /the token stays in the checkout/],
  ['an input in the shell', 'node section.mjs "$SECTION"', 'node section.mjs ${{ inputs.section }}', /a value goes into the shell/],
  ['a cache', 'package-manager-cache: false', 'cache: npm', /cache: not here/],
  ['a file for another run', 'dtolnay/rust-toolchain@9ca9f0b320e19763058bc9531663c225d20db487 # 1.97.1', `actions/upload-artifact@${'a'.repeat(40)} # v1.0.0`, /another run reads/],
  ['an environment', '    timeout-minutes: 20', '    timeout-minutes: 20\n    environment: production', /environment: not here/],
  ['a failure that does not count', '    timeout-minutes: 20', '    timeout-minutes: 20\n    continue-on-error: true', /continue-on-error: not here/],
  ['no time limit', '    timeout-minutes: 20\n', '', /no time limit/],
  ['a machine of its own', 'runs-on: ubuntu-24.04', 'runs-on: self-hosted', /another machine than GitHub's/],
];
for (const [name, place, change, message] of violations) {
  const copy = text.replace(place, () => change);
  assert.notEqual(copy, text, `${name}: the copy has no change`);
  const found = mistakesInSection(copy);
  assert(found.some(mistake => message.test(mistake)), `${name} was accepted: ${found.join('; ')}`);
}
assert.throws(() => mistakesInSection(text.replace('permissions:', 'permissions: write-all\npermissions:')), /no plain YAML/);

// The first step, as the shell of a runner runs it.
const { run, env } = read(text).jobs.section.steps[0];
assert.deepEqual(env, { EVENT: '${{ github.event_name }}' });
for (const [event, status] of /** @type {const} */ ([['pull_request', 0], ['push', 0], ['schedule', 0], ['workflow_dispatch', 0],
  ['pull_request_target', 1], ['workflow_run', 1], ['issue_comment', 1], ['', 1], ['pull_request $(exit 0)', 1]])) {
  assert.equal(spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', run], { env: { PATH: process.env.PATH, EVENT: event } }).status, status, event);
}
console.log(`The workflows only read. ${violations.length + 1} copies of section.yml with one violation each were refused`);
