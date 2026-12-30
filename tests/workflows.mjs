// The workflows of this repository can only read, get no secret, and run only what a full commit names. One job
// can do more: the second one of publish.yml writes to GitHub Pages.
//
// section.yml runs code of a pull request in another repository, and a project trusts its green check. So the
// whole file stands here once more, as it was reviewed, and any difference is refused: a list of what is
// forbidden would miss the next way around it. To change the workflow, change `reviewed` in the same pull request.
// publish.yml, which makes the site public, is held in the same way, in `reviewedPublish`.
// The parts of ci.yml that try section.yml here, and that make a failure count, stand in `reviewedChecks`.
// Then come copies that are each wrong in one place, as the proof that the comparison sees it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readYaml } from '../src/yaml.mjs';

const folder = '.github/workflows';
const own = './.github/workflows/section.yml';

/** Every action, at its commit, with the version that the comment behind it has to name. */
const actions = {
  checkout: ['actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803', 'v6.1.0'],
  node: ['actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', 'v7.2.0'],
  python: ['actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0', 'v7.1.0'],
  rust: ['dtolnay/rust-toolchain@9ca9f0b320e19763058bc9531663c225d20db487', '1.97.1'],
  pagesFile: ['actions/upload-pages-artifact@184611a949513b20f61dfa428290541c8711cfdf', 'v5.0.1'],
  pages: ['actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346', 'v5.0.1'],
};
const versions = new Map(Object.values(actions).map(([action, version]) => [action, version]));

const reviewed = {
  name: 'section',
  on: {
    workflow_call: {
      inputs: {
        section: { description: 'The name of the section, such as engine', type: 'string', required: true },
        ref: {
          description: 'What to build when a schedule or a dispatch has to name it, a branch or a commit of 40 characters. The default is the commit of the event',
          type: 'string', default: '',
        },
        pinned: {
          description: 'Take the texts at the pin instead of those of the caller. Only for the check of this repository itself',
          type: 'boolean', default: false,
        },
      },
    },
  },
  permissions: { contents: 'read' },
  jobs: {
    section: {
      name: 'build and test the section', 'runs-on': 'ubuntu-24.04', 'timeout-minutes': 20, 'cache-mode': 'none',
      steps: [
        {
          name: 'Refuse a call that lends rights to a pull request or does not test it', id: 'call',
          env: {
            EVENT: '${{ github.event_name }}', PINNED: '${{ inputs.pinned }}',
            CALLER: '${{ github.repository }}', SITE: '${{ job.workflow_repository }}',
            REF: '${{ inputs.ref }}', OWN_REF: '${{ github.ref }}', OWN_COMMIT: '${{ github.sha }}', LC_ALL: 'C',
          },
          // Below, the shell runs this with calls of every kind.
          run: `case "$EVENT" in
  pull_request | push | schedule | workflow_dispatch) ;;
  *) echo "The section is not built for the event $EVENT. Call this workflow on pull_request"; exit 1 ;;
esac
if test "$PINNED" != false && test "$CALLER" != "$SITE"; then
  echo "The input pinned is only for $SITE. Without it, the texts of $CALLER are tested"; exit 1
fi
if test "$PINNED" != false && test -n "$REF"; then
  echo "The inputs pinned and ref exclude each other: with pinned, the texts are those at the pin"; exit 1
fi
commit='^[0-9a-f]{40}$'
branch='^[A-Za-z0-9][A-Za-z0-9_-]*([./][A-Za-z0-9][A-Za-z0-9_-]*)*$'
# Nothing in a refusal can be a command for the runner, which looks for ##[ anywhere in a line.
shown=\${REF//[^A-Za-z0-9._\\/-]/?}
shown=\${shown:0:100}
if test -z "$REF" || test "$REF" = "$OWN_REF"; then
  chosen=
elif test "$REF" = "$OWN_COMMIT"; then
  chosen=$REF
elif test "$EVENT" = pull_request || test "$EVENT" = push; then
  printf 'The section of a %s is built from its own commit, not from the ref %s\\n' "$EVENT" "$shown"; exit 1
elif [[ $REF =~ $commit ]]; then
  chosen=$REF
elif [[ $REF =~ $branch && $REF != refs/* ]]; then
  chosen=refs/heads/$REF
else
  printf 'The input ref has to be the name of a branch, such as main, or a commit of 40 characters, not %s\\n' "$shown"; exit 1
fi
echo "ref=$chosen" >> "$GITHUB_OUTPUT"
`,
        },
        {
          name: 'Check out the project', if: '${{ !inputs.pinned }}', uses: actions.checkout[0],
          // The first step has decided it. Nothing means the commit of the event.
          with: { ref: '${{ steps.call.outputs.ref }}', path: 'project', 'persist-credentials': false },
        },
        {
          // `job` names the repository and the commit of section.yml. `github` would name those of the caller,
          // which the trial in ci.yml cannot show: there both are the same.
          name: 'Check out the site at the commit of this file', uses: actions.checkout[0],
          with: { repository: '${{ job.workflow_repository }}', ref: '${{ job.workflow_sha }}', path: 'site', 'persist-credentials': false },
        },
        { uses: actions.node[0], with: { 'node-version': '26.14.0', 'package-manager-cache': false } },
        { uses: actions.python[0], with: { 'python-version': '3.13.18' } },
        { uses: actions.rust[0] },
        { name: 'Fetch the texts at the pin', if: '${{ inputs.pinned }}', 'working-directory': 'site', run: 'node fetch-sources.mjs' },
        {
          name: 'Build and test the section', 'working-directory': 'site',
          env: {
            SECTION: '${{ inputs.section }}',
            FOLDER: "${{ inputs.pinned && format('sources/{0}', inputs.section) || '../project' }}",
          },
          run: 'node section.mjs "$SECTION" "$FOLDER" --here',
        },
      ],
    },
  },
};

