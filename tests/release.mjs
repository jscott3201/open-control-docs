// The file of a documentation release: the same site gives the same bytes, a site comes back from the file alone,
// and every file or release that is not the right one is refused, with nothing left behind.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fetchRelease, pack, restore } from '../release.mjs';
import { verifyBuild } from '../rustdoc.mjs';
import { header, limits, listFile, mostBytes, siteFolder, writeArchive } from '../src/archive.mjs';
import { site } from '../src/guide.mjs';

const work = mkdtempSync(join(tmpdir(), 'release-'));
/** @param {string} name */
const at = name => join(work, name);
/** @param {string | Buffer} bytes */
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
/** Every path below a folder, with the content of the files. @param {string} folder */
const tree = folder => readdirSync(folder, { recursive: true, withFileTypes: true })
  .map(found => join(found.parentPath, found.name).slice(folder.length + 1) + (found.isFile() ? ` ${sha(readFileSync(join(found.parentPath, found.name)))}` : '')).sort();
/** @param {string} root @param {Record<string, string>} files */
function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(letter => letter.repeat(40));
/** @param {object} [patch] */
const record = patch => `${JSON.stringify({ build: { documentation: 'v1', builder: d, pins: { engine: { tag: 'v0.14.0', commit: a, texts: b }, library: { tag: 'v0.4.1', commit: c } }, ...patch } })}\n`;
const long = `engine/${'folder/'.repeat(14)}page.html`;
const pages = { 'build.json': record(), 'index.html': '<h1>Start</h1>', 'engine/empty.txt': '', 'engine/block.txt': 'x'.repeat(512), [long]: 'a long path' };
const name = 'open-control-docs-v1.tar';
const checksums = at('releases');
/** @param {string} sha256 */
const recordedAs = sha256 => write(checksums, { 'v1.sha256': `${sha256}  ${name}\n` });

/** What is refused leaves nothing behind, and nothing next to the folder either.
 * @param {string} title @param {() => unknown} action @param {RegExp} message */
async function refused(title, action, message) {
  const before = tree(work);
  await assert.rejects(async () => action(), error => {
    assert.match(/** @type {Error} */ (error).message, message, title);
    return true;
  }, `${title} was accepted`);
  assert.deepEqual(tree(work), before, `${title}: something was left behind`);
}

async function sameBytes() {
  assert.equal(`/${siteFolder}`, site, 'A plain server shows the site at its address only if the folder has its name');
  // Another place, another order, another time and other rights.
  write(at('one'), pages);
  write(at('other/checkout'), Object.fromEntries(Object.entries(pages).reverse()));
  const touched = spawnSync('sh', ['-c', 'chmod -R go= . && touch -t 200102030405 index.html && mkdir -p nothing'], { cwd: at('other/checkout') });
  assert.equal(touched.status, 0);
  const packed = await pack('v1', at('packed'), at('one'));
  await pack('v1', at('packed-again'), at('one'));
  await pack('v1', at('packed-elsewhere'), at('other/checkout'));
  assert.deepEqual(tree(at('packed-again')), tree(at('packed')));
  assert.deepEqual(tree(at('packed-elsewhere')), tree(at('packed')));
  // Also on another machine and with another Node. A change here changes the form of the file: the files of older
  // releases then no longer restore, so src/archive.mjs has to go on reading the form that they have.
  assert.equal(packed.sha256, 'f6def883cf6ba05c90e93e134a181ff7661aa3492efdec3960c43d74228057c1', 'The form of the file has changed');
  assert.equal(readFileSync(at(`packed/${name}.sha256`), 'utf8'), `${packed.sha256}  ${name}\n`);
  const notes = readFileSync(at('packed/notes.md'), 'utf8');
  for (const part of [`| engine | v0.14.0 | \`${a}\` | \`${b}\` |`, `| library | v0.4.1 | \`${c}\` | none |`, `\`${d}\` of this repository`, packed.sha256]) {
    assert(notes.includes(part), `The notes lack ${part}`);
  }
  recordedAs(packed.sha256);
  assert.equal(await restore('v1', at(`packed/${name}`), at('restored'), checksums), 5);
  assert.deepEqual(tree(at(`restored/${siteFolder.slice(0, -1)}`)), tree(at('one')));
  // Without this repository, the tool that every system has reads the file too.
  mkdirSync(at('by-tar'));
  assert.equal(spawnSync('tar', ['-xf', at(`packed/${name}`), '-C', at('by-tar')]).status, 0);
  assert.deepEqual(tree(at(`by-tar/${siteFolder.slice(0, -1)}`)), tree(at('one')));
  console.log(`Packed three times from two places: the same bytes, SHA-256 ${packed.sha256}`);
}

