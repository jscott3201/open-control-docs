// Builds and tests the section of one project from the commit that its checkout is at, as the check of a pull
// request does: .github/workflows/section.yml runs this file too, so both give the same result.
//
//   node section.mjs engine ../open-control-engine          with the files of this repository that the project names
//   node section.mjs engine ../open-control-engine --here   with those that stand beside this file
//
// The first form reads which commit the project's own workflow calls, and runs the second one there. So the
// arguments stay as they are: this file starts older and newer versions of itself.
// The second form uses only what comes with Node, because it installs the packages of this repository itself. The
// first one reads YAML, so it needs them in this clone.
//
// Everything in the checkout can come from a pull request, the workflow file too. It is data here: a value
// that has not the one form that it can have is refused, with a message that names it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { ensure, stop } from './src/mistakes.mjs';
import { git, gitFile, gitOutside } from './src/processes.mjs';
import { readYaml } from './src/yaml.mjs';

const here = import.meta.dirname;
/** The projects with a section on the site. */
const sections = ['engine'];
const site = 'jscott3201/open-control-docs';
const called = `${site}/.github/workflows/section.yml`;
const workflows = '.github/workflows/';
/** What is read of a project's workflows: how many files, and the bytes of one and of all together. The engine has
 * 10 files with 162 kB, and the largest has 68 kB. */
const limits = { files: 100, bytes: 200_000, together: 500_000 };

/** What is not yet in a commit, or not in the project: both would give another result than the pull request.
 * @param {string} folder */
