import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import pins from '../pins.json' with { type: 'json' };

// Read the pin itself here, so that the pages and this test cannot share a wrong value.
const { tag, commit } = pins.engine;
const version = tag.slice(1);
const checkout = 'the annotated release tag.';
const target = `Engine ${version}, commit`;
const label = `Engine ${version} · ${commit}`;

/** @param {string} install @param {string} scope */
function verify(install, scope) {
  const page = load(install);
  const text = page('main').text().replace(/\s+/g, ' ');
  assert(text.includes(`Use a POSIX shell at the root of a checkout containing ${checkout}`), 'Wrong checkout prose');
  assert(text.includes(`The last line should print ${commit}.`), 'Wrong expected SHA');
  assert(text.includes(`Expect oce ${version}.`), 'Wrong CLI version');
  const limits = load(scope);
  assert(limits('main').text().replace(/\s+/g, ' ').includes(`These guides target ${target} ${commit}.`), 'Wrong scope target');
  assert.equal(limits('.print-identity').text().trim(), label, 'Wrong scope label');
  assert.equal(limits('.guide-end a[href$="/explore/scope/"]').text(), label, 'Wrong scope footer');
}

/** @param {string} root */
export function checkProse(root) {
  const install = readFileSync(join(root, 'start/install/index.html'), 'utf8');
  const scope = readFileSync(join(root, 'explore/scope/index.html'), 'utf8');
  verify(install, scope);
  const limits = load(scope)('main').text().replace(/\s+/g, ' ');
  const library = load(readFileSync(join(root, 'explore/library/index.html')))('main').text().replace(/\s+/g, ' ');
  const api = load(readFileSync(join(root, 'explore/api/index.html')))('main').text().replace(/\s+/g, ' ');
  assert(api.includes('Inspect semantic_interface() for ordered evidence and compare the CLI views.'));
  assert(limits.includes('inventory reports and offline binding decisions'));
  assert(limits.includes('migration checklist for changed results'));
  assert(library.includes('plan lifetime and revalidation before reusing'));
  assert.throws(() => verify(install.replace(checkout, 'another checkout'), scope), /Wrong checkout prose/);
  assert.throws(() => verify(install.replaceAll(commit, 'wrong'), scope), /Wrong expected SHA/);
  assert.throws(() => verify(install.replace(`oce ${version}`, 'oce wrong'), scope), /Wrong CLI version/);
  assert.throws(() => verify(install, scope.replace(`Engine ${version}</strong>, commit`, 'another target')), /Wrong scope target/);
  const print = load(scope);
  print('.print-identity').text('wrong');
  assert.throws(() => verify(install, print.html()), /Wrong scope label/);
  const footer = load(scope);
  footer('.guide-end a[href$="/explore/scope/"]').text('wrong');
  assert.throws(() => verify(install, footer.html()), /Wrong scope footer/);
  console.log(`Rendered ${label}: CLI version, checkout prose, scope and mismatch controls passed`);
}
