// The file of a documentation release: the same site gives the same bytes, a site comes back from the file alone,
// and every file or release that is not the right one is refused, with nothing left behind.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { commands, compare, fetchRelease, recordOf, requireProtection, restore, writeRelease } from '../release.mjs';
import { verifyBuild } from '../rustdoc.mjs';
import { plainEnvironment } from '../section.mjs';
import { header, limits, listFile, mostBytes, siteFolder, writeArchive } from '../src/archive.mjs';
import { site } from '../src/guide.mjs';
import { git, gitOutside } from '../src/processes.mjs';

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
  const packed = await writeRelease('v1', at('packed'), at('one'));
  await writeRelease('v1', at('packed-again'), at('one'));
  await writeRelease('v1', at('packed-elsewhere'), at('other/checkout'));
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
  // With a build.json that nobody can read, this says so in one line.
  recordOf('dist');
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
  /** The order that the list has to have. @param {string} one @param {string} other */
  const byPath = (one, other) => one.slice(65).split(' ')[1] < other.slice(65).split(' ')[1] ? -1 : 1;
  /** A size in the header that is none. @param {string} text */
  const sized = text => { const bytes = Buffer.from(header(start, 5)); bytes.write(text, 124, 'latin1'); return archive({ entries: [good.entries[0], bytes] }); };
  const letters = /^"[^]+" is no path for a file of the site/;
  const changed = archive();
  changed.write('START', changed.lastIndexOf('start'));
  /** @type {[title: string, file: Buffer, message: RegExp][]} */
  const files = [
    ['a changed file', changed, /^open-control-docs\/index\.html has another checksum than in the list$/],
    ['a missing file', archive({ entries: good.entries.slice(1) }), /^open-control-docs\/index\.html stands where the list has open-control-docs\/build\.json$/],
    ['a missing file at the end', archive({ entries: good.entries.slice(0, 1) }), /^The file ends before open-control-docs\/index\.html, which is in the list$/],
    ['an extra file', archive({ entries: [...good.entries, entry(`${siteFolder}extra.html`, 'x')] }), /^open-control-docs\/extra\.html is behind the last file of the list$/],
    ['an extra file in front', archive({ entries: [entry(`${siteFolder}extra.html`, 'x'), ...good.entries] }), /^open-control-docs\/extra\.html stands where the list has open-control-docs\/build\.json$/],
    ['another order than the list has', archive({ entries: [...good.entries].reverse() }), /^open-control-docs\/index\.html stands where the list has/],
    ['a list in another order', archive({ list: [...good.list].reverse(), entries: [...good.entries].reverse() }), /^files\.txt:2: open-control-docs\/build\.json is there twice or not in its order$/],
    ['a size that differs', archive({ list: [good.list[0], line(start, 'start', 6)] }), /^open-control-docs\/index\.html has 5 bytes, and 6 in the list$/],
    ['a file twice', archive({ entries: [...good.entries, good.entries[1]] }), /^open-control-docs\/index\.html is behind the last file of the list$/],
    ['a file twice in the list', archive({ list: [...good.list, good.list[1]] }), /^files\.txt:3: open-control-docs\/index\.html is there twice or not in its order$/],
    ['two names that differ in capitals', archive({ list: [line(build, record()), line(`${siteFolder}Index.html`, 'x'), line(start, 'start')].sort(byPath) }), /Index\.html and open-control-docs\/index\.html need the same place|index\.html and open-control-docs\/Index\.html need the same place/],
    ['two folders that differ in capitals', archive({ list: [...good.list, line(`${siteFolder}a/x`, ''), line(`${siteFolder}a-b`, ''), line(`${siteFolder}A/y`, '')].sort(byPath) }), /^open-control-docs\/a\/x and open-control-docs\/A\/y need the same place on some machines$/],
    // Between the file A and the folder a, the plain order of the paths has a-b. Only the order of the folders brings the two together.
    ['a file and a folder that differ in capitals, with another name between them', archive({ list: [...good.list, line(`${siteFolder}A`, ''), line(`${siteFolder}a-b`, ''), line(`${siteFolder}a/b`, '')].sort(byPath) }), /^open-control-docs\/A and open-control-docs\/a\/b need the same place on some machines$/],
    ['more folders than a site can have', archive({ list: [...good.list, ...Array.from({ length: limits.folders / 10 }, (_, index) => line(`${siteFolder}${`f${index}/`.repeat(11)}x`, ''))].sort(byPath) }), /^The list needs more than 5000 folders\. At most that many are possible$/],
    ['a file with the name of a folder', archive(also(`${start}/x`)), /^open-control-docs\/index\.html and open-control-docs\/index\.html\/x need the same place on some machines$/],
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
    ['a file that ends early', archive().subarray(0, -1100), /^The file ends in the middle of open-control-docs\/index\.html$/],
    ['a file that ends in a header', archive().subarray(0, -1600), /^The file ends in the middle of the header behind open-control-docs\/build\.json$/],
    ['a file of a few bytes', Buffer.from('x'), /^The file ends in the middle of its first header$/],
    ['a size that is none', sized('-1\0'), /^open-control-docs\/index\.html: "-1" is no size$/],
    ['a size in another form', sized('\x80'), /^open-control-docs\/index\.html: "\\u\{80\}0*5" is no size$/],
    ['a file without an end', archive({ tail: Buffer.alloc(0) }), /^The file ends in the middle of its end, which is two empty blocks$/],
    ['something behind the end', archive({ tail: Buffer.concat([end, Buffer.from('x')]) }), /^There is something behind the end of the file$/],
    ['something in the end', archive({ tail: Buffer.concat([Buffer.alloc(1023), Buffer.from('x')]) }), /^There is something behind the last file, where nothing can be$/],
    ['something in the filling', archive({ entries: [good.entries[0], Buffer.concat([header(start, 5), Buffer.from('start'), Buffer.alloc(506), Buffer.from('x')])] }), /^There is something behind open-control-docs\/index\.html, where/],
    ['something behind the list', Buffer.concat([entry(listFile, good.list.join('')).subarray(0, -1), Buffer.from('x'), ...good.entries, end]), /^There is something behind files\.txt, where nothing can be$/],
    ['a long path', archive({ list: [...good.list, line(`${siteFolder}${'a/'.repeat(50_000)}x`, '')] }), /: the path has 100019 characters\. At most 256 are possible$/],
    ['a large record', archive({ list: [line(build, `${record()}${' '.repeat(100_000)}`)], entries: [entry(build, `${record()}${' '.repeat(100_000)}`)] }), /^build\.json has more than 100000 bytes$/],
    ['a large file', archive({ entries: [header(start, limits.file + 1)] }), /index\.html has 30000001 bytes\. At most 30000000 are possible$/],
    ['a large list', Buffer.concat([header(listFile, limits.list + 1), end]), /^files\.txt has 4000001 bytes\. At most 4000000 are possible$/],
    ['many files', archive({ list: Array.from({ length: limits.files + 1 }, (_, index) => line(`${siteFolder}${1e5 + index}`, '')) }), /^The list has 20001 files\. At most 20000 are possible$/],
    ['many bytes together', archive({ list: Array.from({ length: 17 }, (_, index) => line(`${siteFolder}${10 + index}`, '', limits.file)) }), /^The files have 510000000 bytes together\. At most 500000000 are possible$/],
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

  await refused('a folder in one that is not there', () => restore('v1', file, at('none/never'), checksums), /^The folder for \S+none\/never is not there$/);

  recordedAs('0'.repeat(64));
  await refused('a wrong checksum', () => restore('v1', file, at('never'), checksums), /^file\.tar is not the file of v1: its checksum is [0-9a-f]{64}, and 0{64} in this repository$/);
  await refused('a release without a checksum', () => restore('v2', file, at('never'), checksums), /^This repository has no checksum for v2, in releases\/v2\.sha256$/);
  for (const [title, text] of [['the checksum of another file', `${sha(archive())}  open-control-docs-v2.tar\n`], ['two checksums', `${sha(archive())}  ${name}\n`.repeat(2)], ['no checksum in the file', '']]) {
    write(checksums, { 'v1.sha256': text });
    await refused(title, () => restore('v1', file, at('never'), checksums), /^releases\/v1\.sha256 has to be one line/);
  }
  write(checksums, { 'v1.sha256': `${sha(archive())}  ${name}\n${' '.repeat(200)}` });
  await refused('a long file for a checksum', () => restore('v1', file, at('never'), checksums), /^releases\/v1\.sha256 has more than one line$/);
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
    ['a trial without a number', record({ documentation: undefined, trial: true }), /^The site is from a trial$/],
    ['a damaged record', '{', /^build\.json is no JSON$/],
    ['an empty record', '', /^build\.json is no JSON$/],
    ['a record that is too large', `${record()}${' '.repeat(100_000)}`, /^build\.json has more than 100000 bytes$/],
    ...['null', '[]', '"build"', '{}', '{"build":null}', '{"build":[]}', '{"build":"v1"}'].map(text => /** @type {[string, string, RegExp]} */ (
      [`the record ${text}`, text, /^build\.json does not say what the site was built from$/])),
    // Node cannot write the second one into a message.
    ...[1, { toString: 1 }, ['v1'], null].map(value => /** @type {[string, string, RegExp]} */ (
      [`the number ${JSON.stringify(value)}`, record({ documentation: value }), /^build\.json: "documentation" has to be a string$/])),
    ['a trial that is a word', record({ trial: 'no' }), /^build\.json: "trial" has to be a boolean$/],
    ['a pull request that is a number', record({ alone: 0 }), /^build\.json: "alone" has to be a string$/],
    ['a commit that is a list', record({ builder: [d] }), /^build\.json: "builder" has to be a string$/],
  ];
  for (const [title, text, message] of sites) {
    write(at('one'), { 'build.json': text });
    await refused(title, () => writeRelease('v1', at('never'), at('one')), message);
  }
  write(at('one'), { 'build.json': record(), '.hidden': '' });
  await refused('a hidden file', () => writeRelease('v1', at('never'), at('one')), /^"open-control-docs\/\.hidden" is no path/);
  rmSync(at('one/.hidden'));
  symlinkSync('index.html', at('one/link.html'));
  await refused('a link in the site', () => writeRelease('v1', at('never'), at('one')), /^link\.html is not a plain file$/);
  rmSync(at('one/link.html'));
  write(at('one'), { 'large.bin': '' });
  truncateSync(at('one/large.bin'), limits.file + 1);
  await refused('a large file in the site', () => writeRelease('v1', at('never'), at('one')), /^large\.bin has 30000001 bytes\. At most 30000000 are possible$/);
  rmSync(at('one/large.bin'));
  await refused('a folder that is there', () => writeRelease('v1', at('packed'), at('one')), /packed is there already/);
  // A name has 100 bytes in a header, and the folders in front of it 155.
  for (const [path, fits] of /** @type {[string, boolean][]} */ ([['n'.repeat(100), true], ['n'.repeat(101), false], [`${'f'.repeat(137)}/x`, true], [`${'f'.repeat(138)}/x`, false]])) {
    write(at('one'), { [path]: '' });
    if (fits) await writeRelease('v1', at('long'), at('one'));
    else await refused('a name that is too long', () => writeRelease('v1', at('never'), at('one')), /: the path is too long for a tar file$/);
    rmSync(at('long'), { recursive: true, force: true });
    rmSync(at(`one/${path.split('/')[0]}`), { recursive: true });
  }
  // Only the look at the finished file sees this one.
  mkdirSync(at('empty'));
  await refused('a site without files', () => {
    try {
      writeArchive(at('empty'), at('empty.tar'));
    } finally {
      rmSync(at('empty.tar'));
    }
  }, /^files\.txt is empty or has no end$/);
  // The command itself, with the site that is built here. A test of a release has its number, and gets another one.
  const { build } = recordOf('dist');
  const { status, stderr } = spawnSync(process.execPath, ['release.mjs', 'pack', build.documentation === 'v1' ? 'v2' : 'v1', at('never')], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, neverReleased(build) ?? (build.documentation ? /^The site is that of the documentation release/ : /^The site names no documentation release/));
  console.log(`Refused to pack ${sites.length + 8} sites, the one in dist/ too`);
}