const reviewedPublish = {
  name: 'publish',
  on: {
    workflow_dispatch: {
      inputs: {
        release: { description: 'The documentation release to publish, such as v1', type: 'string', required: true },
        rehearsal: { description: 'Check everything and stop before GitHub Pages. Take the mark out to publish', type: 'boolean', default: true },
      },
    },
  },
  permissions: { contents: 'read' },
  concurrency: { group: 'publish', 'cancel-in-progress': false },
  jobs: {
    check: {
      name: 'check the file of the release', 'runs-on': 'ubuntu-24.04', 'timeout-minutes': 20, 'cache-mode': 'none',
      permissions: { contents: 'read', actions: 'read' },
      steps: [
        {
          name: 'Refuse another branch than main', env: { REF: '${{ github.ref }}' },
          // Below, the shell runs this with refs of every kind.
          run: `if test "$REF" != refs/heads/main; then
  echo "Start this workflow on main. The checksums of other branches are not reviewed"; exit 1
fi
`,
        },
        { uses: actions.checkout[0], with: { ref: '${{ github.sha }}', 'persist-credentials': false } },
        { uses: actions.node[0], with: { 'node-version': '26.14.0', 'package-manager-cache': false } },
        {
          name: 'Refuse to publish while another branch than main could', if: '${{ !inputs.rehearsal }}',
          env: { GITHUB_TOKEN: '${{ github.token }}' }, run: 'node release.mjs protection',
        },
        {
          name: 'Download the file of the published release',
          env: { RELEASE: '${{ inputs.release }}', GITHUB_TOKEN: '${{ github.token }}' },
          run: 'node release.mjs fetch "$RELEASE" "$RUNNER_TEMP/download"',
        },
        {
          name: 'Check it and unpack the site', env: { RELEASE: '${{ inputs.release }}' },
          run: 'node release.mjs restore "$RELEASE" "$RUNNER_TEMP/download/open-control-docs-$RELEASE.tar" "$RUNNER_TEMP/restored"',
        },
        {
          name: 'Compare its commit with the tag',
          env: { RELEASE: '${{ inputs.release }}', GITHUB_TOKEN: '${{ github.token }}' },
          run: 'node release.mjs compare "$RELEASE" "$RUNNER_TEMP/restored"',
        },
        { uses: actions.pagesFile[0], with: { path: '${{ runner.temp }}/restored/open-control-docs' } },
        {
          name: 'Say what happens with it', env: { RELEASE: '${{ inputs.release }}', REHEARSAL: '${{ inputs.rehearsal }}' },
          run: `if test "$REHEARSAL" = false; then
  echo "The file of $RELEASE is checked. The next job publishes it." >> "$GITHUB_STEP_SUMMARY"
else
  echo "The file of $RELEASE is checked. **Nothing is published**, because this run is a rehearsal." >> "$GITHUB_STEP_SUMMARY"
fi
`,
        },
      ],
    },
    publish: {
      name: 'publish it', needs: 'check', if: '${{ !inputs.rehearsal }}', 'runs-on': 'ubuntu-24.04', 'timeout-minutes': 15, 'cache-mode': 'none',
      permissions: { pages: 'write', 'id-token': 'write' },
      environment: { name: 'github-pages', url: '${{ steps.deployment.outputs.page_url }}' },
      steps: [{ id: 'deployment', uses: actions.pages[0] }],
    },
  },
};
/** What publish.yml has and no other workflow can: a job that can read the rule for Pages, the one with the rights for
 * Pages, and the token that can only read, for three questions to GitHub. */
const onlyInPublish = ['the job check has other permissions', 'the job publish has other permissions',
  ...[3, 4, 6].map(step => `jobs.check.steps.${step}.env.GITHUB_TOKEN: it reads a secret or the token`)];

/** The parts of ci.yml that decide whether a green `CI OK` says anything. */
const reviewedChecks = {
  env: { ASTRO_TELEMETRY_DISABLED: '1', CARGO_INCREMENTAL: '0', CARGO_TERM_COLOR: 'never' },
  defaults: undefined,
  // Of the steps of these two jobs, only the one with the tests or the commands.
  site: { name: 'build and check the site', 'runs-on': 'ubuntu-24.04', 'timeout-minutes': 20, steps: [{ run: 'npm run verify' }] },
  commands: { name: 'follow the commands of the guide', 'runs-on': 'ubuntu-24.04', 'timeout-minutes': 20, steps: [{ run: 'npm run commands' }] },
  section: { permissions: { contents: 'read' }, uses: own, with: { section: 'engine', pinned: true } },
  'ci-ok': {
    name: 'CI OK', if: 'always()', needs: ['site', 'commands', 'section'], 'runs-on': 'ubuntu-24.04', 'timeout-minutes': 5,
    steps: [{
      name: 'Require every other job to have succeeded',
      env: { RESULTS: "${{ join(needs.*.result, ' ') }}" },
      run: `echo "Results: $RESULTS"
test -n "$RESULTS"
for result in $RESULTS; do
  test "$result" = success
done
`,
    }],
  },
};
/** `npm run verify` in package.json, and the scripts that it names. */
const reviewedScripts = {
  preverify: undefined,
  verify: 'npm run sources && npm run check && npm run lint && CHECK_LITERALS=1 npm run build && npm test',
  postverify: undefined,
  sources: 'node fetch-sources.mjs',
  check: 'astro check && tsc --noEmit',
  lint: 'eslint .',
  build: 'npm run sources && astro build',
  test: 'node tests/overrides.mjs && node tests/workflows.mjs && node tests/sources.mjs && node tests/pages.mjs && node tests/chapters.mjs && node tests/sections.mjs && node tests/inventory.mjs && node tests/artifact.mjs && node tests/release.mjs && node tests/pull-request.mjs && node tests/compatibility.mjs && node tests/forwarding.mjs && node tests/moved.mjs && npm run parity && node tests/offline.mjs && node tests/production.mjs',
};

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = value => typeof value === 'object' && value !== null;

/** What an object has itself under a name, and not what every object has, such as `__proto__`. @param {Record<string, unknown>} object @param {string} key */
const ownValue = (object, key) => Object.hasOwn(object, key) ? object[key] : undefined;

/** Where two values differ, each place with what stands there. The list is empty only if they are equal.
 * @param {unknown} found @param {unknown} expected @param {string} [at] @returns {string[]} */
function differences(found, expected, at = '') {
  if (isDeepStrictEqual(found, expected)) return [];
  const here = [`${at}: ${JSON.stringify(found) ?? 'missing'}`];
  if (!isRecord(found) || !isRecord(expected) || Array.isArray(found) !== Array.isArray(expected)) return here;
  const inside = [...new Set([...Object.keys(found), ...Object.keys(expected)])]
    .flatMap(key => differences(ownValue(found, key), ownValue(expected, key), at ? `${at}.${key}` : key));
  return inside.length ? inside : here;
}

