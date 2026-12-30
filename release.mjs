// Packs the built site into the file of a documentation release, and restores a site from such a file.
// docs/releases.md says when each of them is used.
//
//   node release.mjs pack v1 <new folder>              the file, its checksum and the notes, from dist/
//   node release.mjs fetch v1 <new folder>             the file of a published release, from GitHub
//   node release.mjs restore v1 <file> <new folder>    the site, from the file alone
//   node release.mjs compare v1 <restored folder>      the site and the tag of the release, which name one commit
//   node release.mjs protection                        can another branch than main deploy to GitHub Pages?
//
// All but `pack` use only what comes with Node, so they need no installed package, and nothing is built.
// Each command writes into a new folder beside the one that it is given, and gives it that name at the
// end. After a refusal there is no folder.
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, existsSync, fstatSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { mostBytes, readArchive, siteFolder, writeArchive } from './src/archive.mjs';
import { ensure, stop } from './src/mistakes.mjs';

const repository = 'jscott3201/open-control-docs';
/** One file for each release, `v1.sha256`, in the form of `sha256sum`. They are in this repository and not only in the
 * release, so that whoever could replace the file of a release cannot replace what it is compared with. */
const recorded = join(import.meta.dirname, 'releases');

/** @param {string} release */
const fileOf = release => `open-control-docs-${release}.tar`;

/** @param {string} release @param {string} checksums The folder with them. */
function checksumOf(release, checksums) {
  ensure(/^v[1-9]\d{0,5}$/.test(release), `"${release}" is no documentation release. It has the form v1`);
  const file = join(checksums, `${release}.sha256`);
  ensure(existsSync(file), `This repository has no checksum for ${release}, in releases/${release}.sha256`);
  ensure(statSync(file).size <= 200, `releases/${release}.sha256 has more than one line`);
  const [, sha256, name] = /^([0-9a-f]{64}) {2}(\S+)\n$/.exec(readFileSync(file, 'utf8')) ?? [];
  ensure(name === fileOf(release), `releases/${release}.sha256 has to be one line: the checksum, two spaces and ${fileOf(release)}`);
  return sha256;
}

/** @param {number} file An open one, which stays open. */
async function sha256Of(file) {
  const hash = createHash('sha256');
  for await (const part of createReadStream('', { fd: file, start: 0, autoClose: false })) hash.update(part);
  return hash.digest('hex');
}

/** @template T @param {string} file @param {(opened: number) => Promise<T>} work @returns {Promise<T>} */
async function reading(file, work) {
  const opened = openSync(file, 'r');
  try {
    return await work(opened);
  } finally {
    closeSync(opened);
  }
}

/** Do the work in a new folder, which gets its name only if nothing fails.
 * @template T @param {string} folder @param {(scratch: string) => T | Promise<T>} work @returns {Promise<T>} */
async function intoNew(folder, work) {
  const target = resolve(folder);
  ensure(!existsSync(target), `${folder} is there already. Name a new folder`);
  ensure(existsSync(dirname(target)), `The folder for ${folder} is not there`);
  const scratch = mkdtempSync(`${target}-`);
  try {
    const result = await work(scratch);
    renameSync(scratch, target);
    return result;
  } catch (error) {
    rmSync(scratch, { recursive: true, force: true });
    throw error;
  }
}

/** What the entries of a build.json that are read here have to be, if they are there. */
const kinds = { documentation: 'string', trial: 'boolean', alone: 'string', builder: 'string' };

/** What a site says about its build, whichever build it is from. @param {string} site @returns {{ build: any }} */
export function recordOf(site) {
  const file = join(site, 'build.json');
  ensure(existsSync(file), 'The site has no build.json');
  ensure(statSync(file).size <= 100_000, 'build.json has more than 100000 bytes');
  /** @type {any} */
  let record;
  try {
    record = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    stop(['build.json is no JSON']);
  }
  const build = record?.build;
  ensure(typeof build === 'object' && build !== null && !Array.isArray(build), 'build.json does not say what the site was built from');
  for (const [name, kind] of Object.entries(kinds)) ensure([kind, 'undefined'].includes(typeof build[name]), `build.json: "${name}" has to be a ${kind}`);
  return record;
}

/** The record of a site, if it was built as this release. @param {string} site @param {string} release */
function builtAs(site, release) {
  const { build } = recordOf(site);
  // These two first: no number can make a release of such a site, so nobody is told to give it one.
  ensure(!build.trial, 'The site is from a trial');
  ensure(!build.alone, 'The site is from a pull request');
  ensure(build.documentation !== undefined, `The site names no documentation release. Build it with DOCS_RELEASE=${release}`);
  ensure(build.documentation === release, `The site is that of the documentation release ${build.documentation}, not ${release}`);
  return build;
}

