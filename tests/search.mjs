// The search as a reader uses it. Pagefind shows the number of results first and loads each result by
// itself, in any order. So the first link that is there can be the second result, and a test that reads it
// fails by chance (jscott3201/open-control-engine#1409). results() waits until all of them are there.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import { errors } from 'playwright';
import { base, site } from '../src/guide.mjs';

/** Do something that starts a search, and wait until its results have settled: the search names their number
 * for this query, and none of those that it shows is still loading.
 * @param {import('playwright').Page} page @param {string} query @param {() => Promise<unknown>} act
 * @param {number} [limit] @returns {Promise<string[]>} The path of each result that is shown, in order. */
export async function results(page, query, act, limit = 15_000) {
  // A new search makes a new list. So the list of the one before gets a mark, and does not count.
  const earlier = 'data-earlier';
  await page.evaluate(name => document.querySelector('dialog .pagefind-ui__results')?.setAttribute(name, ''), earlier);
  await act();
  return settled(page, query, limit, earlier);
}

/** @param {import('playwright').Page} page @param {string} query @param {number} limit @param {string} [earlier] */
async function settled(page, query, limit, earlier) {
  try {
    await page.waitForFunction(({ query, earlier }) => {
      const message = document.querySelector('dialog .pagefind-ui__message')?.textContent?.trim() ?? '';
      if (message === `No results for ${query}`) return true;
      const list = document.querySelector('dialog .pagefind-ui__results');
      return /^[\d,]+ results? for /.test(message) && message.endsWith(` for ${query}`) && !!list?.children.length
        && !(earlier && list.hasAttribute(earlier)) && !list.querySelector('.pagefind-ui__loading');
    }, { query, earlier }, { timeout: limit });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    const state = await page.locator('dialog .pagefind-ui__message').allInnerTexts();
    const loading = await page.locator('dialog .pagefind-ui__result:has(.pagefind-ui__loading)').count();
    throw Error(`The results of the search for "${query}" did not settle in ${limit} ms: "${state}", ${loading} still loading`, { cause: error });
  }
  return shown(page);
}

/** @param {import('playwright').Page} page */
const shown = page => page.locator('dialog .pagefind-ui__results > li').evaluateAll(items => items.map(item =>
  new URL(/** @type {HTMLAnchorElement} */ (item.querySelector('a.pagefind-ui__result-link')).href).pathname));

/** All results, also those behind "Load more". @param {import('playwright').Page} page @param {string} query @param {string[]} first */
async function allResults(page, query, first) {
  let found = first;
  const more = page.locator('dialog .pagefind-ui__button');
  while (await more.count()) {
    await more.click();
    const now = await settled(page, query, 15_000);
    assert(now.length > found.length, `"Load more" showed nothing more for "${query}"`);
    found = now;
  }
  const count = await page.locator('dialog .pagefind-ui__message').innerText();
  assert.equal(Number(count.split(' ')[0].replaceAll(',', '')), found.length, query);
  return found;
}

/** Open the search of a page by keyboard and type. @param {import('playwright').Page} page @param {string} url
 * @param {string} query @param {number} [limit] */
export async function search(page, url, query, limit) {
  await page.goto(url);
  await page.locator('button[data-open-modal]').press('Enter');
  return results(page, query, () => page.locator('dialog input[type=text]').fill(query), limit);
}

/** The first result has to be this page. @param {import('playwright').Page} page @param {string} url
 * @param {string} query @param {string} expected @param {number} [limit] */
export async function checkFirst(page, url, query, expected, limit) {
  const [first] = await search(page, url, query, limit);
  assert.equal(first, expected, query);
}

/** Change what the search loads for each page. @param {import('playwright').Page} page
 * @param {(path: string, load: (path: string) => Promise<Buffer>) => Promise<Buffer>} answer */
