// Every page of the guide in a browser, at five widths and in both themes, whatever its text says: nothing is wider
// than the window, each link leads somewhere, and axe finds nothing. tests/production.mjs runs this at the
// pin, and tests/alone.mjs for the commit of a pull request.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { AxeBuilder } from '@axe-core/playwright';
import { assets, chapters as allChapters } from '../src/chapters.mjs';
import { base, book, guide, origin, revision, section, sidebar, site } from '../src/guide.mjs';
import { pagesOf } from '../src/list.mjs';
import { ensure } from '../src/mistakes.mjs';
import legacy from './book-v0.11.0.json' with { type: 'json' };
import { address, checkExternal, inAnotherSection } from './links.mjs';
import { printed, printedOutside } from './versions.mjs';

/** `chapters` are those that stand for all, and `destinations` the addresses that a link can have.
 * @typedef {{ local: string, chapters: string[], destinations: Set<string>, screenshots?: string,
 *   external: Set<string>, problems: string[] }} Look */

const routes = [site, ...pagesOf(guide.list).map(page => `${base}${page.address.slice(1)}`)];
// One page answers for every wrong address, above the engine's section and in it.
export const missingPaths = [`${site}absent/`, `${base}nested/absent/`];

/** Where a link of a page can lead: a page of the guide, an address of the old book, a file that goes with a chapter,
 * and the reference of the crate that a host uses. There is more in the built site, such as the reference of the
 * other crates, or /a/index.html for /a/. A link to that is a mistake. */
export function reviewedDestinations() {
  const api = readdirSync(`dist/${section}api/oce_api`).filter(file => file.endsWith('.html')).map(file => `${base}api/oce_api/${file}`);
  return new Set([...routes, ...[...Object.keys(legacy.pages), ...assets].map(address), ...api]);
}

/** The same for the commit of a pull request, with one kind more: a chapter that the old book did not have. The list
 * of the project names it, and a pull request that adds one links to it. */
export const destinationsAlone = () => new Set([...reviewedDestinations(), ...allChapters.map(chapter => address(chapter.path))]);

/** Follow the links of a page, as the browser reads them. @param {import('playwright').Page} page @param {Pick<Look, 'local'|'destinations'|'external'>} look */
export async function checkLinks(page, { local, destinations, external }) {
  const links = await page.locator('a[href]').evaluateAll(nodes =>
    nodes.map(node => ({ href: /** @type {HTMLAnchorElement} */ (node).href, citation: node.getAttribute('data-citation') })));
  const file = new URL(page.url()).pathname.slice(site.length);
  for (const { href, citation } of links) {
    const url = new URL(href);
    if (url.origin !== local) {
      checkExternal(file, url, citation ?? undefined);
      external.add(href);
      continue;
    }
    if (inAnotherSection(url.pathname.slice(site.length))) continue;
    // The 404's skip link targets the error document at the requested URL.
    const errorFragment = url.hash && missingPaths.includes(url.pathname) && page.url() === local + url.pathname;
    ensure(errorFragment || destinations.has(url.pathname), `Unknown route from ${file}: ${href}`);
    if (url.hash) {
      const found = await page.evaluate(async href => {
        const target = new URL(href);
        let destination = document;
        if (target.pathname !== location.pathname || target.search !== location.search) {
          const response = await fetch(target);
          if (!response.ok) throw new Error(`HTTP ${response.status}: ${href}`);
          destination = new DOMParser().parseFromString(await response.text(), 'text/html');
        }
        return !!destination.getElementById(decodeURIComponent(target.hash.slice(1)));
      }, href);
      assert(found, `Missing fragment: ${href}`);
    }
  }
}