/** The parser drops comments, so the versions are read from the lines, each use for itself. @param {string} text */
const unnamed = text => [...text.matchAll(/^.*\buses: *(\S+@\S+)(.*)$/gm)].flatMap(([, written, comment]) => {
  const action = written.replace(/^(["'])(.*)\1$/, '$2');
  const version = versions.get(action);
  return written === action && comment === ` # ${version}` ? []
    : [`a comment has to name the version of ${action}. The line has to end exactly so, without quotation marks and with one space before the #: uses: ${action} # ${version ?? '<version>'}`];
});

/** What differs from the reviewed workflow. @param {string} text @returns {string[]} */
const mistakesInSection = text => [...differences(readYaml(text, 'section.yml'), reviewed), ...unnamed(text)];

/** @param {string} text @returns {string[]} */
const mistakesInPublish = text => [...differences(readYaml(text, 'publish.yml'), reviewedPublish), ...unnamed(text)];

/** What differs from the reviewed parts of ci.yml. @param {string} text @returns {string[]} */
function mistakesInChecks(text) {
  const workflow = /** @type {Record<string, any>} */ (readYaml(text, 'ci.yml') ?? {});
  const { env, defaults, jobs } = workflow;
  const { site, commands, section, 'ci-ok': all } = isRecord(jobs) ? /** @type {Record<string, any>} */ (jobs) : {};
  /** A job with only those of its steps that run this. @param {any} job @param {string} command */
  const held = (job, command) => Array.isArray(job?.steps) ? { ...job, steps: job.steps.filter((/** @type {any} */ step) => String(step?.run).includes(command)) } : job;
  const found = differences({ env, defaults, site: held(site, 'verify'), commands: held(commands, 'commands'), section, 'ci-ok': all }, reviewedChecks);
  for (const name of Object.keys(jobs ?? {})) if (name !== 'ci-ok' && ![all?.needs].flat().includes(name)) found.push(`CI OK does not need the job ${name}`);
  for (const { at, value } of valuesOf(workflow)) {
    if (at.at(-1) === 'continue-on-error') found.push(`${at.join('.')}: a failure has to count`);
    if (at.at(-1) === 'run' && typeof value !== 'string') found.push(`${at.join('.')}: ${JSON.stringify(value)} is no command`);
  }
  return found;
}

/** What differs from the reviewed scripts. @param {string} text package.json @returns {string[]} */
function mistakesInScripts(text) {
  const { scripts } = JSON.parse(text);
  return differences(Object.fromEntries(Object.keys(reviewedScripts).map(name => [name, ownValue(scripts, name)])), reviewedScripts, 'scripts');
}

/** Every value of a workflow with the way to it. @param {unknown} value @param {string[]} [at] @returns {{ at: string[], value: unknown }[]} */
const valuesOf = (value, at = []) => [{ at, value }, ...isRecord(value) ? Object.entries(value).flatMap(([key, child]) => valuesOf(child, [...at, key])) : []];

/** What is wrong with any workflow here. The others run code of this repository only, so these are rules and no
 * reviewed copy. @param {string} text @returns {string[]} */
function mistakes(text) {
  const workflow = /** @type {{ on: unknown, permissions: unknown, jobs: Record<string, { permissions?: unknown }> } & Record<string, any>} */ (readYaml(text, 'a workflow'));
  const reads = { contents: 'read' };
  const found = unnamed(text);
  if (!isDeepStrictEqual(workflow.permissions, reads)) found.push('the token has to read contents and nothing else');
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (job.permissions && !isDeepStrictEqual(job.permissions, reads)) found.push(`the job ${name} has other permissions`);
  }
  for (const event of ['pull_request_target', 'workflow_run', 'issue_comment']) {
    if (JSON.stringify(workflow.on).includes(event)) found.push(`the event ${event} lends rights to a pull request`);
  }
  for (const { at, value } of valuesOf(workflow)) {
    const key = at.at(-1);
    if (key === 'secrets') found.push(`${at.join('.')}: there are no secrets`);
    if (key?.includes('${{')) found.push(`${at.join('.')}: an expression cannot be a name`);
    if (typeof value !== 'string') continue;
    // One named value of `github` is fine. All of them, or one by a computed name, can be the token. The whole value
    // counts, because an expression can have `}}` in a text, and because an `if` is one without the marks around it.
    if ((key === 'if' || value.includes('${{')) && /\bsecrets\b|\bgithub\b(?!\.(?!token\b)[a-z_]+)/i.test(value)) {
      found.push(`${at.join('.')}: it reads a secret or the token`);
    }
    if (key === 'run' && value.includes('${{')) found.push(`${at.join('.')}: a value goes into the shell. Use env`);
    if (key === 'uses' && value !== own) {
      if (!versions.has(value)) found.push(`${at.join('.')}: ${value} is not one of the reviewed actions at its commit`);
      const step = at.slice(0, -1).reduce((node, name) => node[name], workflow);
      if (value.startsWith('actions/checkout@') && step.with?.['persist-credentials'] !== false) found.push(`${at.join('.')}: the token stays in the checkout`);
    }
  }
  return found;
}

/** @typedef {[name: string, place: string, change: string, message: RegExp]} Copy */
/** Each copy has to be refused, for the place that was changed. @param {string} text @param {(text: string) => string[]} check @param {Copy[]} copies */
function refuse(text, check, copies) {
  for (const [name, place, change, message] of copies) {
    const copy = text.replace(place, () => change);
    assert.notEqual(copy, text, `${name}: the copy has no change`);
    /** @type {string[]} */
    let found;
    try {
      found = check(copy);
    } catch (error) {
      found = [/** @type {Error} */ (error).message];
    }
    assert(found.some(mistake => message.test(mistake)), `${name} was accepted, or refused for something else: ${found.join('; ')}`);
  }
  console.log(`Refused ${copies.length} copies:\n${copies.map(([name]) => `  ${name}`).join('\n')}`);
}
/** Each copy says the same in other words. @param {string} text @param {(text: string) => string[]} check @param {[name: string, place: string, change: string][]} copies */
function accept(text, check, copies) {
  for (const [name, place, change] of copies) {
    const copy = text.replaceAll(place, () => change);
    assert.notEqual(copy, text, `${name}: the copy has no change`);
    assert.deepEqual(check(copy), [], name);
  }
  console.log(`Accepted:\n${copies.map(([name]) => `  ${name}`).join('\n')}`);
}

for (const file of readdirSync(folder)) assert.deepEqual(mistakes(readFileSync(join(folder, file), 'utf8')), file === 'publish.yml' ? onlyInPublish : [], file);

const text = readFileSync(join(folder, 'section.yml'), 'utf8');
assert.deepEqual(mistakesInSection(text), []);
const checkout = `${actions.checkout[0]} # v6.1.0`;
const rust = `${actions.rust[0]} # 1.97.1`;
const [limit, last, node] = ['    timeout-minutes: 20\n', 'run: node section.mjs "$SECTION" "$FOLDER" --here', '          package-manager-cache: false\n'];
const event = 'EVENT: ${{ github.event_name }}';
const strange = 'a'.repeat(40);
const build = '      - name: Build and test the section';
/** What GitHub reads behind a comment, and the parser here does not. @type {[name: string, place: string, hidden: string][]} */
const hidden = [
  ['no build', build, '        if: false'],
  ['a variable for the job', '    timeout-minutes: 20', '    env: { NODE_OPTIONS: --import=./x.mjs }'],
  ['more code in the site', '          path: site', '          submodules: recursive'],
];
/** @param {string} character */
const code = character => `U+${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
const form = /The line has to end exactly so, .*: uses: actions\/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6\.1\.0$/;
refuse(text, mistakesInSection, [
  // The site's own files come from the commit that was called.
  ['the site at main', 'ref: ${{ job.workflow_sha }}', 'ref: main', /^jobs\.section\.steps\.2\.with\.ref: "main"$/],
  ['the site at no commit', '          ref: ${{ job.workflow_sha }}\n', '', /^jobs\.section\.steps\.2\.with\.ref: missing$/],
  ['the site at the commit of the caller', 'job.workflow_sha', 'github.workflow_sha', /steps\.2\.with\.ref/],
  ['the site of another repository', 'repository: ${{ job.workflow_repository }}', 'repository: attacker/open-control-docs', /steps\.2\.with\.repository/],
  ['the site of the caller', 'repository: ${{ job.workflow_repository }}', 'repository: ${{ github.repository }}', /steps\.2\.with\.repository/],
  // The project comes from what the first step has checked.
  ['a ref that nobody checked', 'ref: ${{ steps.call.outputs.ref }}', 'ref: ${{ inputs.ref }}', /^jobs\.section\.steps\.1\.with\.ref: "\$\{\{ inputs\.ref \}\}"$/],
  ['a ref that has no effect', '          ref: ${{ steps.call.outputs.ref }}\n', '', /^jobs\.section\.steps\.1\.with\.ref: missing$/],
  ['a ref by itself', "default: ''", 'default: main', /inputs\.ref\.default: "main"$/],
  ['a ref of any form', "branch='^[A-Za-z0-9]", "branch='^.*|[A-Za-z0-9]", /steps\.0\.run/],
  ['a refusal that shows the ref as it is', '"$EVENT" "$shown"', '"$EVENT" "$REF"', /steps\.0\.run/],
  ['a ref in the shell', 'test -z "$REF"', 'test -z "${{ inputs.ref }}"', /steps\.0\.run/],
  ['a pull request with the ref of something else', 'test "$EVENT" = pull_request ||', 'false ||', /steps\.0\.run/],
  // A check that is green and tested nothing.
  ['no refusal of an event', '      - name: Refuse', '      - if: false\n        name: Refuse', /steps\.0\.if: false$/],
  ['no build', '      - name: Build and test the section\n', '      - name: Build and test the section\n        if: false\n', /steps\.7\.if: false$/],
  ['no job', limit, `${limit}    if: false\n`, /jobs\.section\.if: false$/],
  ['another condition of a checkout', 'if: ${{ !inputs.pinned }}', 'if: ${{ inputs.pinned }}', /steps\.1\.if/],
  ['a build whose failure is dropped', last, `${last} || true`, /steps\.7\.run/],
  ['a build that only prints', last, last.replace('node', 'echo node'), /steps\.7\.run/],
  ['a job whose failure does not count', limit, `${limit}    continue-on-error: true\n`, /jobs\.section\.continue-on-error/],
  ['a step whose failure does not count', '      - name: Build and test the section\n', '      - name: Build and test the section\n        continue-on-error: true\n', /steps\.7\.continue-on-error/],
  ['pinned by itself', 'default: false', 'default: true', /inputs\.pinned\.default: true$/],
  ['a section by itself', 'required: true', 'required: false\n        default: engine', /inputs\.section\.(?:default|required)/],
  ['pinned for every caller', 'test "$CALLER" != "$SITE"', 'false', /steps\.0\.run/],
  ['a job without the build', text.slice(text.indexOf('      - name: Build and test the section')), '', /steps\.7: missing$/],
  // Nothing of one run comes back in another.
  ['a cache of another action', rust, `Swatinem/rust-cache@${strange} # v2.8.1`, /steps\.5\.uses: "Swatinem/],
  ['one more action, with a cache', `      - uses: ${rust}\n`, `      - uses: ${rust}\n      - uses: Swatinem/rust-cache@${strange} # v2.8.1\n`, /steps\.6\.uses: "Swatinem/],
  ['a file for another run', rust, `actions/upload-artifact@${strange} # v1.0.0`, /steps\.5\.uses/],
  ['a file for another run, by a third party', rust, `someone/upload@${strange} # v1.0.0`, /steps\.5\.uses/],
  ['cache access to write', 'cache-mode: none', 'cache-mode: write', /jobs\.section\.cache-mode: "write"$/],
  ['cache access to read', 'cache-mode: none', 'cache-mode: read', /jobs\.section\.cache-mode: "read"$/],
  ['the usual cache access', '    cache-mode: none\n', '', /jobs\.section\.cache-mode: missing$/],
  ['a cache of npm', node, '          cache: npm\n', /steps\.3\.with\.(?:cache|package-manager-cache)/],
  ['the cache of setup-node', node, node.replace('false', 'true'), /steps\.3\.with\.package-manager-cache: true$/],
  ['the usual cache of setup-node', node, '', /steps\.3\.with\.package-manager-cache: missing$/],
  // An expression stands only where it was reviewed.
  ['an input in the shell', '"$SECTION"', '${{ inputs.section }}', /steps\.7\.run/],
  ['an input as the shell', last, `shell: \${{ inputs.section }}\n        ${last}`, /steps\.7\.shell/],
  ['an input in a script', `      - uses: ${rust}\n`, `      - uses: actions/github-script@${strange} # v8.0.0\n        with:\n          script: \${{ inputs.section }}\n`, /steps\.5\.(?:uses|with)/],
  ['an input as a path', 'path: project', 'path: ${{ inputs.section }}', /steps\.1\.with\.path/],
  ['every value of github', event, "EVENT: ${{ join(github.*, ' ') }}", /steps\.0\.env\.EVENT/],
  ['the token', event, 'EVENT: ${{ github.token }}', /steps\.0\.env\.EVENT/],
  ['the token by another name', event, "EVENT: ${{ github['token'] }}", /steps\.0\.env\.EVENT/],
  ['a used secret', event, 'EVENT: ${{ secrets.TOKEN }}', /steps\.0\.env\.EVENT/],
  // Rights, triggers and machines.
  ['a trigger with rights', 'on:\n', 'on:\n  pull_request_target:\n', /^on\.pull_request_target/],
  ['a trigger of its own', 'on:\n', 'on:\n  pull_request:\n', /^on\.pull_request/],
  ['a write permission', 'contents: read', 'contents: write', /^permissions\.contents: "write"$/],
  ['one more permission', 'contents: read', 'contents: read\n  id-token: write', /^permissions\.id-token/],
  ['every permission', 'permissions:\n  contents: read', 'permissions: write-all', /^permissions: "write-all"$/],
  ['no permissions', 'permissions:\n  contents: read\n', '', /^permissions: missing$/],
  ['a write permission of a job', limit, `${limit}    permissions:\n      contents: write\n`, /^jobs\.section\.permissions/],
  ['a declared secret', '    inputs:\n', '    secrets:\n      token:\n        required: true\n    inputs:\n', /^on\.workflow_call\.secrets/],
  ['an action at a tag', checkout, 'actions/checkout@v6.1.0', /steps\.1\.uses/],
  ['an action at a branch', checkout, 'actions/checkout@main', /steps\.1\.uses/],
  ['an action at a short commit', checkout, 'actions/checkout@d23441a', /steps\.1\.uses/],
  ['an action at another commit', checkout, `actions/checkout@${strange} # v6.1.0`, /steps\.1\.uses/],
  ['an action without its version', checkout, actions.checkout[0], /a comment has to name the version of actions\/checkout/],
  ['an action with another version', checkout, `${actions.checkout[0]} # v7.0.0`, /a comment has to name the version of actions\/checkout/],
  ['a token in the checkout', 'persist-credentials: false', 'persist-credentials: true', /steps\.1\.with\.persist-credentials/],
  ['one more value for an action', 'path: project', 'path: project\n          submodules: true', /steps\.1\.with\.submodules/],
  ['an environment', limit, `${limit}    environment: production\n`, /^jobs\.section\.environment/],
  ['a container', limit, `${limit}    container: someone/image\n`, /^jobs\.section\.container/],
  ['no time limit', limit, '', /^jobs\.section\.timeout-minutes: missing$/],
  ['a machine of its own', 'runs-on: ubuntu-24.04', 'runs-on: self-hosted', /^jobs\.section\.runs-on/],
  ['one more job', 'jobs:\n', 'jobs:\n  other:\n    runs-on: ubuntu-24.04\n    steps: []\n', /^jobs\.other/],
  ['a variable for all', 'jobs:\n', 'env:\n  NODE_OPTIONS: --import=./x.mjs\njobs:\n', /^env/],
  // A version in another form than the one that is looked for, with a message that shows it.
  ['two spaces before the version', checkout, `${actions.checkout[0]}  # v6.1.0`, form],
  ['an action in quotation marks', checkout, `"${actions.checkout[0]}" # v6.1.0`, form],
  ['more words behind the version', checkout, `${checkout} of this year`, form],
  // Two files that are not the same to GitHub, and could be to the parser here.
  ...['\r', '\u0085', '\u2028', '\u2029'].flatMap(character => hidden.map(([name, place, line]) => /** @type {Copy} */ ([
    `${name}, behind ${code(character)}`, `${place}\n`, `${place} # x${character}${line}\n`, new RegExp(`^section\\.yml:\\d+: the character ${code(character).replace('+', '\\+')} `),
  ]))),
  ['a byte order mark', text, `\ufeff${text}`, /^section\.yml:1: the character U\+FEFF /],
  ['a condition that starts with ?', `${build}\n`, `${build}\n        with: { ?if: false }\n`, /"\?if" cannot start with \?/],
  ['a name of an anchor that GitHub ends earlier', limit, limit.replace('20', '&a:1 20'), /the name of an anchor/],
  ['a key twice', 'permissions:', 'permissions: write-all\npermissions:', /the key "permissions" is there twice$/],
  ['a key twice, in other capitals', `${build}\n`, `${build}\n        NAME: other\n`, /the key "(?:name|NAME)" is there twice$/],
  ['a key twice, through an alias', `${limit}`, `    &t timeout-minutes: 20\n    *t : 20\n`, /a key has to be a plain value, not an alias/],
  ['a key that every object has', limit, `${limit}    __proto__: {}\n`, /^jobs\.section\.__proto__: \{\}$/],
]);
accept(text, mistakesInSection, [
  ['another comment', '# If the project names', '# When a project names'],
  ['a value in quotation marks', 'path: project', 'path: "project"'],
  ['keys in another order', '          path: site\n          persist-credentials: false\n', '          persist-credentials: false\n          path: site\n'],
  ['a map on one line', 'permissions:\n  contents: read\n', 'permissions: { contents: read }\n'],
  ['line ends of Windows', '\n', '\r\n'],
]);

const publish = readFileSync(join(folder, 'publish.yml'), 'utf8');
assert.deepEqual(mistakesInPublish(publish), []);
const job = '    needs: check\n';
const [hold, pages] = [`${job}    if: \${{ !inputs.rehearsal }}\n`, `${actions.pages[0]} # v5.0.1`];
const unpack = 'run: node release.mjs restore "$RELEASE" "$RUNNER_TEMP/download/open-control-docs-$RELEASE.tar" "$RUNNER_TEMP/restored"';
refuse(publish, mistakesInPublish, [
  // Only by hand, only from main, and a rehearsal unless someone says otherwise.
  ['publish: on a push', 'on:\n', 'on:\n  push:\n', /^on\.push/],
  ['publish: on a release', 'on:\n', 'on:\n  release:\n    types: [published]\n', /^on\.release/],
  ['publish: a trigger with the rights of the branch', 'on:\n', 'on:\n  pull_request_target:\n', /^on\.pull_request_target/],
  ['publish: called by another workflow', 'on:\n', 'on:\n  workflow_call:\n', /^on\.workflow_call/],
  ['publish: no rehearsal by itself', 'default: true', 'default: false', /inputs\.rehearsal\.default: false$/],
  ['publish: a release by itself', 'required: true', "required: false\n        default: v1", /inputs\.release\.(?:default|required)/],
  ['publish: from any branch', 'test "$REF" != refs/heads/main', 'false', /^jobs\.check\.steps\.0\.run/],
  ['publish: a branch that is not looked at', '      - name: Refuse another', '      - if: false\n        name: Refuse another', /steps\.0\.if: false$/],
  ['publish: the checksums of the tag', 'ref: ${{ github.sha }}', 'ref: ${{ inputs.release }}', /^jobs\.check\.steps\.1\.with\.ref/],
  ['publish: a run that ends another one', 'cancel-in-progress: false', 'cancel-in-progress: true', /^concurrency\.cancel-in-progress/],
  // A rehearsal publishes nothing, and nothing is published that the first job did not check.
  ['publish: a rehearsal that publishes', hold, job, /^jobs\.publish\.if: missing$/],
  ['publish: a site that failed the check', hold, `${job}    if: always()\n`, /^jobs\.publish\.if: "always\(\)"$/],
  ['publish: without the check', job, '', /^jobs\.publish\.needs: missing$/],
  ['publish: a file that is not checked', unpack, 'run: tar -xf "$RUNNER_TEMP/download/open-control-docs-$RELEASE.tar" -C "$RUNNER_TEMP"', /^jobs\.check\.steps\.5\.run/],
  ['publish: a check whose failure is dropped', unpack, `${unpack} || true`, /^jobs\.check\.steps\.5\.run/],
  ['publish: a check whose failure does not count', '      - name: Check it', '      - continue-on-error: true\n        name: Check it', /steps\.5\.continue-on-error/],
  ['publish: another folder than the checked one', 'path: ${{ runner.temp }}/restored/open-control-docs', 'path: dist', /steps\.7\.with\.path: "dist"$/],
  ['publish: another file for Pages', `uses: ${pages}`, `uses: ${pages}\n        with:\n          artifact_name: other`, /^jobs\.publish\.steps\.0\.with/],
  ['publish: a rule for Pages that nobody asks for', '        run: node release.mjs protection\n', '        run: node release.mjs protection || true\n', /^jobs\.check\.steps\.3\.run/],
  ['publish: a rule that only a rehearsal asks for', "        if: ${{ !inputs.rehearsal }}\n        env", "        if: ${{ inputs.rehearsal }}\n        env", /^jobs\.check\.steps\.3\.if/],
  ['publish: a tag that is not compared', '      - name: Compare its', '      - if: false\n        name: Compare its', /^jobs\.check\.steps\.6\.if: false$/],
  // Nothing is built, and no package is installed.
  ['publish: a build', '      - name: Check it', '      - run: npm ci && npm run build\n      - name: Check it', /^jobs\.check\.steps\.5\.run/],
  ['publish: a build beside the rights', `uses: ${pages}`, `uses: ${pages}\n      - run: npm ci`, /^jobs\.publish\.steps\.1/],
  // The rights, the token and the machines.
  ['publish: rights for Pages in every job', 'permissions:\n  contents: read\n', 'permissions:\n  contents: read\n  pages: write\n', /^permissions\.pages/],
  ['publish: rights for Pages in the check', '      actions: read\n', '      actions: read\n      pages: write\n', /^jobs\.check\.permissions\.pages/],
  ['publish: a right to write into the repository', '      pages: write\n', '      pages: write\n      contents: write\n', /^jobs\.publish\.permissions\.contents/],
  ['publish: every right', '    permissions:\n      pages: write\n      id-token: write\n', '    permissions: write-all\n', /^jobs\.publish\.permissions: "write-all"$/],
  ['publish: a secret', '${{ github.token }}', '${{ secrets.TOKEN }}', /steps\.3\.env\.GITHUB_TOKEN/],
  ['publish: the token in the checkout', 'persist-credentials: false', 'persist-credentials: true', /steps\.1\.with\.persist-credentials/],
  ['publish: an input in the shell', 'fetch "$RELEASE"', 'fetch ${{ inputs.release }}', /steps\.4\.run/],
  ['publish: without the environment', '    environment:\n      name: github-pages\n      url: ${{ steps.deployment.outputs.page_url }}\n', '', /^jobs\.publish\.environment: missing$/],
  ['publish: a cache', 'package-manager-cache: false', 'cache: npm', /steps\.2\.with\.(?:cache|package-manager-cache)/],
  ['publish: cache access to write', 'cache-mode: none', 'cache-mode: write', /^jobs\.check\.cache-mode/],
  ['publish: an action at a tag', pages, 'actions/deploy-pages@v5', /^jobs\.publish\.steps\.0\.uses/],
  ['publish: an action at another commit', pages, `actions/deploy-pages@${strange} # v5.0.1`, /^jobs\.publish\.steps\.0\.uses/],
  ['publish: an action without its version', pages, actions.pages[0], /a comment has to name the version of actions\/deploy-pages/],
  ['publish: one more job', 'jobs:\n', 'jobs:\n  other:\n    runs-on: ubuntu-24.04\n    steps: []\n', /^jobs\.other/],
]);
for (const [REF, expected] of /** @type {[string, number][]} */ ([
  ['refs/heads/main', 0], ['refs/heads/other', 1], ['refs/tags/main', 1], ['refs/tags/v1', 1], ['refs/heads/main2', 1], ['refs/pull/1/merge', 1], ['main', 1], ['', 1], ['-n', 1], ['refs/heads/main\n', 1],
])) {
  const { status } = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', reviewedPublish.jobs.check.steps[0].run ?? ''], { env: { PATH: process.env.PATH, REF } });
  assert.equal(status, expected, `publish.yml on ${JSON.stringify(REF)}`);
}

const ci = readFileSync(join(folder, 'ci.yml'), 'utf8');
refuse(ci, mistakes, [
  ['ci: every value of github', '${{ github.workflow }}', "${{ join(github.*, ' ') }}", /concurrency\.group: it reads a secret or the token/],
  ['ci: github as a whole', '${{ github.workflow }}', '${{ toJSON(github) }}', /concurrency\.group: it reads a secret or the token/],
  ['ci: an action that nobody reviewed', rust, `someone/tool@${strange} # v1.0.0`, /is not one of the reviewed actions/],
  ['ci: a write permission', 'contents: read', 'contents: write', /the token has to read contents/],
  ['ci: a value in the shell', 'run: npm run commands', 'run: npm run ${{ github.head_ref }}', /a value goes into the shell/],
  ['ci: a secret behind }} in a text', '${{ github.workflow }}', "${{ format('}}', secrets.X) }}", /concurrency\.group: it reads a secret or the token/],
  ['ci: the token behind }} in a text', '${{ github.workflow }}', "${{ format('}}', github.token) }}", /concurrency\.group: it reads a secret or the token/],
  ['ci: the token in a condition', 'if: always()', "if: always() && github.token != ''", /ci-ok\.if: it reads a secret or the token/],
  ['ci: a secret in a condition', 'if: always()', "if: always() && secrets.X != ''", /ci-ok\.if: it reads a secret or the token/],
  ['ci: rights for Pages', '  commands:\n', '  commands:\n    permissions:\n      pages: write\n', /the job commands has other permissions/],
  ['ci: a secret as a name', "  CARGO_INCREMENTAL: '0'\n", "  ${{ secrets.X }}: '0'\n", /an expression cannot be a name/],
]);
accept(ci, mistakes, [
  ['ci: another value of github', '${{ github.ref }}', '${{ github.ref_name }}'],
  ['ci: a value of github in a condition', 'if: always()', "if: always() && github.event_name != 'push'"],
]);

assert.deepEqual(mistakesInChecks(ci), []);
const trial = ci.slice(ci.indexOf('  section:\n'), ci.indexOf('  ci-ok:\n'));
const [verify, commands] = ['      - run: npm run verify\n', '      - run: npm run commands\n'];
refuse(ci, mistakesInChecks, [
  ['ci: CI OK without the trial', '[site, commands, section]', '[site, commands]', /^ci-ok\.needs\.2: missing$/],
  ['ci: no trial', trial, '', /^section: missing$/],
  ['ci: neither the trial nor its need', `${trial}  ci-ok:\n    name: CI OK\n    if: always()\n    needs: [site, commands, section]`,
    '  ci-ok:\n    name: CI OK\n    if: always()\n    needs: [site, commands]', /^section: missing$/],
  ['ci: a trial that never runs', '  section:\n', '  section:\n    if: false\n', /^section\.if: false$/],
  ['ci: a trial of the workflow at a commit', 'uses: ./', `uses: owner/other/.github/workflows/section.yml@${strange} # `, /^section\.uses/],
  ['ci: CI OK is always green', 'test "$result" = success', 'true', /^ci-ok\.steps\.0\.run/],
  ['ci: CI OK does not run after a failure', '    if: always()\n', '', /^ci-ok\.if: missing$/],
  ['ci: tests whose failure is dropped', verify, '      - run: npm run verify || true\n', /^site\.steps\.0\.run: "npm run verify \|\| true"$/],
  ['ci: no tests', verify, '', /^site\.steps\.0: missing$/],
  ['ci: tests that never run', verify, `${verify}        if: false\n`, /^site\.steps\.0\.if: false$/],
  ['ci: a site whose failure does not count', '    name: build and check the site\n', '    name: build and check the site\n    continue-on-error: true\n', /^jobs\.site\.continue-on-error: a failure has to count$/],
  ['ci: commands whose job does not count', '    name: follow the commands of the guide\n', '    name: follow the commands of the guide\n    continue-on-error: true\n', /^jobs\.commands\.continue-on-error: a failure has to count$/],
  ['ci: commands whose step does not count', commands, `${commands}        continue-on-error: \${{ true }}\n`, /^jobs\.commands\.steps\.3\.continue-on-error: a failure has to count$/],
  ['ci: commands whose failure is dropped', commands, '      - run: npm run commands || true\n', /^commands\.steps\.0\.run: "npm run commands \|\| true"$/],
  ['ci: no commands', commands, '', /^commands\.steps\.0: missing$/],
  ['ci: the tests in the text of a name', verify, `      - name: "ready\\"\n${verify}        # "\n`, /the text "ready\\" has no closing quotation mark/],
  ['ci: another name of the job with the tests', '  site:\n', '  website:\n', /^site: missing$/],
  ['ci: a number as a command', 'run: npm ci --no-fund --no-audit', 'run: 5', /^jobs\.site\.steps\.4\.run: 5 is no command$/],
  ['ci: another shell', 'jobs:\n', 'defaults: { run: { shell: "true {0}" } }\njobs:\n', /^defaults/],
  ['ci: a job that CI OK does not need', 'jobs:\n', 'jobs:\n  other:\n    runs-on: ubuntu-24.04\n    steps: []\n', /^CI OK does not need the job other$/],
]);

const scripts = readFileSync('package.json', 'utf8');
assert.deepEqual(mistakesInScripts(scripts), []);
refuse(scripts, mistakesInScripts, [
  ['package.json: a failure that is lost', '&& npm run lint &&', '; npm run lint ;', /^scripts\.verify: /],
  ...['sources', 'check', 'lint', 'build', 'test'].map(name => /** @type {Copy} */ ([
    `package.json: ${name} does nothing`, `${JSON.stringify(name)}: ${JSON.stringify(ownValue(reviewedScripts, name))}`, `"${name}": "true"`, new RegExp(`^scripts\\.${name}: "true"$`),
  ])),
  ...['preverify', 'postverify'].map(name => /** @type {Copy} */ ([`package.json: ${name}`, '"scripts": {', `"scripts": { "${name}": "true",`, new RegExp(`^scripts\\.${name}: "true"$`)])),
]);

// The first step, as the shell of a runner runs it.
const [site, other] = ['owner/site', 'owner/project'];
const output = join(mkdtempSync(join(tmpdir(), 'section-call-')), 'output');
/** What the step says and hands to the checkout. @param {Record<string, string>} env */
function decide(env) {
  writeFileSync(output, '');
  const { status, stdout } = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', reviewed.jobs.section.steps[0].run ?? ''],
    { env: { PATH: process.env.PATH, LC_ALL: 'C', SITE: site, GITHUB_OUTPUT: output, ...env }, encoding: 'utf8' });
  return { status, stdout, ref: readFileSync(output, 'utf8') };
}
/** What a runner reads as a command, at the start of a line or, in the older form, anywhere in it. With a character
 * such as é or a tab, the quoting of the shell (%q) would leave the older form as it is. */
