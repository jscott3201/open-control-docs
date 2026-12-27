import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
import { assets, chapters, drafts } from './src/chapters.mjs';
import { origin, section, site } from './src/guide.mjs';
import { git, toolEnvironment } from './src/processes.mjs';
import { engine, requireCleanCheckout, requirePinned, sources } from './src/sources.mjs';
import legacy from './tests/book-v0.11.0.json' with { type: 'json' };
import { verifyProbe } from './tests/literals.mjs';

export const fontLicence = '_astro/IBM-Plex-LICENSE.txt';

// The commit of this repository that builds the site.
export const builder = git('.', 'rev-parse', 'HEAD');

// What is built has to follow from the pinned commits and this repository's alone.
export function requireProductionInputs() {
  sources.forEach(requirePinned);
  requireCleanCheckout('.', builder);
}

function corpusDigest() {
  return execFileSync('python3', ['-B', '-c', `
import sys
sys.path.insert(0, 'scripts/docs')
from check_integrity import corpus_manifest, repository_root
print(corpus_manifest(repository_root())[1])
`], { cwd: engine.root, env: toolEnvironment(), encoding: 'utf8' }).trim();
}

/** @returns {import('astro').AstroIntegration} */
export function engineeringFiles() {
  let before = '';
  // An edit in a local checkout restarts the development server. The pinned one never changes.
  const edited = engine.local
    ? ['README.md', 'site/index.md', ...chapters.map(c => c.file), ...drafts].map(file => join(engine.root, file)) : [];
  return {
    name: 'engineering-files',
    hooks: {
      'astro:config:setup': ({ command, addWatchFile }) => {
        if (command === 'build') requireProductionInputs();
        for (const file of edited) addWatchFile(file);
      },
      // Vite watches nothing outside this repository by itself.
      'astro:server:setup': ({ server }) => { server.watcher.add(edited); },
      'astro:build:start': () => { before = corpusDigest(); },
      'astro:build:done': options => {
        assemble(options);
        assert.equal(corpusDigest(), before, 'Engineering source bytes changed during build');
        requireProductionInputs();
        options.logger.info(`Verified docs source SHA-256: ${before}`);
      },
    },
  };
}

/** @param {string} file */
function reserve(file) {
  assert(!existsSync(file), `Output collision: ${file}`);
  mkdirSync(dirname(file), { recursive: true });
}

// Astro's guide uses directory routes. Finish file routes before Starlight
// discovers documents for Pagefind, so search never sees a staging URL.
/** @param {{dir:URL}} options */
function assemble({ dir }) {
  const out = fileURLToPath(dir);
  for (const asset of assets) {
    const target = join(out, section, asset);
    reserve(target);
    copyFileSync(join(engine.root, asset), target);
  }
  // Astro writes the fonts to _astro/. Serve their licence beside them.
  const licence = join(out, fontLicence);
  reserve(licence);
  copyFileSync('src/theme/fonts/LICENSE.txt', licence);
  const paths = [...chapters.map(c => c.path), 'quickstart.html', 'print.html', 'toc.html'];
  for (const path of [...paths, 'index.html', '404.html']) {
    // The host shows the one 404.html at the root for every wrong address, in any section.
    const area = path === '404.html' ? '' : section;
    const target = join(out, area, path);
    const staged = paths.includes(path);
    const input = staged ? join(out, area, 'reference', path.replaceAll('/', '-'), 'index.html') : target;
    const $ = load(readFileSync(input, 'utf8'));
    if (process.env.CHECK_LITERALS && path === 'docs/authority-claims.html') verifyProbe($);
    if (process.env.CHECK_LITERALS && path === 'print.html') {
      const section = $('#authority-claims-and-supersession').closest('section');
      assert.equal(section.find('table').last().find('th').text(), 'Probe');
      section.find('table').last().remove();
    }
    if (staged || path === '404.html') {
      const url = origin + site + area + path;
      $('link[rel=canonical]').attr('href', url);
      $('meta[property="og:url"]').attr('content', url);
    }
    if (staged) {
      reserve(target);
      unlinkSync(input);
      rmdirSync(dirname(input));
    }
    const id = path === 'index.html' ? 'oce-title' : path === '404.html' ? 'document-not-found-404'
      : path === 'quickstart.html' ? 'embed-the-engine' : $('div.reference').attr('data-title-id');
    if (id) {
      $('h1').attr('id', id).wrapInner('<span id="_top" tabindex="-1"></span>');
    }
    // Old UI bookmarks land at the start of the new document, without
    // shipping the old interactive chrome or its scripts.
    if (path !== 'toc.html') {
      for (const id of legacy.chrome) $('main').prepend($('<span>').attr('id', id));
    }
    writeFileSync(target, $.html().replaceAll('\r', '&#13;'));
  }
}
