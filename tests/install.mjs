import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { quickstart } from '../src/guide.mjs';
import { engine } from '../src/sources.mjs';
import { commands, dependency } from './commands.mjs';

// Every code block of a page, in its order. The Quickstart is the file that the page includes. The two
// examples behind the dependency are written out here, like the commands.
const pages = {
  ...commands,
  rust: [...commands.rust, readFileSync(join(engine.root, quickstart), 'utf8').trimEnd(), dependency,
    `let (report, _model) = engine.load_cxf(&cxf_bytes)?;
for warning in &report.warnings {
    eprintln!("{}: {}", warning.code, warning.message);
}`,
    `let completed = engine.execute_frame(prepared)?;
for warning in completed.diagnostics() {
    eprintln!("{}: {}", warning.block, warning.message);
}`],
};

/** What a page shows in its blocks, and what their buttons copy. @param {string} slug @param {string} page */
function verify(slug, page) {
  const $ = load(page);
  const expected = pages[/** @type {keyof typeof pages} */ (slug)];
  const shown = $('main pre code').toArray().map(e =>
    $(e).find('.ec-line .code').toArray().map(line => $(line).text().replace(/\n$/, '')).join('\n'));
  assert.deepEqual(shown, expected, `Wrong code on the page start/${slug}`);
  // The button has U+007F in place of each line end.
  const copied = $('main button[data-code]').toArray().map(e => e.attribs['data-code'].replaceAll('\u007f', '\n'));
  assert.deepEqual(copied, expected, `Wrong code to copy on the page start/${slug}`);
}

/** @param {string} root The engine's section of the built site. */
export function checkInstall(root) {
  /** @param {string} slug */
  const read = slug => readFileSync(join(root, 'start', slug, 'index.html'), 'utf8');
  for (const slug of Object.keys(pages)) verify(slug, read(slug));

  /** @param {string} slug @param {(blocks: import('cheerio').Cheerio<any>, $: import('cheerio').CheerioAPI) => void} change @param {RegExp} [message] */
  const refuses = (slug, change, message = /Wrong code on the page/) => {
    const $ = load(read(slug));
    const before = $.html();
    change($('main .expressive-code'), $);
    assert.notEqual($.html(), before, 'The example changes nothing');
    assert.throws(() => verify(slug, $.html()), message);
  };
  /** @param {number} block @param {string} from @param {string} to @returns {(blocks: import('cheerio').Cheerio<any>, $: import('cheerio').CheerioAPI) => void} */
  const line = (block, from, to) => (blocks, $) => {
    const found = blocks.eq(block).find('.ec-line .code').filter((_, e) => $(e).text().trimEnd() === from);
    assert(found.length, from);
    found.last().text(to);
  };
  // An indented end of a here-document no longer ends it.
  refuses('workflow', line(2, 'CSV', '  CSV'));
  refuses('rust', (blocks, $) => { blocks.eq(1).find('.ec-line').slice(1).remove(); $(blocks.eq(1)).find('.code').text('fn main() {}'); });
  refuses('rust', (blocks, $) => { const other = blocks.eq(2).clone(); $(other).find('.code').last().text('oce-api = { tag = "v0.0.0" }'); blocks.eq(4).after(other); });
  refuses('rust', line(2, dependency.split('\n')[1], 'oce-api = { tag = "v0.0.0" }'));
  refuses('rust', blocks => { blocks.eq(4).after(blocks.eq(2)); });
  for (const block of [3, 4]) refuses('rust', line(block, '}', '};'));
  for (const block of [0, 1, 2, 3, 4]) refuses('rust', blocks => { blocks.eq(block).find('button').attr('data-code', 'x'); }, /Wrong code to copy/);
  console.log('Code of the four start pages, shown and copied: exact; an indented here-document, another Quickstart, a second or moved dependency, a changed example and a changed button refused');
}
