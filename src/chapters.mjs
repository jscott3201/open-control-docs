import assert from 'node:assert/strict';
import { lstatSync, readFileSync } from 'node:fs';
import { guide } from './guide.mjs';
import { chapterAddress, listFile } from './list.mjs';

// Publication order is also the reading order of the printable reference.
const current = [
  'README', 'status-and-roadmap', 'product-contract', 'complete-frame-contract',
  'state-compatibility', 'compiled-schedule-blob', 'replay-record', 'authority-claims',
  'facade-contracts', 'architecture', 'execution-profile', 'verification-evidence',
  'strict-bit-evidence', 'cdl-coverage', 'cxf-round-trip', 'cxf-composite-subset',
  'host-responsibilities', 'ci-and-the-gate', 'benchmarks',
];
const archive = [
  'port-names', 'compiled-schedule-blob', 'authoring-layer', 'check', 'replay',
  'commissioning', 'funnel-window-time', 'diff', 'content-id', 'importer',
  'conditional-instances', 'vocabulary', 'vectors', 'conformance-kit',
  'vector-work-budget', 'vector-document-reuse', 'unit-spellings', 'reset-timing',
  'pulse-event-inputs', 'same-composite-relations', 'sample-trigger-negative-start',
  'stage-settled-state', 'restored-clock', 'stage-clock-policy', 'dwell-expiry-tolerance',
  'periodic-sample-index', 'runtime-warnings', 'registry-index', 'internal-nonfinite',
];

/** @param {string} file */
export function draftFiles(file) {
  const stat = lstatSync(file);
  assert(stat.isFile() && stat.size <= 65536, 'Expected a small regular draft manifest');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  assert(Array.isArray(data), 'Expected a draft slug array');
  for (const slug of data) {
    assert(typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug), 'Invalid draft slug');
  }
  assert.equal(new Set(data).size, data.length, 'Duplicate draft slug');
  return data.map(name => `docs/design/${name}.md`);
}
const list = guide?.list;
/** The files under docs/ that are neither a chapter nor served with one. */
export const drafts = list ? [listFile, ...list.pages.map(page => page.file),
  ...list.groups.flatMap(group => group.pages.map(page => page.file)), ...list.unpublished] : draftFiles('src/drafts.json');

// Titles come from the canonical first heading, including inline code.
export const chapters = [
  ...(list?.chapters ?? current.map(name => `docs/${name}.md`)).map(file => ({ file, historical: false })),
  ...(list?.archive ?? archive.map(name => `docs/design/${name}.md`)).map(file => ({ file, historical: true })),
].map(chapter => ({ ...chapter, path: chapterAddress(chapter.file).slice(1) }));
export const assets = list?.files ?? [
  'docs/authority-claims.json', 'docs/diagrams/architecture-seam.svg', 'docs/diagrams/pipeline.svg',
  ...['results.txt', 'simulate.py', 'om/InitPulse.mo', 'om/InitPulse_res.csv',
    'om/PulseReview.mo', 'om/PulseReview.Pilot_res.csv', 'om/PulseSemantics.mo',
    'om/PulseSemantics.Pilot_res.csv', 'om/SampleSemantics.mo',
    'om/SampleSemantics.Pilot_res.csv', 'om/fires.py', 'om/results.txt', 'om/run.sh',
  ].map(name => `docs/design/pulse-event-inputs/${name}`),
];
