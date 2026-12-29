// Headings of the engine's old book that a later text has under another name. The pages that forward the old
// addresses are fixed and keep the name behind #, so the site gives the new heading the old name as well. While a
// page still has the old heading, its entry does nothing. tests/old-book.json has every name that has to work.

const checkedParameters = { 'parameter-values-the-engine-does-not-check-yet': 'parameter-values-that-are-checked-from-0150' };

/** For each page of the old book: the old name, and the one that the heading has now.
 * @type {Record<string, Record<string, string>>} */
export const moved = {
  'docs/host-responsibilities.html': checkedParameters,
  'print.html': checkedParameters,
};

/** Put the old names in front of the headings that replaced them.
 * @param {import('cheerio').CheerioAPI} $ @param {string} path The page's path in the old book. @param {typeof moved} [names] */
export function keepOldNames($, path, names = moved) {
  /** @param {string} id */
  const named = id => $('[id]').filter((_, element) => element.attribs.id === id).first();
  for (const [old, now] of Object.entries(names[path] ?? {})) {
    if (named(old).length) continue;
    const heading = named(now);
    if (!heading.is('h1,h2,h3,h4,h5,h6')) throw Error(`src/moved.mjs: ${path} has neither the heading #${old} nor #${now}, which replaced it`);
    heading.before($('<span>').attr('id', old));
  }
}
