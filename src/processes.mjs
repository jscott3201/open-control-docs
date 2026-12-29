// Every call of Git, and what the tools of a pinned checkout see of the caller's environment.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { stop } from './mistakes.mjs';

// Git sets variables such as GIT_DIR for a hook and for `rebase --exec`, and they win over the
// folder that a command runs in. None gets through, apart from those for the connection.
/** @returns {NodeJS.ProcessEnv} */
function gitEnvironment() {
  const kept = Object.entries(process.env).filter(([name]) => !/^GIT_(?!SSL_|HTTP_)/.test(name));
  return { ...Object.fromEntries(kept), GIT_NO_REPLACE_OBJECTS: '1' };
}

// A developer's own hooks and file monitor have no part in a build.
const settings = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false'];

/** What Git can say in one call, in bytes. The longest answer today is the list of the engine's files, with 442 kB.
 * Node's own limit is 1 MB, and its message names no command. */
export const mostOutput = 20_000_000;

/** What Git writes, to the last character. @param {string} cwd @param {string[]} args */
function answer(cwd, args) {
  try {
    return execFileSync('git', [...settings, ...args], { cwd, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe', maxBuffer: mostOutput });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOBUFS') throw error;
    const command = args.filter(arg => !/^--(?:git-dir|work-tree)=/.test(arg)).join(' ');
    return stop([`git ${command}: the answer has more than ${mostOutput} bytes, in ${cwd}`]);
  }
}

/** Git without a repository, for `init` and `ls-remote`. @param {string} cwd @param {...string} args */
export const gitOutside = (cwd, ...args) => answer(cwd, args).trimEnd();

/** @param {string} root */
const inside = root => [`--git-dir=${resolve(root, '.git')}`, `--work-tree=${resolve(root)}`];

/** Git in the repository at `root`, and in no other: it does not search the folders above.
 * @param {string} root @param {...string} args */
export const git = (root, ...args) => gitOutside(root, ...inside(root), ...args);

/** A file as it is in a commit, with the end of its last line. @param {string} root @param {string} object */
export const gitFile = (root, object) => answer(root, [...inside(root), 'cat-file', 'blob', object]);

// Python, Cargo and rustdoc run code of the pinned project. They get what they need to find their
// tools and the network, and nothing else: no token, and no flag that changes what they build. A
// machine that needs another name fails here, and cannot build something else unnoticed.
const passed = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM',
  'CARGO_HOME', 'RUSTUP_HOME', 'RUSTUP_DIST_SERVER', 'RUSTUP_UPDATE_ROOT',
  'CARGO_BUILD_JOBS', 'CARGO_INCREMENTAL', 'CARGO_TERM_COLOR', 'CARGO_NET_OFFLINE',
  'CARGO_NET_GIT_FETCH_WITH_CLI', 'CARGO_HTTP_CAINFO',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
  'SSL_CERT_FILE', 'SSL_CERT_DIR',
  'LD_LIBRARY_PATH', // the Python of GitHub's setup-python needs it on Linux
  'DEVELOPER_DIR', 'SDKROOT', // the linker on a Mac
]);

/** @param {NodeJS.ProcessEnv} [env] @returns {NodeJS.ProcessEnv} */
export function toolEnvironment(env = process.env) {
  const kept = Object.entries(env).filter(([name]) => passed.has(name));
  return { ...Object.fromEntries(kept), GIT_NO_REPLACE_OBJECTS: '1', PYTHONDONTWRITEBYTECODE: '1' };
}