/** What the release says about itself. A restored site says the same in its build.json.
 * @param {string} release @param {any} build @param {string} sha256 @param {number} files */
const notes = (release, build, sha256, files) => `Documentation release ${release} of Open Control Docs, built from these commits. The restored site has the same ones in \`build.json\`.

| Project | Release | Commit of the release, \`revision\` | Commit of corrected texts, \`texts\` |
| -- | -- | -- | -- |
${Object.entries(build.pins).map(([name, { tag, commit, texts }]) => `| ${name} | ${tag} | \`${commit}\` | ${texts ? `\`${texts}\`` : 'none'} |`).join('\n')}

The site around them: \`${build.builder}\` of this repository.

\`${fileOf(release)}\` holds the whole site, with ${files} files. SHA-256: \`${sha256}\`

[How to check and restore it](https://github.com/${repository}/blob/main/docs/releases.md#restore-a-site)
`;

/** Pack a site that is built here, once it is the one that its build.json describes.
 * @param {string} release @param {string} folder @param {string} [site] */
export async function pack(release, folder, site = 'dist') {
  builtAs(site, release);
  const { requireEveryFile, sources } = await import('./src/sources.mjs');
  for (const root of ['.', ...sources.map(source => source.root)]) if (existsSync(root)) requireEveryFile(root);
  // The pages, the commits and the tools have to be those that build.json names. src/identity.mjs reads the variable.
  process.env.DOCS_RELEASE = release;
  (await import('./rustdoc.mjs')).verifyBuild(site);
  return writeRelease(release, folder, site);
}

/** Pack a site, and write its checksum and the notes of the release beside it. Whether the site is the one that its
 * build.json describes, only pack() checks. @param {string} release @param {string} folder @param {string} site */
export async function writeRelease(release, folder, site) {
  const build = builtAs(site, release);
  return intoNew(folder, async scratch => {
    const file = join(scratch, fileOf(release));
    const files = writeArchive(site, file);
    const sha256 = await reading(file, sha256Of);
    writeFileSync(`${file}.sha256`, `${sha256}  ${fileOf(release)}\n`);
    writeFileSync(join(scratch, 'notes.md'), notes(release, build, sha256, files));
    return { sha256, files };
  });
}

/** Check a file, and unpack its site into `open-control-docs/` in a new folder.
 * @param {string} release @param {string} file @param {string} folder @param {string} [checksums] */
export async function restore(release, file, folder, checksums = recorded) {
  const expected = checksumOf(release, checksums);
  ensure(existsSync(file) && statSync(file).isFile(), `${file} is no file`);
  return reading(file, async opened => {
    const { size } = fstatSync(opened);
    ensure(size <= mostBytes, `${basename(file)} has ${size} bytes. At most ${mostBytes} are possible`);
    const found = await sha256Of(opened);
    ensure(found === expected, `${basename(file)} is not the file of ${release}: its checksum is ${found}, and ${expected} in this repository`);
    return intoNew(folder, scratch => {
      const files = readArchive(opened, scratch);
      builtAs(join(scratch, siteFolder), release);
      return files;
    });
  });
}

/** @typedef {{ api?: string, web?: string, token?: string }} From Where GitHub is. A test has one of its own. */

/** What GitHub knows about this repository, or nothing if it has none or shows none. A token that can only read is
 * enough. @param {string} path @param {string} what For a message. @param {From} from @returns {Promise<any>} */
async function ask(path, what, { api = 'https://api.github.com', token }) {
  const answer = await fetch(`${api}/repos/${repository}/${path}`, {
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...token && { authorization: `Bearer ${token}` } },
    // An answer from another address is none about this repository.
    redirect: 'manual', signal: AbortSignal.timeout(60_000),
  });
  if (answer.status === 404) return;
  ensure(answer.ok, `GitHub answered ${answer.status} for ${what}`);
  return answer.json();
}

/** Download the file of a published release. GitHub's answer decides whether it is one. The file is not checked here,
 * apart from its size: `restore` does that. @param {string} release @param {string} folder
 * @param {From & { checksums?: string }} [from] */
