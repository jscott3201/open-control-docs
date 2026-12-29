// The section that was built alone from the commit of a pull request, tested without a word of its texts: what
// this repository repeats of them holds only at the pin, and a pull request in the project could not change it.
// section.mjs runs this file. docs/how-the-site-is-built.md lists what only the pin is tested for.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { verifyBuild } from '../rustdoc.mjs';
import { chapters } from '../src/chapters.mjs';
import { base, label, site } from '../src/guide.mjs';
import { alone } from '../src/identity.mjs';
import { counted } from './old-book.mjs';
import { checkReferences, readPages } from './references.mjs';
import { destinationsAlone, printIdentity, sweep } from './sweep.mjs';

assert(alone, 'This tests a section that is built alone. Run: node section.mjs');
verifyBuild('dist');
assert.equal(JSON.parse(readFileSync('dist/build.json', 'utf8')).build.alone, alone);
readPages();
const { documents, links, indexed, old } = checkReferences();
console.log(`${label}: ${documents} HTML documents, ${links.length} references, ${indexed.size} searchable; of the old book ${counted(old)}`);
// Compares every chapter with its Markdown. It is a program of its own, which runs when it is imported.
await import('./parity.mjs');

const server = await preview({ server: { host: '127.0.0.1', port: 46371 } });
try {
  const browser = await chromium.launch();
  // One chapter, one design note, and the pages that the site makes of all.
  const samples = [chapters.find(c => !c.historical), chapters.find(c => c.historical)].flatMap(chapter => chapter ? [chapter.path] : []);
  /** @type {import('./sweep.mjs').Look} */
  const look = { local: `http://127.0.0.1:${server.port}`, chapters: [...samples, 'quickstart.html', 'toc.html', 'print.html'].map(path => base + path),
    destinations: destinationsAlone(), screenshots: undefined, external: new Set(), problems: [] };
  try {
    await printIdentity(browser, look, [site, ...look.chapters]);
    await sweep(browser, look);
  } finally {
    await browser.close();
    for (const problem of new Set(look.problems)) console.error(problem);
  }
  assert.equal(look.problems.length, 0, 'The browser found the mistakes above');
} finally {
  await server.stop();
}
