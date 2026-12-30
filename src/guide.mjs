import { edition, short } from './identity.mjs';
import { citedBy } from './cited.mjs';
import { addressesOf, listFile, readList, sidebarOf } from './list.mjs';
import { readMoved } from './moved.mjs';
import { engine, projectOf, sources } from './sources.mjs';
export const { revision, version, release } = edition;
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
export const quickstart = 'crates/oce-api/examples/quickstart.rs';
// A local checkout for editing and a pull request may already have the next version.
export const { upgradeFrom, libraryPin } = citedBy(engine.tag.slice(1));

// They say themselves which version they are.
const project = { ...projectOf(engine), version: /** @type {string} */ (version), tag: edition.tag, reference: `${base}api/` };
const others = sources.filter(source => source !== engine).map(source => projectOf(source));
/** The pages of the engine, from its docs/site.json. @type {import('./pages.mjs').Guide} */
export const guide = {
  origin, site, section, project, list: readList(project),
  projects: new Map([project, ...others].map(entry => [entry.name, entry])),
  others: new Map(others.flatMap(other => other.files.has(listFile) ? [[`${other.name}/`, addressesOf(other)]] : [])),
};
/** The addresses of the engine's section that changed. */
export const moved = readMoved(project, guide.list);
export const sidebar = sidebarOf(guide.list, section, label);
/** The page that lists the chapters, as Starlight names it. */
export const chapterIndex = `${section}reference`;