const runnerCommands = ['::error::x', 'x\n::set-output name=ref::x', '##[group]x', 'é##[stop-commands]abcdefgh', '\t##[error]forged%0A::error::x', 'x\u0001##[endgroup]'];
const [ownRef, ownCommit, anyCommit] = ['refs/pull/7/merge', 'b'.repeat(40), 'c0'.repeat(20)];
/** @type {[event: string, pinned: string, caller: string, status: number][]} */
const calls = [
  ...['pull_request', 'push', 'schedule', 'workflow_dispatch'].map(name => /** @type {[string, string, string, number]} */ ([name, 'false', other, 0])),
  ...['pull_request_target', 'workflow_run', 'issue_comment', '', 'pull_request $(exit 0)'].map(name => /** @type {[string, string, string, number]} */ ([name, 'false', other, 1])),
  ['pull_request', 'true', site, 0], ['pull_request', 'false', site, 0],
  ['pull_request', 'true', other, 1], ['pull_request', '', other, 1], ['pull_request', 'true', '', 1], ['pull_request_target', 'true', site, 1],
];
for (const [EVENT, PINNED, CALLER, expected] of calls) {
  const { status, stdout, ref } = decide({ EVENT, PINNED, CALLER, REF: '', OWN_REF: ownRef, OWN_COMMIT: ownCommit });
  assert.equal(status, expected, `${EVENT} ${PINNED} ${CALLER}`);
  assert.equal(stdout.split('\n').length, status + 1, 'A refusal says why, in one line');
  assert.equal(ref, status ? '' : 'ref=\n', 'Without a ref, the checkout takes the commit of the event');
}

