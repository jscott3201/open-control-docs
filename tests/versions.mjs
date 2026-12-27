// What a page says of its version. The expected values come from pins.json and Git, so that the pages
// and this test cannot share a wrong one.
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import pins from '../pins.json' with { type: 'json' };
import { git } from '../src/processes.mjs';

/** @type {import('../src/sources.mjs').Pin} */
const { tag, commit, texts = commit } = pins.engine;
const pinned = process.env.DOCS_TRIAL_ENGINE || texts;
/** The later commit that the texts come from, if there is one. */
export const later = pinned === commit ? undefined : pinned;
const engine = `Engine ${tag.slice(1)}`;
export const label = `${engine} · ${commit.slice(0, 8)}`;
const statements = [
  `${engine} · ${commit}`,
  ...later ? [`Text from commit ${later.slice(0, 8)}, later than the release`] : [],
  `Documentation: ${process.env.DOCS_RELEASE ?? `not released · ${git('.', 'rev-parse', 'HEAD').slice(0, 8)}`}`,
];
export const printed = statements.join(' · ');

/** @param {import('cheerio').CheerioAPI} $ @param {string} file */
export function checkVersions($, file) {
  const footer = $('.guide-end > a[href$="/explore/scope/"], .guide-end > span').map((_, e) => $(e).text()).get();
  assert.deepEqual(footer, statements, `Wrong footer: ${file}`);
  assert.equal($('main .print-identity').text().trim(), printed, `Wrong line for print: ${file}`);
}

/** A page of the Rust reference has no footer. The line above its text names the release and nothing else.
 * @param {import('cheerio').CheerioAPI} $ @param {string} file */
export function checkReferenceVersion($, file) {
  const line = $('main > .guide-return');
  assert.equal(line.attr('data-revision'), commit, `Wrong commit: ${file}`);
  assert(line.text().endsWith(` · ${label}`), `Wrong version: ${file}`);
}

/** Take one part out of a good page at a time. @param {string} page @param {string} reference */
export function refuseWithoutVersion(page, reference) {
  /** @param {string} html @param {string} part @param {string} [text] */
  const without = (html, part, text) => {
    const $ = load(html);
    assert($(part).length, part);
    if (text === undefined) $(part).remove(); else $(part).text(text);
    return $;
  };
  checkVersions(load(page), 'page');
  checkReferenceVersion(load(reference), 'reference');
  for (const part of ['.guide-end', '.guide-end > a[href$="/explore/scope/"]', '.guide-end > span:last-of-type']) {
    assert.throws(() => checkVersions(without(page, part), part), /Wrong footer/);
  }
  assert.throws(() => checkVersions(without(page, '.guide-end > span:last-of-type', 'Documentation: v0'), 'x'), /Wrong footer/);
  assert.throws(() => checkVersions(without(page, '.print-identity'), 'x'), /Wrong line for print/);
  assert.throws(() => checkVersions(without(page, '.print-identity', statements[0]), 'x'), /Wrong line for print/);
  assert.throws(() => checkReferenceVersion(without(reference, '.guide-return'), 'x'), /Wrong commit/);
  assert.throws(() => checkReferenceVersion(without(reference, '.guide-return', 'Engine'), 'x'), /Wrong version/);
  console.log(`Every page and its print: ${printed}\nA page without its version and a footer without the documentation release refused`);
}
