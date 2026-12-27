// The places of the Rust reference that the pages of a project name with {{api: path}}. The build makes
// the reference after the pages, so they are checked once it is there.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { pagesOf } from './list.mjs';
import { stop } from './mistakes.mjs';
import { limits, readText, replaceNames } from './names.mjs';

/** @param {import('./pages.mjs').Guide} guide @param {string} folder The reference that was just built. */
export function checkReferences({ project, projects, list }, folder) {
  // A file system that takes capitals for small letters would find pages that the published site has not.
  const files = new Set(readdirSync(folder, { recursive: true, encoding: 'utf8' }));
  /** @type {Map<string, Set<string>>} */
  const headings = new Map();
  /** @type {string[]} */
  const problems = [];
  for (const { file } of pagesOf(list)) {
    /** @param {number} line @param {string} message */
    const mistake = (line, message) => { problems.push(`${project.name}: ${file}:${line}: ${message}`); };
    for (const { line, page, id } of replaceNames(readText(join(project.root, file), limits.page), project, projects, mistake).references) {
      if (!files.has(page)) {
        mistake(line, `the Rust reference has no page ${page}`);
        continue;
      }
      if (!id) continue;
      const known = headings.get(page) ?? new Set(load(readFileSync(join(folder, page)))('[id]').map((_, element) => element.attribs.id).get());
      headings.set(page, known);
      if (!known.has(id)) mistake(line, `the page ${page} of the Rust reference has no heading #${id}`);
    }
  }
  if (problems.length) stop(problems, 'Pages that name something that is not in the Rust reference:');
}