/** The whole site as it is built, from the file alone. */
function wholeSite() {
  cpSync('dist', at('copy'), { recursive: true });
  writeArchive('dist', at('site.tar'));
  writeArchive(at('copy'), at('copy.tar'));
  assert(readFileSync(at('site.tar')).equals(readFileSync(at('copy.tar'))), 'Two copies of the site give two files');
  // This process can write only below its own folder, and has no network and no other program. So it builds nothing.
  const code = `
    import { openSync, writeFileSync } from 'node:fs';
    import { spawnSync } from 'node:child_process';
    import { readArchive } from './src/archive.mjs';
    const refused = [() => fetch('http://127.0.0.1:8080/'), () => spawnSync('true'), () => writeFileSync('dist/other', '')];
    for (const action of refused) {
      let code;
      try { await action(); } catch (error) { code = error.code ?? error.cause?.code; }
      if (code !== 'ERR_ACCESS_DENIED') throw Error(action + ' was possible: ' + code);
    }
    console.log(readArchive(openSync(${JSON.stringify(at('site.tar'))}), ${JSON.stringify(at('whole'))}));`;
  mkdirSync(at('whole'));
  const { status, stdout, stderr } = spawnSync(process.execPath,
    ['--permission', '--allow-fs-read=*', `--allow-fs-write=${at('whole')}`, '--input-type=module', '--eval', code], { encoding: 'utf8' });
  assert.equal(status, 0, stderr);
  verifyBuild(at(`whole/${siteFolder}`));
  assert.deepEqual(tree(at(`whole/${siteFolder.slice(0, -1)}`)), tree(at('copy')));
  const { size } = statSync(at('site.tar'));
  console.log(`Restored the built site, ${stdout.trim()} files, from ${size} bytes: no network, no other program, and it is the site of build.json`);
  for (const path of ['copy', 'copy.tar', 'site.tar', 'whole']) rmSync(at(path), { recursive: true });
}

