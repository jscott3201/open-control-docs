// The line of an item in a source file. GitHub opens a file at a line and knows no names, so a chapter
// that links to `frame.rs#prepare` gets the address `frame.rs#L12`. The commit is fixed, and so is the line.
import { extname } from 'node:path';

/** What is no code, for each kind of file: comments and texts. Without its end, one goes on to the end of
 * the file. `NAME` stands for the item. Only a comment in a comment of Rust is not known.
 * @type {Record<string, { hidden: RegExp, declared: string }>} */
const kinds = {
  '.rs': {
    hidden: /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|(?<!\w)[bc]?r(#*)"[\s\S]*?(?:"\1|$)|"(?:[^"\\]|\\[\s\S])*(?:"|$)|'(?:\\.[^'\n]*|[^\\'\n])'/gu,
    declared: String.raw`^[ \t]*(?:pub(?:\([^()\n]*\))?[ \t]+)?(?:(?:const|async|unsafe|extern[ \t]+"[^"\n]*")[ \t]+)*(?:fn|struct|enum|union|trait|mod|type|const|static(?:[ \t]+mut)?)[ \t]+NAME\b|^[ \t]*macro_rules[ \t]*![ \t]*(?:r#)?NAME\b`,
  },
  '.py': {
    hidden: /#.*|("""|''')(?:[^\\]|\\[\s\S])*?(?:\1|$)|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'/g,
    declared: String.raw`^[ \t]*(?:(?:async[ \t]+)?def|class)[ \t]+NAME\b|^NAME[ \t]*(?::(?=[ \t]*\S)|=(?!=))`,
  },
  '.sh': {
    hidden: /\\[\s\S]|(?<![^\s;|&(])#.*|\$'(?:[^'\\]|\\[\s\S])*(?:'|$)|'[^']*(?:'|$)|"(?:[^"\\]|\\[\s\S])*(?:"|$)|(?<!<)<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1(?=[\s;|&)<>]).*\n(?:(?!\t*\2(?:\n|$)).*(?:\n|$))*/g,
    declared: String.raw`^[ \t]*(?:function[ \t]+NAME(?:[ \t]*\(\))?|NAME[ \t]*\(\))[ \t]*(?:[{(]|$)|^(?:readonly[ \t]+|export[ \t]+|declare(?:[ \t]+-[A-Za-z]+)*[ \t]+)?NAME=`,
  },
};

/** Spaces in place of a text, with its lines. @param {string} text */
const blank = text => text.replace(/[^\n]/g, ' ');

/** Leave out what the macros of a Rust file write. @param {string} code */
function withoutMacros(code) {
  let [result, end] = ['', 0];
  for (const { 0: head, index } of code.matchAll(/macro_rules\s*!\s*(?:r#)?\w+\s*[{([]/g)) {
    if (index < end) continue;
    const start = index + head.length;
    result += code.slice(end, start);
    end = start;
    for (let depth = 1; end < code.length && depth; end++) depth += '{(['.includes(code[end]) ? 1 : '})]'.includes(code[end]) ? -1 : 0;
    result += blank(code.slice(start, end));
  }
  return result + code.slice(end);
}

/** Can a link name an item of this file? @param {string} file */
export const hasItems = file => extname(file) in kinds;

/** The lines that declare an item, from 1. @param {string} file @param {string} text @param {string} name @returns {number[]} */
export function linesOf(file, text, name) {
  if (!/^[A-Za-z_]\w*$/.test(name)) return [];
  const { hidden, declared } = kinds[extname(file)];
  const visible = text.replace(hidden, blank);
  const code = extname(file) === '.rs' ? withoutMacros(visible) : visible;
  return [...code.matchAll(RegExp(declared.replaceAll('NAME', name), 'gm'))].map(({ index }) => code.slice(0, index).split('\n').length);
}
