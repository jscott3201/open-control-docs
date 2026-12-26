import { edition } from './identity.mjs';
import { citedBy } from './cited.mjs';
import { engine } from './sources.mjs';
export const { revision, version, release, checkout, dependency } = edition;
export const { repository } = engine;
export const base = '/open-control-engine/';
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
    { label: 'Build from source', slug: 'start/install' },
    { label: 'Test an economizer', slug: 'start/sequence' },
    { label: 'Edit and replay a sequence', slug: 'start/workflow' },
    { label: 'Embed with Rust', slug: 'start/rust' },
  ] },
  { label: 'User guides', items: [
    { label: 'Find an oce-api method', slug: 'explore/api' },
    { label: 'Engine and host', slug: 'explore/design' },
    { label: 'Library and ontology', slug: 'explore/library' },
    { label: 'Release scope', slug: 'explore/scope' },
  ] },
  { label: 'Engineering and contribution', items: [
    { label: 'Reference chapters', slug: 'reference' },
    { label: 'Design archive', slug: 'archive' },
  ] },
];
