// What a page says of its version. The expected values come from pins.json and Git, so that the pages
// and this test cannot share a wrong one.
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import pins from '../pins.json' with { type: 'json' };
import { section } from '../src/guide.mjs';
import { git } from '../src/processes.mjs';
import { rootAlone } from '../src/sources.mjs';

/** The commit of a pull request, if the section is built alone from one. It says itself which version it is for. */
function engineAlone() {
  const commit = process.env.DOCS_SECTION_ENGINE;
  if (!commit) return;
  const [, version] = /^\[workspace\.package\]\nversion = "([^"]+)"/m.exec(git(rootAlone('engine'), 'show', `${commit}:Cargo.toml`)) ?? assert.fail('No version of the engine');
  return { ...pins.engine, tag: `v${version}`, commit, texts: undefined };
}

/** @type {import('../src/sources.mjs').Pin} */
const { tag, commit, texts = commit } = engineAlone() ?? pins.engine;
const pinned = process.env.DOCS_TRIAL_ENGINE || texts;
/** The later commit that the texts come from, if there is one. */
export const later = pinned === commit ? undefined : pinned;
const engine = `Engine ${tag.slice(1)}`;
export const label = `${engine} · ${commit.slice(0, 8)}`;
// A page outside of a section, such as the start page, describes no version of a project.
export const printedOutside = `Documentation: ${process.env.DOCS_RELEASE ?? `not released · ${git('.', 'rev-parse', 'HEAD').slice(0, 8)}`}`;
const statements = [
  `${engine} · ${commit}`,
  ...later ? [`Text from commit ${later.slice(0, 8)}, later than the release`] : [],
  printedOutside,
];
export const printed = statements.join(' · ');

/** @param {import('cheerio').CheerioAPI} $ @param {string} file */
export function checkVersions($, file) {
  const footer = $('.guide-end > a[href$="/explore/scope/"], .guide-end > span').map((_, e) => $(e).text()).get();
  const inside = file.startsWith(section);
  assert.deepEqual(footer, inside ? statements : [printedOutside], `Wrong footer: ${file}`);
  assert.equal($('main .print-identity').text().trim(), inside ? printed : printedOutside, `Wrong line for print: ${file}`);
}

/** A page of the Rust reference has no footer. The line above its text names the release and nothing else.
 * @param {import('cheerio').CheerioAPI} $ @param {string} file */
export function checkReferenceVersion($, file) {
  const line = $('main > .guide-return');
  assert.equal(line.attr('data-revision'), commit, `Wrong commit: ${file}`);
  assert(line.text().endsWith(` · ${label}`), `Wrong version: ${file}`);
}

/** Take one part out of a good page at a time. @param {string} page @param {string} reference @param {string} start */
export function refuseWithoutVersion(page, reference, start) {
  const file = `${section}page`;
  /** @param {string} html @param {string} part @param {string} [text] */
  const without = (html, part, text) => {
    const $ = load(html);
    assert($(part).length, part);
    if (text === undefined) $(part).remove(); else $(part).text(text);
    return $;
  };
  checkVersions(load(page), file);
  checkVersions(load(start), 'index.html');
  // Neither can stand for the other: the start page is of no version, and a page of the engine is.
  assert.throws(() => checkVersions(load(page), 'index.html'), /Wrong footer/);
  assert.throws(() => checkVersions(load(start), file), /Wrong footer/);
  checkReferenceVersion(load(reference), 'reference');
  for (const part of ['.guide-end', '.guide-end > a[href$="/explore/scope/"]', '.guide-end > span:last-of-type']) {
    assert.throws(() => checkVersions(without(page, part), file), /Wrong footer/);
  }
  assert.throws(() => checkVersions(without(page, '.guide-end > span:last-of-type', 'Documentation: v0'), file), /Wrong footer/);
  assert.throws(() => checkVersions(without(page, '.print-identity'), file), /Wrong line for print/);
  assert.throws(() => checkVersions(without(page, '.print-identity', statements[0]), file), /Wrong line for print/);
  assert.throws(() => checkReferenceVersion(without(reference, '.guide-return'), 'x'), /Wrong commit/);
  assert.throws(() => checkReferenceVersion(without(reference, '.guide-return', 'Engine'), 'x'), /Wrong version/);
  console.log(`Every page of the engine and its print: ${printed}\nThe start page and the page for a wrong address: ${printedOutside}\nA page without its version and a footer without the documentation release refused`);
}
