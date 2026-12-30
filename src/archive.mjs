// The file of a documentation release: the built site as a plain tar file, with a list of its files in front.
//
//   files.txt                       the list: checksum, size and path of every file, one on each line
//   open-control-docs/index.html    the site, in the folder that its address has
//
// The same site gives the same bytes on every machine. The order is that of the paths, the time, the owner and the
// rights are fixed, and nothing is compressed, because another version of a compressor writes other bytes.
//
// Whoever reads such a file trusts nothing in it. A plain file with a path and a size is all that it can have, so
// each header has to be, byte for byte, the one that header() writes for them. What a tar file can have
// besides, such as links, devices, folders and longer names, is refused. Folders come from the paths.
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { ensure, firstOf } from './mistakes.mjs';

/** The folder of the site in the file. The site has the same name in its address, so a plain server can show it. */
export const siteFolder = 'open-control-docs/';
export const listFile = 'files.txt';

/** About ten times what the site has today: 1,900 files with 49 MB, the largest with 3 MB, and a list of 270 kB.
 * GitHub Pages shows no site of more than 1 GB. A larger site needs a larger number here, in a pull request. */
export const limits = { files: 20_000, file: 30_000_000, total: 500_000_000, list: 4_000_000 };
const block = 512;
/** The largest file that can hold a site within the limits: each entry has a header and at most one block of
 * filling, and two empty blocks are the end. */
export const mostBytes = limits.total + limits.list + (limits.files + 2) * 2 * block;

/** @typedef {{ path: string, size: number, sha256: string }} Listed */

/** @param {number} size The bytes that fill the last block. */
const filling = size => -size & block - 1;

/** The one form that a path can have. So none leaves its folder, starts at a root or a drive, or is hidden, and none
 * looks like another one: a letter outside of ASCII could be written in two ways. @param {string} path */
function requirePath(path) {
  ensure(/^\w[\w.-]*(?:\/\w[\w.-]*)*$/.test(path),
    `"${path}" is no path for a file of the site. Between its slashes it has letters, digits, "_", "-" and ".", and starts with none of the last two`);
}

/** Can all of these stand in one folder, also where capital letters do not count? @param {string[]} paths */
function requirePlaces(paths) {
  /** @type {Map<string, string>} */
  const places = new Map();
  for (const path of paths) {
    const parts = path.split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      // A folder ends with a slash, so a file and a folder of one name are two spellings of it.
      const place = parts.slice(0, depth).join('/') + (depth < parts.length ? '/' : '');
      const key = place.replace(/\/$/, '').toLowerCase();
      const known = places.get(key);
      ensure(known !== path, `${path} is in the list twice`);
      ensure(known === undefined || known === place, `${known} and ${place} are the same place on some machines`);
      places.set(key, place);
    }
  }
}

/** The header of a plain file, in the form of POSIX (ustar). @param {string} path @param {number} size */
export function header(path, size) {
  requirePath(path);
  // A name has 100 bytes. A longer path is split at a slash, and its first part has 155.
  const cut = path.length > 100 ? path.indexOf('/', path.length - 101) : -1;
  const [folder, name] = cut < 0 ? ['', path] : [path.slice(0, cut), path.slice(cut + 1)];
  ensure(name.length <= 100 && folder.length <= 155, `${path}: the path is too long for a tar file`);
  const bytes = Buffer.alloc(block);
  /** @param {number} at @param {string} text */
  const put = (at, text) => bytes.write(text, at, 'latin1');
  put(0, name);
  put(100, '0000644\0'); // It can be read by all, and run by nobody.
  put(108, '0000000\0'); // the owner's number, and that of the group
  put(116, '0000000\0');
  put(124, `${size.toString(8).padStart(11, '0')}\0`);
  put(136, `${(Date.UTC(1980, 0) / 1000).toString(8).padStart(11, '0')}\0`);
  put(148, ' '.repeat(8)); // The checksum counts itself as spaces.
  put(156, '0'); // a plain file
  put(257, 'ustar\x0000');
  put(329, '0000000\0'); // the numbers of a device, for which this is none
  put(337, '0000000\0');
  put(345, folder);
  put(148, `${bytes.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `);
  return bytes;
}

/** @param {Buffer} text @returns {Map<string, Listed>} */
function readList(text) {
  const lines = text.toString('latin1').split('\n');
  ensure(lines.pop() === '' && lines.length, `${listFile} is empty or has no end`);
  ensure(lines.length <= limits.files, `The list has ${lines.length} files. At most ${limits.files} are possible`);
  const files = lines.map((line, index) => {
    const [, sha256, size, path] = /^([0-9a-f]{64}) (0|[1-9]\d{0,14}) (.+)$/.exec(line) ?? [];
    ensure(path, `${listFile}:${index + 1}: a line has a checksum, a size and a path`);
    requirePath(path);
    ensure(path.startsWith(siteFolder), `${listFile}:${index + 1}: ${path} is not in the folder ${siteFolder}`);
    return { path, size: Number(size), sha256 };
  });
  requirePlaces(files.map(({ path }) => path));
  const total = files.reduce((sum, { size }) => sum + size, 0);
  ensure(total <= limits.total, `The files have ${total} bytes together. At most ${limits.total} are possible`);
  return new Map(files.map(file => [file.path, file]));
}

