// The start page of the built site. The expected values are read here again, from pins.json and from the
// files of the pinned library, so that the page and this test cannot share a wrong one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pins from '../pins.json' with { type: 'json' };
import { base } from '../src/guide.mjs';
import { later } from './versions.mjs';

/** @param {string} file */
const ofLibrary = file => readFileSync(`sources/library/${file}`, 'utf8');
/** The documentation that is live today, as the README of this repository names it. */
const live = { library: 'https://jscott3201.github.io/open-control-library/', ontology: 'https://github.com/jscott3201/open-control-ontology' };

/** The cells of the table of versions, row by row. @param {import('cheerio').CheerioAPI} $ */
export function cellsOf($) {
  const table = $('.versions').clone();
  table.find('li').prepend(' ');
  return table.find('tbody tr').toArray().map(row => $(row).children().toArray().map(cell => $(cell).text().replace(/\s+/g, ' ').trim()));
}

/** @param {import('cheerio').CheerioAPI} $ */
export function checkStart($) {
  assert.deepEqual($('.paths > a').map((_, a) => a.attribs.href).get(), [base, live.library, live.ontology], 'The three projects on the start page');
  const [engine, library, ontology] = cellsOf($);
  const version = pins.engine.tag.slice(1);
  assert.deepEqual(engine, ['Open Control Engine', `${version} · commit ${pins.engine.commit.slice(0, 8)}${later ? ` Text from commit ${later.slice(0, 8)}, later than the release` : ''}`, 'On this site']);
  assert.deepEqual(ontology, ['Open Control Ontology', 'No version pinned here', 'Its repository']);
  assert.equal(library[0], 'Open Control Library');
  assert.equal(library[2], 'Its book, not yet on this site');
  const pin = ofLibrary('ENGINE_PIN').trim();
  const [, named] = /"engine_version": "([^"]+)",\s*"schema"/.exec(ofLibrary('registry.json')) ?? assert.fail('The index names no engine');
  const { oco } = JSON.parse(ofLibrary('routines/ontology/ontology-pins.json'));
  assert(library[1].startsWith(`${pins.library.tag.slice(1)} · commit ${pins.library.commit.slice(0, 8)} Made with Engine ${named} · commit ${pin.slice(0, 8)}. `), library[1]);
  assert(library[1].endsWith(` Made with Ontology ${oco.release.slice(1)} · commit ${oco.commit.slice(0, 8)}`), library[1]);
  assert.equal(library[1].includes('Another version than on this site'), named !== version, library[1]);
  assert.deepEqual($('.versions a').map((_, a) => a.attribs.href).get(), [
    `${pins.engine.repository}/releases/tag/${pins.engine.tag}`, base,
    `${pins.library.repository}/releases/tag/${pins.library.tag}`, `${pins.engine.repository}/commit/${pin}`, `${live.ontology}/commit/${oco.commit}`, live.library,
    live.ontology,
  ]);
}