/** @param {import('playwright').Browser} browser @param {Look} look @param {number} width @param {string} theme */
async function sweepPages(browser, look, width, theme) {
  const { local, chapters, screenshots, problems } = look;
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => {
    if (r.status() === 404 && missingPaths.some(path => r.url() === local + path) && r.request().isNavigationRequest()) return;
    if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`);
  });
  page.on('request', request => {
    if (!request.url().startsWith(local + site)) problems.push(`Request leaves the site: ${request.url()}`);
  });
  await page.goto(local + base);
  await page.locator('starlight-theme-select select:visible').first().selectOption(theme);
  for (const path of [...missingPaths, ...routes, ...chapters]) {
    const missing = missingPaths.includes(path);
    const response = await page.goto(local + path);
    assert.equal(response?.status(), missing ? 404 : 200, path);
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    const canonical = missing ? `${site}404.html` : path;
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), origin + canonical);
    assert.equal(await page.locator('h1').count(), 1);
    if (missing) {
      assert.equal(await page.locator('h1').innerText(), 'Page not found');
      const chapter = page.getByRole('link', { name: 'engineering book' });
      assert.equal(await chapter.getAttribute('href'), `${book}architecture.html`);
    }
    if (path.startsWith(base) && !missing) assert((await page.locator('body').textContent())?.includes(revision));
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.documentElement.scrollWidth > innerWidth;
    });
    if (overflow) problems.push(`${width} ${path} overflows`);
    const cut = await page.locator('.site-title span').last().evaluate(e => e.scrollWidth > e.clientWidth);
    if (cut) problems.push(`${width} ${path} cuts the site title`);
    if (width === 320 || width === 1440) {
      if (missing || theme === 'light') await checkLinks(page, look);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of violations) {
        problems.push(`${width} ${theme} ${path} ${v.id}: ${v.nodes[0]?.failureSummary} ${v.nodes[0]?.target}`);
      }
    }
    if (screenshots && [320, 390, 1440].includes(width)) {
      const name = canonical.slice(site.length).replaceAll('/', '-') || 'home-';
      await page.screenshot({ path: `${screenshots}/${name}${width}-${theme}.png`, fullPage: !chapters.includes(path) });
    }
  }
  console.log(`${width} ${theme}: ${routes.length + chapters.length} routes + ${missingPaths.length} wrong addresses`);
  if (width === 320) {
    await page.locator('.sl-menu-button').click();
    const last = sidebar[0]?.items.at(-1) ?? assert.fail('The left column is empty');
    await page.locator('#starlight__sidebar').getByRole('link', { name: last.label, exact: true }).click();
    assert.equal(new URL(page.url()).pathname, `${site}${last.slug}/`);
  }
  await context.close();
}

// Each width and theme has a browser context of its own, so several can run beside each other. The
// narrowest and the widest go first: they also run axe and follow the links, which takes longest.
/** @param {import('playwright').Browser} browser @param {Look} look */
export async function sweep(browser, look) {
  const waiting = [320, 1440, 390, 768, 1024].flatMap(width => ['light', 'dark'].map(theme => ({ width, theme })));
  const worker = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) await sweepPages(browser, look, next.width, next.theme);
  };
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));
}

/** @param {import('playwright').Browser} browser @param {Look} look @param {string[]} paths */
export async function printIdentity(browser, { local, screenshots }, paths) {
  const page = await browser.newPage();
  for (const path of paths) {
    await page.goto(local + path);
    const notice = page.locator('main .print-identity');
    assert(await notice.isHidden(), path);
    await page.emulateMedia({ media: 'print' });
    assert(await notice.isVisible(), path);
    assert.equal(await notice.innerText(), path === site ? printedOutside : printed);
    assert(await page.locator('main h1').isVisible());
    if (path === site) assert(await page.getByRole('table').isVisible());
    if (screenshots) await page.screenshot({ path: `${screenshots}/${path.split('/').at(-1) || 'home'}-print.png` });
    await page.emulateMedia({ media: 'screen' });
  }
  await page.close();
  console.log(`Print identity visible on ${paths.join(', ')}`);
}