/** An entry with a header that header() would not write. @param {string} path @param {number} size @param {string} [kind] @param {string} [target] */
function forged(path, size, kind = '0', target = '') {
  const bytes = header('x', size);
  bytes.write(`${path}\0`, 0, 'latin1');
  bytes.write(kind, 156);
  bytes.write(target, 157);
  bytes.write(' '.repeat(8), 148);
  bytes.write(`${bytes.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return bytes;
}
/** @param {string | Buffer} text */
const filled = text => Buffer.concat([Buffer.from(text), Buffer.alloc((512 - Buffer.byteLength(text) % 512) % 512)]);
/** @param {string} path @param {string | Buffer} text */
const entry = (path, text) => Buffer.concat([header(path, Buffer.byteLength(text)), filled(text)]);
/** @param {string} path @param {string} text @param {number} [size] */
const line = (path, text, size = Buffer.byteLength(text)) => `${sha(text)} ${size} ${path}\n`;
const end = Buffer.alloc(1024);
const [build, start] = [`${siteFolder}build.json`, `${siteFolder}index.html`];
const good = { list: [line(build, record()), line(start, 'start')], entries: [entry(build, record()), entry(start, 'start')] };
/** @param {{ list?: string[], entries?: Buffer[], tail?: Buffer }} [parts] */
const archive = ({ list = good.list, entries = good.entries, tail = end } = {}) => Buffer.concat([entry(listFile, list.join('')), ...entries, tail]);

async function refusedFiles() {
  /** @param {string} path */
  const also = path => ({ list: [...good.list, line(path, 'x')], entries: [...good.entries, Buffer.concat([forged(path, 1), filled('x')])] });
  /** An entry that is no plain file, in the place of the start page. @param {string} kind @param {string} [target] */
  const instead = (kind, target) => archive({ entries: [good.entries[0], forged(start, 0, kind, target)] });
  const letters = /^"[^]+" is no path for a file of the site/;
  const changed = archive();
  changed.write('START', changed.lastIndexOf('start'));
  /** @type {[title: string, file: Buffer, message: RegExp][]} */
  const files = [
    ['a changed file', changed, /^open-control-docs\/index\.html has another checksum than in the list$/],
    ['a missing file', archive({ entries: good.entries.slice(0, 1) }), /^The list has files that are not there: open-control-docs\/index\.html$/],
    ['an extra file', archive({ entries: [...good.entries, entry(`${siteFolder}extra.html`, 'x')] }), /^open-control-docs\/extra\.html is not in the list of the file$/],
    ['a size that differs', archive({ list: [good.list[0], line(start, 'start', 6)] }), /^open-control-docs\/index\.html has 5 bytes, and 6 in the list$/],
    ['a file twice', archive({ entries: [...good.entries, good.entries[1]] }), /^open-control-docs\/index\.html is in the file twice$/],
    ['a file twice in the list', archive({ list: [...good.list, good.list[1]] }), /^open-control-docs\/index\.html is in the list twice$/],
    ['two names that differ in capitals', archive(also(`${siteFolder}Index.html`)), /index\.html and open-control-docs\/Index\.html are the same place/],
    ['two folders that differ in capitals', archive({ list: [...good.list, line(`${siteFolder}a/x`, ''), line(`${siteFolder}A/y`, '')] }), /open-control-docs\/a\/ and open-control-docs\/A\/ are the same place/],
    ['a file with the name of a folder', archive(also(`${start}/x`)), /index\.html and open-control-docs\/index\.html\/ are the same place/],
    // The name in two forms of Unicode: neither can stand there, so there are never two.
    ...['\u00e9', 'e\u0301'].map(letter => /** @type {[string, Buffer, RegExp]} */ (['a letter outside of ASCII', archive({ list: [...good.list, line(`${siteFolder}${letter}.html`, 'x')] }), letters])),
    ...['../x', `${siteFolder}../../x`, '/tmp/x', 'C:/x', 'C:\\x', '..\\x', `${siteFolder}.git/config`, `${siteFolder}a//x`, `${siteFolder}./x`, `${siteFolder}-x`, `${siteFolder}a/`, `${siteFolder}a b`, `${siteFolder}a\u001bx`]
      .flatMap(path => /** @type {[string, Buffer, RegExp][]} */ ([
        [`the path ${JSON.stringify(path)}`, archive(also(path)), letters],
        [`the path ${JSON.stringify(path)} that the list does not have`, archive({ entries: [...good.entries, Buffer.concat([forged(path, 1), filled('x')])] }), letters],
      ])),
    ['a path beside the site', archive(also('other/x')), /^files\.txt:3: other\/x is not in the folder open-control-docs\/$/],
    ['a symbolic link', instead('2', '/etc/passwd'), /index\.html is a symbolic link\. Only plain files are possible$/],
    ['a hard link', instead('1', build), /index\.html is a hard link\./],
    ['a device', instead('3'), /index\.html is a device\./],
    ['a pipe', instead('6'), /index\.html is a pipe\./],
    ['a folder', instead('5'), /index\.html is a folder\./],
    ['a longer name behind the header', instead('x'), /index\.html is an entry of another kind\./],
    ['a header with other rights', archive({ entries: [good.entries[0], Buffer.concat([Buffer.from(header(start, 5)).fill('7', 104, 107), filled('start')])] }), /^open-control-docs\/index\.html: the header is not in the form/],
    ['no list', Buffer.concat([...good.entries, end]), /^The file does not start with its list, files\.txt$/],
    ['nothing in it', end, /^The file does not start with its list/],
    ['an empty list', archive({ list: [], entries: [] }), /^files\.txt is empty or has no end$/],
    ['a list without an end', archive({ list: [good.list.join('').trimEnd()] }), /^files\.txt is empty or has no end$/],
    ['a damaged list', archive({ list: [good.list[0], `${sha('')} -1 ${start}\n`] }), /^files\.txt:2: a line has a checksum, a size and a path$/],
    ['a file that ends early', archive().subarray(0, -1100), /^The file ends in the middle of an entry$/],
    ['a file without an end', archive({ tail: Buffer.alloc(0) }), /^The file ends in the middle of an entry$/],
    ['something behind the end', archive({ tail: Buffer.concat([end, Buffer.from('x')]) }), /^There is something behind the end of the file$/],
    ['something in the end', archive({ tail: Buffer.concat([Buffer.alloc(1023), Buffer.from('x')]) }), /^There is something behind the last file, where nothing can be$/],
    ['something in the filling', archive({ entries: [good.entries[0], Buffer.concat([header(start, 5), Buffer.from('start'), Buffer.alloc(506), Buffer.from('x')])] }), /^There is something behind open-control-docs\/index\.html, where/],
    ['a large file', archive({ entries: [header(start, limits.file + 1)] }), /index\.html has 30000001 bytes\. At most 30000000 are possible$/],
    ['a large list', Buffer.concat([header(listFile, limits.list + 1), end]), /^files\.txt has 4000001 bytes\. At most 4000000 are possible$/],
    ['many files', archive({ list: Array.from({ length: limits.files + 1 }, (_, index) => line(`${siteFolder}${index}`, '')) }), /^The list has 20001 files\. At most 20000 are possible$/],
    ['many bytes together', archive({ list: Array.from({ length: 17 }, (_, index) => line(`${siteFolder}${index}`, '', limits.file)) }), /^The files have 510000000 bytes together\. At most 500000000 are possible$/],
    ['the site of another release', archive({ list: [line(build, record({ documentation: 'v2' }))], entries: [entry(build, record({ documentation: 'v2' }))] }), /^The site is that of the documentation release v2, not v1$/],
    ['a site without its record', archive({ list: good.list.slice(1), entries: good.entries.slice(1) }), /^The site has no build\.json$/],
  ];
  // Each of them has the right checksum, so what refuses it is the look inside.
  const file = at('file.tar');
  for (const [title, bytes, message] of files) {
    writeFileSync(file, bytes);
    recordedAs(sha(bytes));
    await refused(title, () => restore('v1', file, at('never'), checksums), message);
  }
  writeFileSync(file, archive());
  recordedAs(sha(archive()));
  assert.equal(await restore('v1', file, at('accepted'), checksums), 2, 'The file that all others are made from is right');
  await refused('a folder that is there', () => restore('v1', file, at('accepted'), checksums), /accepted is there already/);

  recordedAs('0'.repeat(64));
  await refused('a wrong checksum', () => restore('v1', file, at('never'), checksums), /^file\.tar is not the file of v1: its checksum is [0-9a-f]{64}, and 0{64} in this repository$/);
  await refused('a release without a checksum', () => restore('v2', file, at('never'), checksums), /^This repository has no checksum for v2, in releases\/v2\.sha256$/);
  for (const [title, text] of [['the checksum of another file', `${sha(archive())}  open-control-docs-v2.tar\n`], ['two checksums', `${sha(archive())}  ${name}\n`.repeat(2)], ['no checksum in the file', '']]) {
    write(checksums, { 'v1.sha256': text });
    await refused(title, () => restore('v1', file, at('never'), checksums), /^releases\/v1\.sha256 has to be one line/);
  }
  recordedAs(sha(archive()));
  truncateSync(file, mostBytes + 1);
  await refused('a file that is larger than any site', () => restore('v1', file, at('never'), checksums), /^file\.tar has \d+ bytes\. At most \d+ are possible$/);
  rmSync(file);
  await refused('no file', () => restore('v1', file, at('never'), checksums), /file\.tar is no file$/);
  for (const release of ['', 'v0', 'v01', '1', 'latest', '../v1', 'v1/../v2', 'v1\n::error::x', '$(exit 0)']) {
    await refused(`the release ${JSON.stringify(release)}`, () => restore(release, file, at('never'), checksums), /is no documentation release\. It has the form v1$/);
  }
  console.log(`Refused ${files.length} files with the right checksum:\n${[...new Set(files.map(([title]) => title))].map(title => `  ${title}`).join('\n')}`);
}