export async function interceptResults(page, answer) {
  /** @type {Map<string, Buffer>} */
  const bodies = new Map();
  /** @param {Buffer} body */
  const pathOf = body => /"url":"([^"]*)"/.exec((body[0] === 0x1f ? gunzipSync(body) : body).toString())?.[1] ?? '';
  await page.route('**/pagefind/fragment/*', async route => {
    const response = await route.fetch();
    const body = await response.body();
    const path = pathOf(body);
    assert(path, 'The search loads something that names no page');
    bodies.set(path, body);
    const load = async (/** @type {string} */ wanted) => {
      for (let waited = 0; !bodies.has(wanted); waited += 20) {
        assert(waited < 5000, `The search did not load ${wanted}`);
        await sleep(20);
      }
      return /** @type {Buffer} */ (bodies.get(wanted));
    };
    await route.fulfill({ response, body: await answer(path, load) }).catch(() => { /* The page has gone. */ });
  });
}

/** The checks of this file have to notice a wrong order, and no late result may look like one.
 * @param {import('playwright').Browser} browser @param {string} local */
export async function searchControls(browser, local) {
  const [query, right] = ['architecture', '/engine/docs/architecture.html'];
  const expected = site + right.slice(1);
  /** @param {Parameters<typeof interceptResults>[1]} answer @param {(page: import('playwright').Page) => Promise<unknown>} verify */
  const withAnswers = async (answer, verify) => {
    const page = await browser.newPage();
    await interceptResults(page, answer);
    await verify(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.close();
  };
  /** @type {string[]} */
  let order = [];
  await withAnswers(async (path, load) => {
    if (path.endsWith(right)) await sleep(1500);
    return load(path);
  }, async page => {
    order = await search(page, local + base, query);
    assert.equal(order[0], expected);
  });
  // The data of the first and the second result change places, so the reader sees a wrong order.
  const second = order[1].slice(site.length - 1);
  await withAnswers((path, load) => load(path.endsWith(right) ? path.replace(right, second) : path.endsWith(second) ? path.replace(second, right) : path),
    page => assert.rejects(checkFirst(page, local + base, query, expected), { code: 'ERR_ASSERTION', actual: order[1], expected }));
  await withAnswers(async (path, load) => {
    if (path.endsWith(right)) await sleep(2500);
    return load(path);
  }, page => assert.rejects(checkFirst(page, local + base, query, expected, 1500), /^Error: The results of the search for "architecture" did not settle in 1500 ms: "\d+ results for architecture", 1 still loading$/));
  console.log('Search: a right result that comes 1.5 s late is accepted; a wrong order and results that do not settle are refused');
}

/** From the start page, the search covers the whole site, and only a section once it is narrowed.
 * @param {import('playwright').Browser} browser @param {string} local */
export async function narrowing(browser, local) {
  const page = await browser.newPage();
  const query = 'ontology';
  const first = await search(page, local + site, query);
  const all = await allResults(page, query, first);
  assert(all.includes(`${base}explore/library/`), `No page of the engine's section: ${all}`);
  assert(all.includes(site), 'The start page is not in the search');
  // By keyboard: the name of the filter, then the box of the section.
  await page.locator('dialog input[type=text]').focus();
  const box = page.getByRole('checkbox', { name: /^Engine \(\d+\)$/ });
  for (let stops = 0; !await box.evaluate(node => node === document.activeElement); stops++) {
    assert(stops < 3, 'The filter is not behind the field of the search');
    await page.keyboard.press('Tab');
  }
  assert(await box.evaluate(node => node.matches(':focus-visible') && getComputedStyle(node).outlineStyle === 'solid'), 'The filter shows no focus');
  const narrowed = await allResults(page, query, await results(page, query, () => page.keyboard.press('Space')));
  assert(await box.isChecked());
  assert.deepEqual(narrowed, all.filter(path => path.startsWith(base)));
  assert(narrowed.length && narrowed.length < all.length);
  // And back to the whole site.
  assert.deepEqual(await allResults(page, query, await results(page, query, () => box.press('Space'))), all);
  await page.close();
  console.log(`Search from the start page: ${all.length} results for "${query}", ${narrowed.length} of them in the engine's section, and only those when narrowed`);
}
