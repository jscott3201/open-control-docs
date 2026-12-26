import { edition } from './identity.mjs';
import { citedBy } from './cited.mjs';
import { engine } from './sources.mjs';
export const { revision, version, release, checkout, dependency } = edition;
export const { repository } = engine;
export const site = '/open-control-docs/';
// Every address of the engine's section starts here. Below it, a page keeps the path that it had in
// the engine's own site: the pages that forward an old address rely on that.
export const section = 'engine/';
export const base = site + section;
export const origin = 'https://jscott3201.github.io';
export const source = `${repository}/blob/${revision}/`;
export const book = `${base}docs/`;
export const sequence = 'crates/leverage/oce-author/tests/fixtures/text/econ_enable.oce';
export const vectors = 'crates/leverage/oce-cli/tests/fixtures/inputs/verify/econ.vectors.json';
export const quickstart = 'crates/oce-api/examples/quickstart.rs';
// A local checkout for editing may already have the next version.
export const { upgradeFrom, libraryPin } = citedBy(engine.local ? engine.tag.slice(1) : version);
export const sidebar = [
  { label: `${release} · ${revision.slice(0, 8)}`, items: [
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
