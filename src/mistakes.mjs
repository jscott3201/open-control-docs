// Text of a project can be part of a message. GitHub reads a line of a log that starts with :: as a
// command, and a terminal obeys control characters. So every message about a project passes here.

/** The characters that move the cursor, end a line or turn the direction of the text. */
export const unseen = /[\p{Control}\p{Bidi_Control}\u2028\u2029]/gu;

/** @param {string} character */
export const codeOf = character => `U+${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

/** Stop the build. Each problem takes one line. The error has no cause: its text would be printed too.
 * @param {string[]} problems @param {string} [heading] @returns {never} */
export function stop(problems, heading) {
  const lines = problems.map(problem => problem.replace(unseen, character => `\\u{${character.charCodeAt(0).toString(16)}}`));
  throw Error([...heading ? [heading] : [], ...lines].join('\n'));
}