/** Why no number makes a release of a site: it is from a trial or from a pull request. Nothing for every other build.
 * @param {{ trial?: boolean, alone?: string }} build */
const neverReleased = ({ trial, alone }) => trial ? /^The site is from a trial\n$/ : alone ? /^The site is from a pull request\n$/ : undefined;

/** What pack() asks before it writes: may the site be a release, is it the one of its build.json, and does Git look at
 * every file? */
function builtHere() {
  /** The message of a refusal goes to stdout. On stderr, Cargo may say that it waits for another one.
   * @param {string} cwd @param {string} code @param {NodeJS.ProcessEnv} [env] */
  const run = (cwd, code, env) => spawnSync(process.execPath, ['--input-type=module', '--eval',
    `import { pack } from './release.mjs'; try { ${code} } catch (error) { console.log(error.message); process.exitCode = 1; }`], { cwd, env, encoding: 'utf8' });
  // The site that is built here, with what another build would write into its build.json.
  cpSync('dist', at('built'), { recursive: true });
  const built = recordOf('dist');
  const { trial, alone, ...plain } = built.build;
  /** @param {string} title @param {object} build @param {RegExp} [message] Without one, the site has to be packed. */
  const packed = (title, build, message) => {
    writeFileSync(at('built/build.json'), JSON.stringify({ ...built, build }));
    const before = tree(work);
    const { status, stdout, stderr } = run('.', `await pack('v1', ${JSON.stringify(at('built-packed'))}, ${JSON.stringify(at('built'))});`);
    assert.equal(status, message ? 1 : 0, `${title}: ${stdout || stderr || 'was packed'}`);
    if (message) {
      assert.match(stdout, message, title);
      assert.deepEqual(tree(work), before, `${title}: something was left behind`);
    } else rmSync(at('built-packed'), { recursive: true });
  };
  const numbered = { ...plain, documentation: 'v1' };
  // These are the same for every build, so a build of the pin shows what the test asks of a trial and of a pull request.
  for (const [from, mark] of /** @type {[string, { trial?: boolean, alone?: string }][]} */ ([['a trial', { trial: true }], ['a pull request', { alone: 'engine' }]])) {
    packed(`dist/ as if from ${from}`, { ...plain, ...mark }, neverReleased(mark));
    packed(`dist/ as if from ${from}, with a number`, { ...numbered, ...mark }, neverReleased(mark));
  }
  packed('dist/ without a number', { ...plain, documentation: undefined }, /^The site names no documentation release\. Build it with DOCS_RELEASE=v1\n$/);
  if (trial || alone) {
    // Its own mark is what the first look finds. Without it, the site is still not the one that this build makes.
    packed('dist/ with a number', { ...built.build, documentation: 'v1' }, neverReleased(built.build));
    packed('dist/ with a number and without its mark', numbered, trial ? /^A documentation release cannot be built from a trial\n/ : /^A documentation release cannot be built from a pull request\n/);
  } else {
    packed('dist/ with a number', numbered);
    writeFileSync(at('built/index.html'), 'another page');
    packed('dist/ with a page that was changed after the build', numbered, /^Stale output\n/);
  }
  rmSync(at('built'), { recursive: true });

  // Git calls a checkout clean although such a file is changed. A clone has no packages, so it gets no further than this.
  const clone = at('clone');
  gitOutside('.', 'clone', '--quiet', '.', clone);
  cpSync('release.mjs', join(clone, 'release.mjs'));
  cpSync('src', join(clone, 'src'), { recursive: true });
  write(clone, { 'dist/build.json': record(), 'sources/engine/file.txt': 'x' });
  const own = join(clone, 'sources/engine');
  gitOutside(own, 'init', '--quiet');
  git(own, 'add', 'file.txt');
  /** @type {[root: string, file: string, where: string][]} */
  const files = [[clone, 'README.md', 'this repository'], [own, 'file.txt', 'sources/engine']];
  // The clone is not the build that is tested here, so it does not get what that one was told.
  const pack = () => run(clone, "await pack('v1', '../never');", plainEnvironment(process.env)).stdout;
  assert.doesNotMatch(pack(), /Git does not look/);
  for (const [root, file, where] of files) {
    for (const mark of ['assume-unchanged', 'skip-worktree']) {
      git(root, 'update-index', `--${mark}`, file);
      writeFileSync(join(root, file), 'changed');
      assert.equal(git(root, 'status', '--porcelain', file), root === own ? `A  ${file}` : '', 'Git sees the change');
      assert(pack().includes(`Git does not look for changes of these files in ${where}: ${file}. Start from a new clone`), `${file} with ${mark} was accepted`);
      git(root, 'update-index', `--no-${mark}`, file);
    }
  }
  rmSync(clone, { recursive: true });
  console.log(`Refused to pack the built site as one from a trial, from a pull request and without a number, and a checkout with a file that Git does not look at. ${
    trial || alone ? `This one is from a ${trial ? 'trial' : 'pull request'}, so it was refused with a number too` : 'With a number it was packed, and refused with a page that changed after the build'}`);
}

