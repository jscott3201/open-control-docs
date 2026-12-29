// The line of an item in a source file. GitHub opens a file at a line and knows no names, so a chapter
// that links to `frame.rs#prepare` gets the address `frame.rs#L12`. The commit is fixed, and so is the line.
import { extname } from 'node:path';

/** What is no code, for each kind of file: comments and texts. One without its end goes on to the end of the
 * file, or of the line where the language ends it there. So no search starts over, and the time grows with
 * the length of the file. `NAME` stands for an item. Only a comment in a comment of Rust is not known.
 * @type {Record<string, { hidden: RegExp, declared: string }>} */
const kinds = {
  '.rs': {
    hidden: /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|(?<!\w)[bc]?r(#*)"[\s\S]*?(?:"\1|$)|"[^"\\]*(?:\\[\s\S][^"\\]*)*(?:"|\\?$)|'(?:\\[^\n][^'\n]*|[^\\'\n])'/gu,
    declared: String.raw`^[ \t]*(?:pub(?:\([^()\n]*\))?[ \t]+)?(?:(?:const|async|unsafe|extern[ \t]+"[^"\n]*")[ \t]+)*(?:fn|struct|enum|union|trait|mod|type|const|static(?:[ \t]+mut)?)[ \t]+NAME|^[ \t]*macro_rules[ \t]*![ \t]*(?:r#)?NAME`,
  },
  '.py': {
    hidden: /#[^\n]*|("""|''')[^\\]*?(?:\\[\s\S][^\\]*?)*(?:\1|\\?$)|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"?|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'?/g,
    declared: String.raw`^[ \t]*(?:(?:async[ \t]+)?def|class)[ \t]+NAME|^NAME[ \t]*(?::(?=[ \t]*\S)|=(?!=))`,
  },
  '.sh': {
    hidden: /\\[\s\S]|(?<![^\s;|&(])#[^\n]*|\$'[^'\\]*(?:\\[\s\S][^'\\]*)*(?:'|\\?$)|'[^']*(?:'|$)|"[^"\\]*(?:\\[\s\S][^"\\]*)*(?:"|\\?$)|(?<!<)<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1(?=[\s;|&)<>])[^\n]*(?:\n(?!\t*\2(?:\n|$))[^\n]*)*/g,
    declared: String.raw`^[ \t]*(?:function[ \t]+NAME(?:[ \t]*\(\))?|NAME[ \t]*\(\))[ \t]*(?:[{(]|$)|^(?:readonly[ \t]+|export[ \t]+|declare(?:[ \t]+-[A-Za-z]+)*[ \t]+)?NAME=`,
  },
};

/** Spaces in place of what is no code. Its lines stay, and so do the quotes of a text, because `extern "C" fn`
 * and `name: "Type"` need them. @param {string} found */
const blank = found => found.replace(/^[/\\#<]/.test(found) ? /[^\n]/g : /[^\n"']/g, ' ');

/** Leave out what the macros of a Rust file write. @param {string} code */
function withoutMacros(code) {
  let [result, end] = ['', 0];
  for (const { 0: head, index } of code.matchAll(/macro_rules\s*!\s*(?:r#)?\w+\s*[{([]/g)) {
    if (index < end) continue;
    const start = index + head.length;
    result += code.slice(end, start);
    end = start;
    for (let depth = 1; end < code.length && depth; end++) depth += '{(['.includes(code[end]) ? 1 : '})]'.includes(code[end]) ? -1 : 0;
    result += code.slice(start, end).replace(/[^\n]/g, ' ');
  }
  return result + code.slice(end);
}

/** Can a link name an item of this file? @param {string} file */
export const hasItems = file => extname(file) in kinds;

/** The names that a file declares, each in the line that declares it, and nothing else. It is never longer
 * than the file, so a build can keep it. @param {string} file @param {string} text */
export function namesIn(file, text) {
  const { hidden, declared } = kinds[extname(file)];
  const visible = text.replace(hidden, blank);
  const code = extname(file) === '.rs' ? withoutMacros(visible) : visible;
  /** One entry for each line up to the last name. @type {string[]} */
  const names = [];
  let [line, next] = [1, code.indexOf('\n')];
  for (const found of code.matchAll(RegExp(declared.replaceAll('NAME', String.raw`([A-Za-z_]\w*)`), 'gm'))) {
    for (; next >= 0 && next < found.index; next = code.indexOf('\n', next + 1)) line++;
    while (names.length < line - 1) names.push('');
    names.push(found[1] ?? found[2] ?? found[3]);
  }
  return names.join('\n');
}

/** How often a file declares an item, and the first line that does, from 1. @param {string} names What `namesIn` gave. @param {string} name */
export function findItem(names, name) {
  if (!/^\w+$/.test(name)) return { count: 0, line: 0 };
  const lines = `\n${names}\n`;
  const first = lines.indexOf(`\n${name}\n`);
  let count = 0;
  for (let at = first; at >= 0; at = lines.indexOf(`\n${name}\n`, at + 1)) count++;
  let line = 0;
  for (let at = lines.indexOf('\n'); at >= 0 && at <= first; at = lines.indexOf('\n', at + 1)) line++;
  return { count, line };
}