export function requireCheckout(folder) {
  ensure(existsSync(join(folder, '.git')), `${folder} is not the root of a Git checkout`);
  const changes = git(folder, 'status', '--porcelain=v1', '--untracked-files=all').split('\n').filter(Boolean);
  if (changes.length) {
    stop([...changes.slice(0, 20), ...changes.length > 20 ? [`and ${changes.length - 20} more`] : []],
      `The section is built from a commit, as in a pull request. Commit these changes first:`);
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A condition without the marks around it and without what stands in quotation marks. @param {unknown} condition */
const bare = condition => String(condition ?? '').replace(/^\s*\$\{\{([^]*)\}\}\s*$/, '$1').trim().replace(/'(?:[^']|'')*'/g, "''");

/** Is a condition the same for every run, and not simply true? It is if it names no value and no function. One that
 * names some and is false in every run all the same, such as `false && always()`, is not seen here.
 * @param {unknown} condition */
function neverChanges(condition) {
  const text = bare(condition);
  const names = text.match(/[a-z_][\w-]*/gi) ?? [];
  return text !== 'true' && names.every(name => /^(?:true|false|null|nan|infinity|e\d*|x[\da-f]*)$/i.test(name));
}

/** The calls of section.yml in one workflow, each with its commit. Only a job can call a workflow, so the same words
 * in a command or in a comment are none. @param {string} path @param {string} text @returns {{ at: string, commit: string }[]} */
function callsIn(path, text) {
  const workflow = readYaml(text, path);
  const jobs = isRecord(workflow) && isRecord(workflow.jobs) ? workflow.jobs : {};
  // GitHub compares the names in `needs` in any case.
  const named = new Map(Object.entries(jobs).map(([name, job]) => [name.toLowerCase(), job]));
  /** Is the condition of a job, or of one that it waits for, the same for every run? @param {Record<string, unknown>} call */
  const fixed = call => {
    // With one of these, a job also runs after one that was left out. That counts for the call alone: without it,
    // GitHub leaves the call out for any job before it that was left out, also if one between them ran.
    const alone = /\b(?:always|cancelled|failure)\s*\(/i.test(bare(call.if));
    /** @type {Set<unknown>} */
    const waiting = new Set([call]);
    for (const job of waiting) {
      if (!isRecord(job)) continue;
      if (Object.hasOwn(job, 'if') && neverChanges(job.if)) return true;
      if (!alone) for (const needed of [job.needs ?? []].flat()) waiting.add(named.get(String(needed).toLowerCase()));
    }
    return false;
  };
  return Object.entries(jobs).flatMap(([name, job]) => {
    // GitHub reads the name of a repository in any case.
    if (!isRecord(job) || typeof job.uses !== 'string' || !job.uses.toLowerCase().includes(called)) return [];
    const at = `${path}: the job ${name}`;
    const [address, commit = ''] = job.uses.split('@', 2);
    ensure(address === called && /^[0-9a-f]{40}$/.test(commit) && job.uses === `${address}@${commit}`,
      `${at} has to call ${called}@ with a full commit of 40 characters, not "${job.uses}"`);
    ensure(!fixed(job), `${at} has a condition that is the same for every run, or needs a job with one, so nothing may ever test the texts`);
    // GitHub reads the names of inputs in any case too.
    const inputs = new Map(Object.entries(isRecord(job.with) ? job.with : {}).map(([key, value]) => [key.toLowerCase(), value]));
    for (const key of inputs.keys()) ensure(/^[\w-]+$/.test(key), `${at} has an input whose name is no plain word: "${key}"`);
    ensure([undefined, false].includes(/** @type {any} */ (inputs.get('pinned'))), `${at} sets the input pinned, so its check would not read the texts of the project. Take it out`);
    return [{ at, commit }];
  });
}

/** The commit of this repository that the workflow of a project calls. @param {string} folder */
export function calledCommit(folder) {
  const files = git(folder, 'ls-tree', '-z', '-l', 'HEAD', '--', workflows).split('\0').filter(Boolean).flatMap(entry => {
    const [, mode, kind, object, size, path] = entry.match(/^(\d+) (\w+) ([0-9a-f]+) +(\d+|-)\t(.*)$/s) ?? stop([`Git gave an entry of another form: ${entry}`]);
    if (kind !== 'blob' || !/\.ya?ml$/.test(path)) return [];
    ensure(mode !== '120000', `${path} has to be a file, not a link`);
    return [{ object, size: Number(size), path }];
  });
  ensure(files.length <= limits.files, `${workflows} has ${files.length} workflow files. At most ${limits.files} are possible`);
  let together = 0;
  for (const { size, path } of files) {
    ensure(size <= limits.bytes, `${path} has ${size} bytes. At most ${limits.bytes} are possible`);
    together += size;
    ensure(together <= limits.together, `${path}: with this file, the workflows have ${together} bytes together. At most ${limits.together} are possible`);
  }
  const calls = files.flatMap(({ object, path }) => callsIn(path, gitFile(folder, object)));
  const [first] = calls;
  ensure(first, `No job of a workflow in ${workflows} calls ${called}`);
  const other = calls.find(({ commit }) => commit !== first.commit);
  ensure(!other, `The workflows call ${called} at more than one commit: ${first.commit} (${first.at}), ${other?.commit} (${other?.at})`);
  return first.commit;
}

/** Does Git say yes? @param {string} root @param {string[]} args */
function says(root, ...args) {
  try {
    git(root, ...args);
    return true;
  } catch {
    return false;
  }
}

/** A checkout of one commit in a folder of its own. What Git ignores there stays from one run to the next, such
 * as what Cargo has built. @param {string} root @param {string} from @param {string} commit */
export function checkout(root, from, commit) {
  if (!existsSync(join(root, '.git'))) {
    mkdirSync(root, { recursive: true });
    gitOutside(root, 'init', '--quiet', '--template=', '--initial-branch=unused');
  }
  if (!says(root, 'cat-file', '-e', `${commit}^{commit}`)) git(root, 'fetch', '--quiet', '--depth=1', '--no-tags', from, commit);
  // Git refuses this step if it would overwrite a changed file.
  git(root, 'checkout', '--quiet', '--detach', commit);
}

/** The files of this repository at a commit that a project names. GitHub hands out a commit of a fork under the
 * name of this repository too, and this machine would run it. So it has to be in the history of `main`, or in
 * that of the clone that runs this, for a change of the site that is not merged yet.
 * @param {string} commit @param {string} [address] @param {string} [own] */
export function fetchSite(commit, address = `https://github.com/${site}`, own = here) {
  const root = join(own, 'sources/open-control-docs', commit);
  if (says(own, 'merge-base', '--is-ancestor', commit, 'HEAD')) {
    checkout(root, own, commit);
    return root;
  }
  const history = join(own, 'sources/open-control-docs/main');
  if (!existsSync(join(history, '.git'))) {
    mkdirSync(history, { recursive: true });
    gitOutside(history, 'init', '--quiet', '--template=', '--initial-branch=unused');
  }
  git(history, 'fetch', '--quiet', '--no-tags', address, '+refs/heads/main:refs/heads/main');
  ensure(says(history, 'merge-base', '--is-ancestor', commit, 'refs/heads/main'),
    `The commit ${commit} is not on the branch main of ${site}. If it is on another branch, check that out in ${own} first`);
  checkout(root, history, commit);
  return root;
}

/** The caller's environment without what changes a build of the site. @param {NodeJS.ProcessEnv} env */
export const plainEnvironment = env => Object.fromEntries(Object.entries(env).filter(([name]) => !/^(?:DOCS|CHECK)_/.test(name)));

/** Run one step here and wait for it. If it fails, its own output says why. @param {string} name @param {NodeJS.ProcessEnv} env @param {string} tool @param {...string} args */
function step(name, env, tool, ...args) {
  console.log(`\n== ${name}: ${[basename(tool), ...args].join(' ')}`);
  const start = performance.now();
  const { status, signal, error } = spawnSync(tool, args, { cwd: here, env, stdio: 'inherit' });
  if (error) throw error;
  const seconds = Math.round((performance.now() - start) / 1000);
  if (status !== 0) stop([`${name} failed after ${seconds} s${signal ? ` (${signal})` : ''}. The reason stands above`]);
  return `${name} ${seconds} s`;
}

/** @param {string} project @param {string} folder @param {string} commit */
function buildHere(project, folder, commit) {
  const root = join(here, 'sources/pull-request', project);
  // The commit comes from the checkout, not from GitHub, which does not have one that is not pushed.
  checkout(root, folder, commit);
  const variable = `DOCS_SECTION_${project.toUpperCase()}`;
  const env = {
    ...plainEnvironment(process.env), [variable]: commit, CHECK_LITERALS: '1',
    // The browsers of all projects on a machine share one folder, and Playwright would delete there what it finds unused.
    PLAYWRIGHT_SKIP_BROWSER_GC: '1',
    ASTRO_TELEMETRY_DISABLED: '1', CARGO_INCREMENTAL: '0', CARGO_TERM_COLOR: 'never',
  };
  const start = performance.now();
  const times = [
    step('Packages', env, 'npm', 'ci', '--no-fund', '--no-audit'),
    // On a runner of GitHub, the libraries that the browser needs come with it. On your machine, that is yours to do.
    step('Browser', env, join(here, 'node_modules/.bin/playwright'), 'install', ...process.env.GITHUB_ACTIONS ? ['--with-deps'] : [], 'chromium'),
    step('Build', env, 'npm', 'run', 'build'),
    step('Tests', env, process.execPath, 'tests/alone.mjs'),
  ];
  console.log(`\nThe section ${project} of ${commit} is built and passes, with the site of ${git(here, 'rev-parse', 'HEAD')}.`);
  console.log(`${times.join(', ')}, together ${Math.round((performance.now() - start) / 1000)} s`);
  if (!process.env.CI) console.log(`To read it: ${variable}=${commit} npm --prefix ${here} run preview`);
}

/** @param {string[]} args */
function main(args) {
  const [project, path, mode, ...others] = args;
  if (!path || others.length || mode !== undefined && mode !== '--here') stop(['node section.mjs <project> <folder of its checkout> [--here]'], 'Usage:');
  ensure(sections.includes(project), `The site has no section "${project}". It has: ${sections.join(', ')}`);
  const folder = resolve(path);
  requireCheckout(folder);
  const commit = git(folder, 'rev-parse', '--verify', 'HEAD^{commit}');
  if (mode) return buildHere(project, folder, commit);
  const root = fetchSite(calledCommit(folder));
  console.log(`The project calls the site at ${relative(here, root)}`);
  const { status, error } = spawnSync(process.execPath, [join(root, 'section.mjs'), project, folder, '--here'], { cwd: root, stdio: 'inherit' });
  if (error) throw error;
  process.exitCode = status ?? 1;
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    // A stack would hide the one line that matters.
    console.error(`\n${/** @type {Error} */ (error).message}`);
    process.exitCode = 1;
  }
}