async function releases() {
  const bytes = archive();
  recordedAs(sha(bytes));
  const asset = { name, state: 'uploaded', size: bytes.length };
  const published = { tag_name: 'v1', draft: false, prerelease: false, immutable: true, assets: [{ ...asset, name: `${name}.sha256` }, asset] };
  const environment = { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } };
  const rules = { total_count: 1, branch_policies: [{ name: 'main', type: 'branch' }] };
  const usual = { status: 200, release: published, file: bytes, tag: { object: { type: 'commit', sha: d } }, environment, rules };
  /** @type {{ [name in keyof typeof usual]: any }} */
  let given;
  /** @type {{ url?: string, token?: string }[]} */
  let asked = [];
  const server = createServer((request, response) => {
    const { url = '' } = request;
    asked.push({ url, token: request.headers.authorization });
    if (url.startsWith('/jscott3201/')) return response.writeHead(given.file ? 200 : 404).end(given.file ?? 'Not Found');
    // An answer that sends the question elsewhere. There, everything would be right.
    if (given.status === 302 && !url.startsWith('/elsewhere')) return response.writeHead(302, { location: `/elsewhere${url}` }).end();
    const path = url.replace(/^(?:\/elsewhere)?\/repos\/jscott3201\/open-control-docs\//, '');
    const answer = { 'releases/tags/v1': given.release, 'git/ref/tags/v1': given.tag, 'environments/github-pages': given.environment, 'environments/github-pages/deployment-branch-policies': given.rules }[path];
    response.writeHead(answer ? given.status === 302 ? 200 : given.status : 404).end(JSON.stringify(answer ?? {}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  const github = { api: address, web: address, token: 'only-for-the-api' };
  /** @param {Partial<typeof given>} answer */
  const give = answer => { given = { ...usual, ...answer }; asked = []; };
  /** @param {Partial<typeof given>} answer @param {string} [release] */
  const from = (answer, release = 'v1') => {
    give(answer);
    return fetchRelease(release, at('download'), { checksums, ...github });
  };
  try {
    /** @type {[title: string, answer: Partial<typeof given>, message: RegExp][]} */
    const cases = [
      ['a draft', { release: { ...published, draft: true } }, /^v1 is a draft and not published$/],
      ['an unknown release, or a draft that GitHub does not show', { release: undefined }, /^GitHub has no published release v1 in jscott3201\/open-control-docs\. A draft is not published$/],
      ['a release that can change', { release: { ...published, immutable: false } }, /^v1 is not immutable, so its file could be replaced$/],
      ['a prerelease', { release: { ...published, prerelease: true } }, /^v1 is a prerelease, and a documentation release is none$/],
      ['another release', { release: { ...published, tag_name: 'v2' } }, /^GitHub answered with another release than v1$/],
      ['an error of GitHub', { status: 403 }, /^GitHub answered 403 for the release v1$/],
      ['an answer from another address', { status: 302 }, /^GitHub answered 302 for the release v1$/],
      ['a release without the file', { release: { ...published, assets: [published.assets[0]] } }, /^The release v1 has no file open-control-docs-v1\.tar$/],
      ['a file that is not all there', { release: { ...published, assets: [{ ...asset, state: 'starter' }] } }, /^The release v1 has no file/],
      ['a file that is too large', { release: { ...published, assets: [{ ...asset, size: mostBytes + 1 }] } }, /^open-control-docs-v1\.tar has \d+ bytes\. At most/],
      ['a download that is longer', { file: Buffer.concat([bytes, bytes]) }, /^open-control-docs-v1\.tar is larger than the \d+ bytes that GitHub names$/],
      ['a download that is not there', { file: undefined }, /^GitHub answered 404 for open-control-docs-v1\.tar$/],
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

    /** @type {[title: string, answer: Partial<typeof given>, message: RegExp][]} */
    const tags = [
      ['a tag at another commit', { tag: { object: { type: 'commit', sha: a } } }, /^The tag v1 names the commit a{40}, and the site was built from the commit d{40}$/],
      ['a tag with a text of its own', { tag: { object: { type: 'tag', sha: d } } }, /^The tag v1 names the tag d{40}, and/],
      ['no tag', { tag: undefined }, /^GitHub has no tag v1$/],
    ];
    for (const [title, answer, message] of tags) {
      give(answer);
      await refused(title, () => compare('v1', at('downloaded'), github), message);
    }
    give({});
    assert.equal(await compare('v1', at('downloaded'), github), d);
    assert.deepEqual(asked, [{ url: '/repos/jscott3201/open-control-docs/git/ref/tags/v1', token: 'Bearer only-for-the-api' }]);
    await refused('the site of another release', () => compare('v2', at('downloaded'), github), /^The site is that of the documentation release v1, not v2$/);

    /** @param {...[type: string, name: string]} all */
    const only = (...all) => ({ rules: { total_count: all.length, branch_policies: all.map(([type, name]) => ({ type, name })) } });
    /** @type {[title: string, answer: Partial<typeof given>, message: RegExp][]} */
    const protections = [
      ['no environment', { environment: undefined }, /^There is no environment github-pages\. An administrator sets that by hand/],
      // What GitHub makes of an environment that a workflow names first.
      ['an environment without a rule', { environment: { deployment_branch_policy: null } }, /^Any branch, or any protected one, can deploy/],
      ['every protected branch', { environment: { deployment_branch_policy: { protected_branches: true, custom_branch_policies: false } } }, /^Any branch, or any protected one, can deploy/],
      ['one more branch', only(['branch', 'main'], ['branch', 'other']), /^Not only main can deploy to GitHub Pages, but: branch main, branch other\./],
      ['one more branch that is not listed', { rules: { ...rules, total_count: 2 } }, /^Not only main can deploy/],
      ['another branch', only(['branch', '*']), /^Not only main can deploy to GitHub Pages, but: branch \*\./],
      ['a tag with the name of the branch', only(['tag', 'main']), /^Not only main can deploy to GitHub Pages, but: tag main\./],
      ['no branch', only(), /but: nothing\./],
      ['no answer about the rules', { rules: undefined }, /but: nothing\./],
      ['an error of GitHub', { status: 403 }, /^GitHub answered 403 for the environment github-pages$/],
    ];
    for (const [title, answer, message] of protections) {
      give(answer);
      await refused(title, () => requireProtection(github), message);
    }
    give({});
    await requireProtection(github);

    // The two commands that the workflow runs for these questions. Each has to ask GitHub and to refuse on its answer:
    // without the question, the command would print that all is well.
    const real = globalThis.fetch;
    globalThis.fetch = (input, init) => real(String(input).replace('https://api.github.com', address), init);
    try {
      give({ environment: undefined });
      await refused('the command protection without an environment', () => commands.protection.run(), /^There is no environment github-pages\./);
      assert.deepEqual(asked.map(({ url }) => url), ['/repos/jscott3201/open-control-docs/environments/github-pages']);
      give({ tag: { object: { type: 'commit', sha: a } } });
      await refused('the command compare with a tag at another commit', () => commands.compare.run('v1', at('downloaded')), /^The tag v1 names the commit a{40}, and the site was built from the commit d{40}$/);
      assert.deepEqual(asked.map(({ url }) => url), ['/repos/jscott3201/open-control-docs/git/ref/tags/v1']);
    } finally {
      globalThis.fetch = real;
    }
    console.log(`Refused ${tags.length + 1} tags, and ${protections.length} settings of the environment for GitHub Pages, also by the two commands`);
  } finally {
    server.close();
  }
}

try {
  await sameBytes();
  wholeSite();
  await refusedFiles();
  await refusedSites();
  builtHere();
  await releases();
} finally {
  rmSync(work, { recursive: true });
}