/** The ref of a call, and what the checkout gets for it. Without the last one, the call is refused.
 * @type {[event: string, ref: string, chosen?: string][]} */
const refs = [
  // What the event has itself is right for every event.
  ...['pull_request', 'push', 'schedule', 'workflow_dispatch'].flatMap(name => /** @type {[string, string, string][]} */ ([[name, ownRef, ''], [name, ownCommit, ownCommit]])),
  // A pull request and a push cannot name something else.
  ...['pull_request', 'push'].flatMap(name => ['main', anyCommit, 'refs/pull/8/merge', '$(exit 0)', ...runnerCommands].map(ref => /** @type {[string, string]} */ ([name, ref]))),
  ...['schedule', 'workflow_dispatch'].flatMap(name => /** @type {[string, string, string?][]} */ ([
    ...['development', 'main', 'site/v0.14.0', 'a_b-c/D.1'].map(ref => [name, ref, `refs/heads/${ref}`]),
    [name, anyCommit, anyCommit],
    // A short commit and a tag have the form of a branch. Then the checkout looks for that branch and finds none.
    [name, 'c0c0c0c', 'refs/heads/c0c0c0c'], [name, 'v0.14.0', 'refs/heads/v0.14.0'],
    // Only 40 characters of 0-9 and a-f are a commit.
    ...['C0'.repeat(20), 'c'.repeat(39), 'c'.repeat(41)].map(ref => [name, ref, `refs/heads/${ref}`]),
    // The full name of a ref, a pull request, and what Git reads in another way than as a name.
    ...['refs/heads/main', 'refs/tags/v0.14.0', 'refs/pull/8/merge', 'main~1', 'main^', 'main:x', '@', 'main@{1}', '+main', '*', 'ma?n'].map(ref => [name, ref]),
    // What Git refuses as the name of a branch.
    ...['-main', '--upload-pack=x', '/main', 'main/', 'a//b', 'a..b', '../x', '.x', 'a/.b', 'main.', 'a\\b'].map(ref => [name, ref]),
    // What a shell, or the file with the outputs of a step, would read as more than one value.
    ...['main x', ' main', 'main ', '$(exit 0)', '`exit 0`', '$HOME', 'main;exit', 'main&&x', '"main"', "'main'", 'main\nref=x', 'main\n', '\nmain', `${anyCommit}\nmain`, 'main\r', 'main\tx'].map(ref => [name, ref]),
    // What a runner would read as a command, letters that look like others, and a long one.
    ...[...runnerCommands, '~'.repeat(5000), 'm\u0430in', '\ufeffmain', 'maïn'].map(ref => [name, ref]),
  ])),
];
for (const [EVENT, REF, chosen] of refs) {
  const { status, stdout, ref } = decide({ EVENT, PINNED: 'false', CALLER: other, REF, OWN_REF: ownRef, OWN_COMMIT: ownCommit });
  const at = `${EVENT} with the ref ${JSON.stringify(REF)}`;
  assert.equal(status, chosen === undefined ? 1 : 0, `${at}: ${stdout}`);
  assert.equal(ref, chosen === undefined ? '' : `ref=${chosen}\n`, at);
  if (chosen === undefined) assert.match(stdout, /^The (?:section of a \w+ is built from its own commit|input ref has to be the name of a branch)[ ,\w]*[ ,\w./?-]{0,120}\n$/, `${at}: a refusal says why, in one line and with no character that could make a command`);
}
assert.equal(decide({ EVENT: 'schedule', PINNED: 'true', CALLER: site, REF: 'main', OWN_REF: ownRef, OWN_COMMIT: ownCommit }).status, 1, 'pinned with a ref');
rmSync(dirname(output), { recursive: true });
console.log(`The first step of section.yml decided ${calls.length} calls and ${refs.length} refs`);
