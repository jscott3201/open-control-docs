// The one place that reads YAML, which is only ever a workflow file. Starlight brings the parser; it is no
// package that this repository asks for by itself.
//
// GitHub reads the same file with another parser, and what counts is what that one sees. So a file is refused
// here if it has something on which the two are known to differ. That is a list of known differences and no
// proof that there are no others. It was compared with the reader that GitHub publishes, `YamlObjectReader` in
// actions/runner, on YamlDotNet 5.3.0.
import { createRequire, findPackageJSON } from 'node:module';
import { codeOf, ensure, stop } from './mistakes.mjs';

/** @returns {typeof import('yaml')} */
function parser() {
  try {
    return createRequire(findPackageJSON('@astrojs/starlight', import.meta.url) ?? '')('yaml');
  } catch (cause) {
    throw Error('The packages of this repository are missing. Run in it: npm ci', { cause });
  }
}

// GitHub's parser ends a line, and with it a comment, at a carriage return alone and at U+0085, U+2028 and U+2029
// too. This one does not, so what stands behind them would be a comment here and count there. The rest has no place
// in a YAML file, or can become part of the first key, as a byte order mark does. U+FFFD stands for bytes that are no
// UTF-8, such as those of a file in UTF-16.
const unreadable = /\r(?!\n)|[^\t\n\r\x20-\x7e\xa0-\u{d7ff}\u{e000}-\u{fffc}\u{10000}-\u{10ffff}]|[\u2028\u2029\ufeff]/u;

/** @param {string} text @param {string} file */
function requireCharacters(text, file) {
  const found = unreadable.exec(text);
  if (!found) return;
  const line = text.slice(0, found.index).split('\n').length;
  stop([`${file}:${line}: the character ${codeOf(found[0])}${found[0] === '\r' ? ' without a line feed behind it' : ''} cannot stand in a workflow, because GitHub can read it in another way`]);
}

/** Refuse a value that GitHub's parser reads in another way. @param {import('yaml').Scalar} node @param {string} text The whole file. */
function requireSameScalar({ type, range }, text) {
  const written = text.slice(...range ?? [0, 0]);
  // In braces, `?if: false` is the key `if` there, and `?if` here. `? :if` is an empty key there.
  if (type === 'PLAIN' && /^[?:]/.test(written)) throw Error(`"${written}" cannot start with ? or : without quotation marks`);
  // The parser here ends a text at a line that is indented less, and takes an escaped mark before it for the closing
  // one, without an error. GitHub's reads on to the next mark, so all that stands between would be text there.
  const closed = type === 'QUOTE_DOUBLE' ? /^"(?:[^"\\]|\\[^])*"$/ : type === 'QUOTE_SINGLE' ? /^'(?:[^']|'')*'$/ : /^/;
  if (!closed.test(written)) throw Error(`the text ${written} has no closing quotation mark before a line that is indented less. Close it on its own line`);
  // The two differ on the empty lines behind such an end of a line, and on the line feed that a block ends with.
  if (type === 'QUOTE_DOUBLE' && /\\\r?\n/.test(written)) throw Error('a line in quotation marks cannot end with \\');
  if (type?.startsWith('BLOCK') && !text.endsWith('\n')) throw Error('a file with a block of text needs a line feed at its end');
}

/** @param {(string|undefined)[]} names The keys of a map. One that is no plain value has no name. */
function requireOwnKeys(names) {
  const keys = new Set();
  for (const name of names) {
    if (name === undefined) throw Error('a key has to be a plain value, not an alias, a list or a map');
    const key = name.toLowerCase();
    if (keys.has(key)) throw Error(`the key "${name}" is there twice`);
    keys.add(key);
  }
}

/** Read a file as plain YAML 1.2. A key that is there twice is refused, in any case, and so are a key that is no
 * plain value, a directive, a tag that nobody knows, and aliases that would grow into very much.
 * @param {string} text @param {string} file The name for the message. @returns {unknown} */
export function readYaml(text, file) {
  const { isAlias, isMap, isNode, isScalar, parseDocument, visit } = parser();
  requireCharacters(text, file);
  ensure(!/^%/m.test(text), `${file}: a line cannot start with %, which would change how the rest is read`);
  try {
    // The parser compares each key with every other one, which takes minutes for a file of 1 MB. requireOwnKeys() does not.
    const document = parseDocument(text, { version: '1.2', merge: false, prettyErrors: false, uniqueKeys: false });
    for (const problem of [...document.errors, ...document.warnings]) throw problem;
    if (document.contents && !isMap(document.contents)) throw Error('a workflow is a map, with keys such as "on" and "jobs"');
    visit(document, (_, node) => {
      if (!isNode(node)) return;
      // GitHub's parser ends a name at another character, and reads what follows as the value.
      const anchor = isAlias(node) ? node.source : node.anchor;
      if (anchor && !/^[\w-]+$/.test(anchor)) throw Error(`the name of an anchor has only letters, digits, _ and -, not "${anchor}"`);
      if (isScalar(node)) requireSameScalar(node, text);
      if (isMap(node)) requireOwnKeys(node.items.map(({ key }) => isScalar(key) ? String(key.value ?? '') : undefined));
    });
    return document.toJS({ maxAliasCount: 100 });
  } catch (error) {
    return stop([`${file}: it is no plain YAML: ${/** @type {Error} */ (error).message}`]);
  }
}
