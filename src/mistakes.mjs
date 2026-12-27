// Text of a project can be part of a message. GitHub reads a line of a log that starts with :: as a
// command, and also ##[ in the middle of one. A terminal obeys control characters. So the messages
// about a project's list, its pages, its chapters and its landing page pass here. What the project's
// own programs and the tests print does not.

/** The characters that move the cursor, end a line or turn the direction of the text. */
export const unseen = /[\p{Control}\p{Bidi_Control}\u2028\u2029]/gu;

/** @param {string} character */
export const codeOf = character => `U+${Number(character.codePointAt(0)).toString(16).toUpperCase().padStart(4, '0')}`;

/** In code, also those that are not shown at all. Prose needs some of them, for a language or an emoji,
 * but a command would be copied with them. */
export const unseenInCode = /[\p{Control}\p{Bidi_Control}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;

/** Stop the build. Each problem takes one line, and a long one loses its middle. The error has no
 * cause: its text would be printed too.
 * @param {string[]} problems @param {string} [heading] @returns {never} */
export function stop(problems, heading) {
  const short = problems.map(problem => problem.length > 500 ? `${problem.slice(0, 300)} … ${problem.slice(-150)}` : problem);
  const lines = short.map(problem => problem.replace(unseen, character => `\\u{${character.charCodeAt(0).toString(16)}}`).replaceAll('##[', '#\\u{23}['));
  throw Error([...heading ? [heading] : [], ...lines].join('\n'));
}

/** Like assert, for a message with text of a project. @param {unknown} condition @param {string} problem @returns {asserts condition} */
export function ensure(condition, problem) {
  if (!condition) stop([problem]);
}
