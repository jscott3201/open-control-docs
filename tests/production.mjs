import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { apiJourney } from './api-journey.mjs';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base, book, site } from '../src/guide.mjs';
import { address } from './links.mjs';
import { otherEngine } from './fixture.mjs';
import { checkFirst, narrowing, searchControls } from './search.mjs';
import { checkLinks, destinationsAlone, missingPaths, printIdentity, reviewedDestinations, sweep } from './sweep.mjs';
import { themeChecks } from './theme.mjs';

const chapters = [`${book}architecture.html`, `${book}design/replay.html`, `${base}quickstart.html`, `${base}toc.html`, `${base}print.html`];
const screenshots = process.env.DOCS_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const warning = await otherEngine();
const server = await preview({ server: { host: '127.0.0.1', port: 46371 } });
const local = `http://127.0.0.1:${server.port}`;
/** @type {import('./sweep.mjs').Look} */
const look = { local, chapters, destinations: reviewedDestinations(), screenshots, external: new Set(), problems: [] };
const { external, problems } = look;

/** @param {import('playwright').Page} page */
async function checkFragmentControls(page) {
  // Exercise the actual link collector with two different documents, without
  // introducing a deliberately broken link into the published page.
  const sequence = `${local}${base}start/sequence/`;
  await page.goto(`${local}${base}start/install/`);
  assert.equal(await page.locator('#exercise-both-decisions').count(), 0);
  assert.equal(await page.locator('#check-the-revision').count(), 1);
  await page.evaluate(href => {
    const link = document.createElement('a');
    link.id = 'fragment-control';
    link.href = href;
    document.body.append(link);
  }, `${sequence}#exercise-both-decisions`);
  await checkLinks(page, look);
  const missing = `${sequence}#check-the-revision`;
  await page.locator('#fragment-control').evaluate((link, href) => link.setAttribute('href', href), missing);
  await assert.rejects(checkLinks(page, look), { message: `Missing fragment: ${missing}` });
  console.log('Cross-page fragments: destination-only accepted, source-only rejected');
  // These are files of the site, and still nothing that a page links to.
  const [wrong, right] = [['api/oce_model/index.html', 'start/install/index.html', 'index.html/', 'build.json'], ['api/oce_api/index.html', 'start/install/', 'docs/index.html', '']];
  for (const destinations of [look.destinations, destinationsAlone()]) {
    for (const [paths, accepted] of /** @type {const} */ ([[wrong, false], [right, true]])) {
      for (const path of paths) {
        const href = local + base + path;
        await page.locator('#fragment-control').evaluate((link, address) => link.setAttribute('href', address), href);
        const checked = checkLinks(page, { ...look, destinations });
        await (accepted ? checked : assert.rejects(checked, { message: `Unknown route from engine/start/install/: ${href}` }));
      }
    }
  }
  console.log(`${look.destinations.size} addresses that a link can have: ${wrong.length} others refused, though the site has the files`);
}