/** What a tar file can have in place of a plain file, by the sign in its header. @type {Record<string, string>} */
const kinds = { 1: 'a hard link', 2: 'a symbolic link', 3: 'a device', 4: 'a device', 5: 'a folder', 6: 'a pipe' };

/** Check a file against its own list, and write the site into a folder that has nothing in it. Without a folder, only
 * check it. It holds one piece of the file at a time, and the list. A refusal can come after some files are
 * written, so the caller gives a new folder and deletes it then.
 * @param {number} file An open one. @param {string} [folder] @returns {number} How many files the site has. */
export function readArchive(file, folder) {
  let at = 0;
  const piece = Buffer.alloc(1 << 20);
  /** @param {number} length */
  function* next(length) {
    for (let left = length; left;) {
      const count = readSync(file, piece, 0, Math.min(left, piece.length), at);
      ensure(count, 'The file ends in the middle of an entry');
      at += count;
      left -= count;
      yield piece.subarray(0, count);
    }
  }
  /** Only for what has a small limit. @param {number} length */
  function whole(length) {
    const bytes = Buffer.alloc(length);
    let done = 0;
    for (const part of next(length)) done += part.copy(bytes, done);
    return bytes;
  }
  /** @param {number} length @param {string} where */
  const requireEmpty = (length, where) => ensure(whole(length).every(byte => !byte), `There is something ${where}, where nothing can be`);
  /** The next entry, or nothing at the end. @param {number} most */
  function entry(most) {
    const found = whole(block);
    if (found.every(byte => !byte)) return;
    /** @param {number} start @param {number} length */
    const text = (start, length) => found.toString('latin1', start, start + length).replace(/\0[^]*$/, '');
    const path = [text(345, 155), text(0, 100)].filter(Boolean).join('/');
    const kind = text(156, 1);
    ensure(kind === '0', `${path} is ${kinds[kind] ?? 'an entry of another kind'}. Only plain files are possible`);
    const size = /^[0-7]{11}$/.test(text(124, 12)) ? parseInt(text(124, 12), 8) : NaN;
    ensure(size <= most, `${path} has ${size} bytes. At most ${most} are possible`);
    ensure(found.equals(header(path, size)), `${path}: the header is not in the form that this repository writes`);
    return { path, size };
  }

  const first = entry(limits.list);
  ensure(first?.path === listFile, `The file does not start with its list, ${listFile}`);
  const files = readList(whole(first.size));
  requireEmpty(filling(first.size), `behind ${listFile}`);
  const seen = new Set();
  for (let found = entry(limits.file); found; found = entry(limits.file)) {
    const { path, size } = found;
    const listed = files.get(path);
    ensure(listed, `${path} is not in the list of the file`);
    ensure(!seen.has(path), `${path} is in the file twice`);
    seen.add(path);
    ensure(size === listed.size, `${path} has ${size} bytes, and ${listed.size} in the list`);
    const hash = createHash('sha256');
    if (folder) mkdirSync(join(folder, dirname(path)), { recursive: true });
    const target = folder ? openSync(join(folder, path), 'wx', 0o644) : undefined;
    try {
      for (const part of next(size)) {
        hash.update(part);
        if (target !== undefined) writeWhole(target, part);
      }
    } finally {
      if (target !== undefined) closeSync(target);
    }
    ensure(hash.digest('hex') === listed.sha256, `${path} has another checksum than in the list`);
    requireEmpty(filling(size), `behind ${path}`);
  }
  const missing = [...files.keys()].filter(path => !seen.has(path));
  ensure(!missing.length, `The list has files that are not there: ${firstOf(missing)}`);
  requireEmpty(block, 'behind the last file');
  ensure(at === fstatSync(file).size, 'There is something behind the end of the file');
  return files.size;
}

/** @param {number} file @param {Buffer} bytes */
function writeWhole(file, bytes) {
  for (let done = 0; done < bytes.length;) done += writeSync(file, bytes, done);
}

/** Pack the site in a folder into a new file. A folder without a file in it is left out.
 * @param {string} site @param {string} target @returns {number} How many files the site has. */
export function writeArchive(site, target) {
  const paths = readdirSync(site, { recursive: true, withFileTypes: true }).filter(found => !found.isDirectory()).map(found => {
    const path = relative(site, join(found.parentPath, found.name)).replaceAll(sep, '/');
    ensure(found.isFile(), `${path} is not a plain file`);
    return path;
  }).sort();
  /** @param {string} path */
  function content(path) {
    const { size } = statSync(join(site, path));
    ensure(size <= limits.file, `${path} has ${size} bytes. At most ${limits.file} are possible`);
    return readFileSync(join(site, path));
  }
  const list = paths.map(path => {
    const bytes = content(path);
    return `${createHash('sha256').update(bytes).digest('hex')} ${bytes.length} ${siteFolder}${path}\n`;
  }).join('');
  const file = openSync(target, 'wx+');
  try {
    /** @param {string} path @param {Buffer} bytes */
    const add = (path, bytes) => {
      for (const part of [header(path, bytes.length), bytes, Buffer.alloc(filling(bytes.length))]) writeWhole(file, part);
    };
    add(listFile, Buffer.from(list));
    for (const path of paths) add(siteFolder + path, content(path));
    writeWhole(file, Buffer.alloc(2 * block));
    // Whoever restores it reads it in the same way, so no file is made that is refused there.
    return readArchive(file);
  } finally {
    closeSync(file);
  }
}
