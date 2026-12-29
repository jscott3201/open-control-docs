import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { commands, dependency } from './commands.mjs';

/** @param {string} root The engine's section of the built site. */
export function checkInstall(root) {
  for (const [slug, expected] of Object.entries(commands)) {
    const $ = load(readFileSync(join(root, 'start', slug, 'index.html')));
    const blocks = $('main pre code').toArray().map(e =>
      $(e).find('.ec-line .code').toArray().map(line => $(line).text()).join('\n'));
    if (slug === 'rust') {
      assert.equal(blocks.length, 5);
      assert(blocks.includes(dependency), 'Wrong dependency pin');
      blocks.splice(1); // The Quickstart, which the page includes from its file, the dependency and two examples.
    }
    assert.deepEqual(blocks.map(b => b.replace(/\n +/g, '\n')), expected.map(b => b.replace(/\n +/g, '\n')), `Wrong commands on the page start/${slug}`);
  }
}
