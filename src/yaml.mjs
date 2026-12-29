// The one place that reads YAML, which is only ever a workflow file. Starlight brings the parser; it is no
// package that this repository asks for by itself.
import { createRequire, findPackageJSON } from 'node:module';
import { stop } from './mistakes.mjs';

/** @returns {typeof import('yaml')} */
function parser() {
  try {
    return createRequire(findPackageJSON('@astrojs/starlight', import.meta.url) ?? '')('yaml');
  } catch (cause) {
    throw Error('The packages of this repository are missing. Run in it: npm ci', { cause });
  }
}

/** Read a file as GitHub does. What is no plain YAML is refused, such as a key that is there twice, and so are
 * aliases that would grow into very much. @param {string} text @param {string} file The name for the message. @returns {unknown} */
export function readYaml(text, file) {
  const { parseDocument } = parser();
  try {
    const document = parseDocument(text, { version: '1.2', merge: false, prettyErrors: false });
    if (document.errors.length) throw document.errors[0];
    return document.toJS({ maxAliasCount: 100 });
  } catch (error) {
    return stop([`${file}: it is no plain YAML: ${/** @type {Error} */ (error).message}`]);
  }
}