/** @param {import('playwright').Browser} browser */
async function journeys(browser) {
  const page = await browser.newPage();
  await page.goto(local + site);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('href'), '#_top');
  await page.keyboard.press('Enter');
  // Every link of the start page in its order, from the keyboard alone, and then into the engine's section.
  const links = await page.locator('main a[href]').evaluateAll(nodes => nodes.map(node => /** @type {HTMLAnchorElement} */ (node).href));
  assert(links.length > 8, `Only ${links.length} links on the start page`);
  for (const href of links) {
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').evaluate(node => /** @type {HTMLAnchorElement} */ (node).href), href);
  }
  await page.locator('main .paths a').first().press('Enter');
  await page.waitForURL(local + base);
  await page.getByRole('link', { name: 'All projects' }).press('Enter');
  await page.waitForURL(local + site);
  await page.goto(local + base);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('href'), '#_top');
  await page.keyboard.press('Enter');
  await page.getByText('Start from source').focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(`${local}${base}start/install/`);
  await page.locator('button[data-open-modal]').press('Enter');
  await page.locator('dialog input[type=text]').fill('hysteresis');
  await page.locator(`dialog a[href*="/start/sequence/"]`).first().press('Enter');
  await page.waitForURL(/\/start\/sequence\//);
  await page.reload();
  assert(await page.getByRole('heading', { level: 1 }).isVisible());
  for (const path of missingPaths) {
    assert.equal((await page.goto(local + path))?.status(), 404);
    await page.getByText('Return to the guide').click();
    await page.waitForURL(local + base);
  }
  await checkFragmentControls(page);
  await page.goto(`${local}${base}?search=historical+replay+design`);
  await page.locator('dialog a[href*="/archive/"]').first().press('Enter');
  await page.waitForURL(/\/archive\//);
  await page.getByRole('link', { name: 'Historical replay API', exact: true }).press('Enter');
  await page.waitForURL(local + book + 'design/replay.html');
  await page.reload();
  assert(await page.locator('.history').isVisible());
  for (const [query, expected] of [['test an economizer', 'start/sequence/'], ['architecture', 'docs/architecture.html']]) {
    await checkFirst(page, local + base, query, base + expected);
    assert.equal(await page.locator('dialog a[href*="/docs/design/"]').count(), 0);
    await page.locator('dialog .pagefind-ui__result-link').first().press('Enter');
    await page.waitForURL(url => url.pathname === base + expected);
  }
  console.log('Legacy search, archive journey, task and architecture ranking passed');
  const plain = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 360, height: 800 } });
  await plain.goto(local + site);
  // Without scripts too, a phone shows the table with every cell inside the window.
  assert.equal(await plain.getByRole('row').count(), 4);
  assert.equal(await plain.getByRole('rowheader', { name: 'Open Control Library' }).count(), 1);
  for (const cell of await plain.locator('.versions tbody :is(th, td)').all()) {
    const box = await cell.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 360 && box.width > 200, `A cell of the table of versions: ${JSON.stringify(box)}`);
  }
  await plain.getByRole('link', { name: 'Run a sequence' }).click();
  await plain.waitForURL(local + base);
  await plain.getByText('Start from source').click();
  await plain.locator('main').getByText('test an economizer', { exact: true }).first().click();
  assert((await plain.locator('main').innerText()).includes('cool_outside_air'));
  await plain.getByRole('link', { name: 'Engineering contents', exact: true }).click();
  await plain.locator('main').getByRole('link', { name: 'Embed the engine' }).press('Enter');
  await plain.waitForURL(local + base + 'quickstart.html');
  await plain.locator('blockquote a').press('Enter');
  await plain.waitForURL(local + book + 'host-responsibilities.html');
  await plain.locator('.chapter-links').getByText('Print all').press('Enter');
  await plain.waitForURL(local + base + 'print.html');
  await plain.locator('.oce-actions a').first().press('Enter');
  await plain.waitForURL(local + base + 'quickstart.html');
  await plain.locator('.guide-end').getByText('Engineering contents').press('Enter');
  await plain.waitForURL(local + base + 'toc.html');
  await plain.locator('main ol').getByText('Architecture', { exact: true }).click();
  assert.equal(new URL(plain.url()).pathname, book + 'architecture.html');
  await plain.goto(local + book + 'architecture.html#the-crate-map');
  await plain.reload();
  assert(await plain.locator('#the-crate-map:target').isVisible());
  const table = plain.locator('.reference table').first();
  await table.scrollIntoViewIfNeeded();
  await table.press('ArrowRight', { delay: 250 });
  assert(await table.evaluate(node => node.scrollLeft > 0));
  await plain.locator('.guide-end').getByText('Guide home').click();
  assert.equal(plain.url(), local + base);
  for (const [file, id] of [
    ['index.html', 'choose-path'], ['quickstart.html', 'embed-the-engine'],
    ['404.html', 'document-not-found-404'], ['print.html', 'historical-replay-api'],
  ]) {
    const url = `${local}${address(file)}#${id}`;
    assert.equal((await plain.goto(url))?.status(), 200, url);
    assert(await plain.locator(`#${id}:target`).isVisible(), url);
  }
  console.log('Mobile menu, keyboard, Pagefind, reload, 404 and no-script journey passed');
}

try {
  const browser = await chromium.launch();
  try {
    await themeChecks(browser, local, screenshots, warning);
    await apiJourney(browser, local, screenshots);
    await printIdentity(browser, look, [site, `${base}print.html`, `${book}architecture.html`]);
    await searchControls(browser, local);
    await narrowing(browser, local);
    await journeys(browser);
    await sweep(browser, look);
    if (process.env.CHECK_EXTERNAL) {
      for (const href of external) {
        const response = await fetch(href, { signal: AbortSignal.timeout(20000) });
        console.log(response.status, href);
        if (!response.ok) problems.push(`${response.status} ${href}`);
        await response.body?.cancel();
      }
    }
  } finally {
    await browser.close();
    for (const problem of new Set(problems)) console.error(problem);
  }
  assert.equal(problems.length, 0);
} finally {
  await server.stop();
}