export async function fetchRelease(release, folder, { checksums = recorded, ...from } = {}) {
  checksumOf(release, checksums);
  const found = await ask(`releases/tags/${release}`, `the release ${release}`, from);
  // With the right to read, GitHub shows no draft: then it answers as for a name that nobody used.
  ensure(found, `GitHub has no published release ${release} in ${repository}. A draft is not published`);
  ensure(found.tag_name === release, `GitHub answered with another release than ${release}`);
  ensure(found.draft === false, `${release} is a draft and not published`);
  ensure(found.prerelease === false, `${release} is a prerelease, and a documentation release is none`);
  ensure(found.immutable === true, `${release} is not immutable, so its file could be replaced`);
  const name = fileOf(release);
  const size = found.assets?.find((/** @type {any} */ asset) => asset.name === name && asset.state === 'uploaded')?.size;
  ensure(size !== undefined, `The release ${release} has no file ${name}`);
  ensure(size <= mostBytes, `${name} has ${size} bytes. At most ${mostBytes} are possible`);
  await intoNew(folder, async scratch => {
    // This address is public and needs no token.
    const { ok, status, body } = await fetch(`${from.web ?? 'https://github.com'}/${repository}/releases/download/${release}/${name}`, { signal: AbortSignal.timeout(600_000) });
    ensure(ok && body, `GitHub answered ${status} for ${name}`);
    const target = await open(join(scratch, name), 'wx');
    try {
      let done = 0;
      for await (const part of body) {
        done += part.length;
        ensure(done <= size, `${name} is larger than the ${size} bytes that GitHub names`);
        await target.writeFile(part);
      }
      ensure(done === size, `${name} ended after ${done} of ${size} bytes`);
    } finally {
      await target.close();
    }
  });
  return size;
}

/** Was the restored site built from the commit that the tag of its release names?
 * @param {string} release @param {string} folder The one that `restore` made. @param {From} [from] */
export async function compare(release, folder, from = {}) {
  const { builder } = builtAs(join(folder, siteFolder), release);
  const found = await ask(`git/ref/tags/${release}`, `the tag ${release}`, from);
  ensure(found, `GitHub has no tag ${release}`);
  const { type, sha } = found.object;
  ensure(type === 'commit' && sha === builder, `The tag ${release} names the ${type} ${sha}, and the site was built from the commit ${builder}`);
  return sha;
}

const byHand = 'An administrator sets that by hand, as docs/releases.md says';

/** Refuse if another branch than main could deploy to GitHub Pages, with a publish.yml of its own.
 * @param {From} [from] */
export async function requireProtection(from = {}) {
  const what = 'the environment github-pages';
  const found = await ask('environments/github-pages', what, from);
  ensure(found, `There is no environment github-pages. ${byHand}`);
  ensure(found.deployment_branch_policy?.custom_branch_policies === true, `Any branch, or any protected one, can deploy to GitHub Pages. ${byHand}`);
  const rules = await ask('environments/github-pages/deployment-branch-policies', what, from);
  const names = rules?.branch_policies?.map((/** @type {any} */ { type, name }) => `${type} ${name}`) ?? [];
  ensure(rules?.total_count === 1 && names[0] === 'branch main', `Not only main can deploy to GitHub Pages, but: ${names.join(', ') || 'nothing'}. ${byHand}`);
}

/** What the command line knows. A test runs these too: a command that no longer asks would say that all is well.
 * @type {Record<string, { form: string, run: (...args: string[]) => Promise<void> }>} */
export const commands = {
  pack: {
    form: '<release> <new folder>',
    async run(release, folder) {
      const { sha256, files } = await pack(release, folder);
      console.log(`Packed ${files} files into ${join(folder, fileOf(release))}, SHA-256 ${sha256}`);
    },
  },
  fetch: {
    form: '<release> <new folder>',
    async run(release, folder) {
      const size = await fetchRelease(release, folder, { token: process.env.GITHUB_TOKEN });
      console.log(`Downloaded ${size} bytes into ${join(folder, fileOf(release))}. They are not checked yet`);
    },
  },
  restore: {
    form: '<release> <file> <new folder>',
    async run(release, file, folder) {
      const files = await restore(release, file, folder);
      console.log(`Restored the site of ${release}, ${files} files, into ${join(folder, siteFolder)}`);
      console.log(`To read it: python3 -m http.server --bind 127.0.0.1 --directory ${relative('.', folder) || '.'}, then open http://localhost:8000/${siteFolder}`);
    },
  },
  compare: {
    form: '<release> <restored folder>',
    async run(release, folder) {
      console.log(`The site and the tag ${release} name the commit ${await compare(release, folder, { token: process.env.GITHUB_TOKEN })}`);
    },
  },
  protection: {
    form: '',
    async run() {
      await requireProtection({ token: process.env.GITHUB_TOKEN });
      console.log('Only main can deploy to GitHub Pages');
    },
  },
};

if (import.meta.main) {
  const [name, ...args] = process.argv.slice(2);
  try {
    const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
    if (!command || args.length !== command.form.split('<').length - 1) {
      stop(Object.entries(commands).map(([known, { form }]) => `node release.mjs ${known} ${form}`.trimEnd()), 'Usage:');
    }
    await command.run(...args);
  } catch (error) {
    // A stack would hide the one line that matters.
    console.error(/** @type {Error} */ (error).message);
    process.exitCode = 1;
  }
}
