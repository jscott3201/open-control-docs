import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { edition, short } from './identity.mjs';
import { citedBy } from './cited.mjs';
import { listFile, readList, sidebarOf } from './list.mjs';
import { engine, projectOf, sources } from './sources.mjs';
export const { revision, version, release, checkout, dependency } = edition;
/** The commit that the texts come from. Its code is that of the release. */
export const pinned = edition.texts ?? revision;
/** The version that the title of a page and the left column name. */
export const label = `${release} · ${short(revision)}`;
export const { repository } = engine;
export const site = '/open-control-docs/';
// Every address of the engine's section starts here. Below it, a page keeps the path that it had in
// the engine's own site: the pages that forward an old address rely on that.
export const section = 'engine/';
export const base = site + section;
export const origin = 'https://jscott3201.github.io';
export const source = `${repository}/blob/${pinned}/`;
export const book = `${base}docs/`;
export const sequence = 'crates/leverage/oce-author/tests/fixtures/text/econ_enable.oce';
export const vectors = 'crates/leverage/oce-cli/tests/fixtures/inputs/verify/econ.vectors.json';
export const quickstart = 'crates/oce-api/examples/quickstart.rs';
// A local checkout for editing may already have the next version.
export const { upgradeFrom, libraryPin } = citedBy(engine.local ? engine.tag.slice(1) : version);

/** @returns {import('./pages.mjs').Guide} */
function guideOfEngine() {
  // A local checkout for editing says itself which version it is.
  const project = { ...projectOf(engine), version: /** @type {string} */ (version), reference: `${base}api/` };
  const projects = new Map(sources.map(source => [source.name, source === engine ? project : projectOf(source)]));
  return { origin, site, section, project, projects, list: readList(project) };
}
// The engine's pages move into the engine with jscott3201/open-control-engine#1374. Until the pinned
// commit has a list, the pages under src/content/docs/engine/ and the lists here and in
// src/chapters.mjs stand in for it.
export const guide = existsSync(join(engine.root, listFile)) ? guideOfEngine() : undefined;
export const sidebar = guide ? sidebarOf(guide.list, section, label) : [
  { label, items: [
    { label: 'Build from source', slug: 'engine/start/install' },
    { label: 'Test an economizer', slug: 'engine/start/sequence' },
    { label: 'Edit and replay a sequence', slug: 'engine/start/workflow' },
    { label: 'Embed with Rust', slug: 'engine/start/rust' },
  ] },
  { label: 'User guides', items: [
    { label: 'Find an oce-api method', slug: 'engine/explore/api' },
    { label: 'Engine and host', slug: 'engine/explore/design' },
    { label: 'Library and ontology', slug: 'engine/explore/library' },
    { label: 'Release scope', slug: 'engine/explore/scope' },
  ] },
  { label: 'Engineering and contribution', items: [
    { label: 'Reference chapters', slug: 'engine/reference' },
    { label: 'Design archive', slug: 'engine/archive' },
  ] },
];
