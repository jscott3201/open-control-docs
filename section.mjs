// Builds and tests the section of one project from the commit that its checkout is at, as the check of a pull
// request does: .github/workflows/section.yml runs this file too, so both give the same result.
//
//   node section.mjs engine ../open-control-engine          with the files of this repository that the project names
//   node section.mjs engine ../open-control-engine --here   with those that stand beside this file
//
// The first form reads which commit the project's own workflow calls, and runs the second one there. So the
// arguments stay as they are: this file starts older and newer versions of itself.
// It uses only what comes with Node, because it installs the packages of this repository itself.
//
// Everything in the checkout can come from a pull request, the workflow file too. It is data here: a value
// that has not the one form that it can have is refused, with a message that names it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { ensure, stop } from './src/mistakes.mjs';
import { git, gitOutside } from './src/processes.mjs';

const here = import.meta.dirname;
/** The projects with a section on the site. */
const sections = ['engine'];
const site = 'jscott3201/open-control-docs';
const called = `${site}/.github/workflows/section.yml`;
const workflows = '.github/workflows/';
/** What is read of a project's workflows. It has under 20 files with under 100 kB each. */
const limits = { files: 100, bytes: 1_000_000 };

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

/** The commit of this repository that the workflow of a project calls. @param {string} folder */
export function calledCommit(folder) {
  const files = git(folder, 'ls-tree', '-z', '-l', 'HEAD', '--', workflows).split('\0').filter(Boolean).flatMap(entry => {
    const [, mode, kind, object, size, path] = entry.match(/^(\d+) (\w+) ([0-9a-f]+) +(\d+|-)\t(.*)$/s) ?? stop([`Git gave an entry of another form: ${entry}`]);
    if (kind !== 'blob' || !/\.ya?ml$/.test(path)) return [];
    ensure(mode !== '120000', `${path} has to be a file, not a link`);
    return [{ object, size: Number(size), path }];
  });
  ensure(files.length <= limits.files, `${workflows} has ${files.length} workflow files. At most ${limits.files} are possible`);
  /** Each commit with the first place that names it. @type {Map<string, string>} */
  const commits = new Map();
  for (const { object, size, path } of files) {
    ensure(size <= limits.bytes, `${path} has ${size} bytes. At most ${limits.bytes} are possible`);
    git(folder, 'cat-file', 'blob', object).split(/\r?\n/).forEach((line, i) => {
      // GitHub reads the name of a repository in any case.
      if (/^\s*#/.test(line) || !line.toLowerCase().includes(called)) return;
      const [, name, commit] = line.match(/^\s*uses: +([^\s@]+)@([0-9a-f]{40})(?: +#.*)?$/) ?? [];
      ensure(name === called, `${path}:${i + 1}: this has to be "uses: ${called}@" with a full commit of 40 characters, not "${line.trim()}"`);
      if (!commits.has(commit)) commits.set(commit, `${path}:${i + 1}`);
    });
  }
  ensure(commits.size, `No workflow in ${workflows} calls ${called}`);
  ensure(commits.size === 1, `The workflows call ${called} at more than one commit: ${[...commits].slice(0, 5).map(([commit, at]) => `${commit} (${at})`).join(', ')}`);
  return [...commits.keys()][0];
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
  console.log(`\n== ${name}: ${[relative(here, tool) || tool, ...args].join(' ')}`);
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