async function refusedSites() {
  /** @type {[title: string, record: string, message: RegExp][]} */
  const sites = [
    ['no number', record({ documentation: undefined }), /^The site names no documentation release\. Build it with DOCS_RELEASE=v1$/],
    ['another number', record({ documentation: 'v2' }), /^The site is that of the documentation release v2, not v1$/],
    ['a trial', record({ trial: true }), /^The site is from a trial$/],
    ['a pull request', record({ alone: 'engine' }), /^The site is from a pull request$/],
    ['a damaged record', '{', /^build\.json is no JSON$/],
  ];
  for (const [title, text, message] of sites) {
    write(at('one'), { 'build.json': text });
    await refused(title, () => pack('v1', at('never'), at('one')), message);
  }
  write(at('one'), { 'build.json': record(), '.hidden': '' });
  await refused('a hidden file', () => pack('v1', at('never'), at('one')), /^"open-control-docs\/\.hidden" is no path/);
  rmSync(at('one/.hidden'));
  symlinkSync('index.html', at('one/link.html'));
  await refused('a link in the site', () => pack('v1', at('never'), at('one')), /^link\.html is not a plain file$/);
  rmSync(at('one/link.html'));
  await refused('a folder that is there', () => pack('v1', at('packed'), at('one')), /packed is there already/);
  // The command itself, with the site that is built here. A test of a release has its number, and gets another one.
  const { documentation } = JSON.parse(readFileSync('dist/build.json', 'utf8')).build;
  const { status, stderr } = spawnSync(process.execPath, ['release.mjs', 'pack', documentation === 'v1' ? 'v2' : 'v1', at('never')], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, documentation ? /^The site is that of the documentation release/ : /^The site names no documentation release/);
  console.log(`Refused to pack ${sites.length + 4} sites, the one in dist/ too`);
}

