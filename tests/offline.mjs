// The files alone are the site. A browser opens it at its public address, and every request is
// answered from a directory, without a server or a network: `node tests/offline.mjs <directory>`.
// The same check fits a copy that is restored from a release (jscott3201/open-control-engine#1362).
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';
import { base, book, origin, site } from '../src/guide.mjs';

const root = resolve(process.argv[2] ?? 'dist');
const available = new Set(readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => relative(root, join(entry.parentPath, entry.name))));
const wrong = `${base}nested/absent/`;
/** @type {string[]} */
const problems = [];
const answered = new Set();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', error => problems.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(site.length) + (url.pathname.endsWith('/') ? 'index.html' : '');
    if (!url.href.startsWith(origin + site) || !available.has(path)) {
      if (url.pathname !== wrong) problems.push(`No file for ${url.href}`);
      return route.fulfill({ status: 404, path: join(root, '404.html') });
    }
    answered.add(path);
    await route.fulfill({ path: join(root, path) });
  });
  await page.goto(origin + site);
  await page.locator('main').getByRole('link', { name: 'Open Control Engine' }).click();
  await page.waitForURL(origin + base);
  await page.goto(`${origin}${book}architecture.html#the-crate-map`);
  assert.equal(await page.locator('#the-crate-map:target').count(), 1, 'Broken bookmark');
  await page.goto(`${origin}${base}?search=architecture`);
  await page.locator('dialog a[href*="docs/architecture.html"]').first().waitFor();
  await page.goto(`${origin}${base}api/oce_api/index.html?search=prepare_frame`);
  await page.locator('a.result-method').first().waitFor();
  assert.equal((await page.goto(origin + wrong))?.status(), 404);
  assert.equal(await page.locator('h1').innerText(), 'Page not found');
  await page.waitForLoadState('networkidle');
  assert.deepEqual(problems, []);
  console.log(`Without a server: start, bookmark, both searches and a wrong address, all from ${answered.size} of ${available.size} files`);
} finally {
  await browser.close();
}