async function releases() {
  const bytes = archive();
  recordedAs(sha(bytes));
  const asset = { name, state: 'uploaded', size: bytes.length };
  const published = { tag_name: 'v1', draft: false, immutable: true, assets: [{ ...asset, name: `${name}.sha256` }, asset] };
  /** @type {{ status: number, release: unknown, file: Buffer }} */
  let given;
  /** @type {{ url?: string, token?: string }[]} */
  let asked = [];
  const server = createServer((request, response) => {
    asked.push({ url: request.url, token: request.headers.authorization });
    if (request.url?.startsWith('/repos/')) response.writeHead(given.status).end(JSON.stringify(given.release));
    else response.writeHead(200).end(given.file);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  /** @param {Partial<typeof given>} answer @param {string} [release] */
  const from = (answer, release = 'v1') => {
    given = { status: 200, release: published, file: bytes, ...answer };
    asked = [];
    return fetchRelease(release, at('download'), { checksums, api: address, web: address, token: 'only-for-the-api' });
  };
  try {
    /** @type {[title: string, answer: Partial<typeof given>, message: RegExp][]} */
    const cases = [
      ['a draft', { release: { ...published, draft: true } }, /^v1 is a draft and not published$/],
      ['an unknown release, or a draft that GitHub does not show', { status: 404, release: {} }, /^GitHub has no published release v1 in jscott3201\/open-control-docs\. A draft is not published$/],
      ['a release that can change', { release: { ...published, immutable: false } }, /^v1 is not immutable, so its file could be replaced$/],
      ['another release', { release: { ...published, tag_name: 'v2' } }, /^GitHub answered with another release than v1$/],
      ['an error of GitHub', { status: 403 }, /^GitHub answered 403 for the release v1$/],
      ['a release without the file', { release: { ...published, assets: [published.assets[0]] } }, /^The release v1 has no file open-control-docs-v1\.tar$/],
      ['a file that is not all there', { release: { ...published, assets: [{ ...asset, state: 'starter' }] } }, /^The release v1 has no file/],
      ['a file that is too large', { release: { ...published, assets: [{ ...asset, size: mostBytes + 1 }] } }, /^open-control-docs-v1\.tar has \d+ bytes\. At most/],
      ['a download that is longer', { file: Buffer.concat([bytes, bytes]) }, /^open-control-docs-v1\.tar is larger than the \d+ bytes that GitHub names$/],
      ['a download that ends early', { file: bytes.subarray(1) }, /^open-control-docs-v1\.tar ended after \d+ of \d+ bytes$/],
    ];
    for (const [title, answer, message] of cases) {
      await refused(title, () => from(answer), message);
      assert.equal(asked.length, title.startsWith('a download') ? 2 : 1, `${title}: the file was asked for`);
    }
    await refused('a release without a checksum', () => from({}, 'v2'), /^This repository has no checksum for v2/);
    assert.deepEqual(asked, [], 'Nobody was asked for a release without a checksum');
    assert.equal(await from({}), bytes.length);
    assert.deepEqual(asked, [
      { url: '/repos/jscott3201/open-control-docs/releases/tags/v1', token: 'Bearer only-for-the-api' },
      { url: `/jscott3201/open-control-docs/releases/download/v1/${name}`, token: undefined },
    ]);
    assert.equal(await restore('v1', at(`download/${name}`), at('downloaded'), checksums), 2);
    console.log(`Refused ${cases.length + 1} releases:\n${cases.map(([title]) => `  ${title}`).join('\n')}\n  a release without a checksum`);
  } finally {
    server.close();
  }
}

try {
  await sameBytes();
  wholeSite();
  await refusedFiles();
  await refusedSites();
  await releases();
} finally {
  rmSync(work, { recursive: true });
}
