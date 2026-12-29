// What makes a page one of its section: the left column, the name in the header, the version in the title
// and the links at its end. src/sections.mjs has the sections of this site.

/** A section of the site: the pages of one project below `base`. `label` is its version, for a title and the
 * left column. `statements` are the lines about its version at the end of a page and in print. The first one
 * links to `about`.
 * @typedef {{ name: string, title: string, label: string, base: string, about: string,
 *   sidebar: ReturnType<typeof import('./list.mjs').sidebarOf>, links: { text: string, href: string }[],
 *   statements: (editing: boolean) => string[] }} Section */

/** The left columns of all sections, for Starlight's settings, which have only one: a group for each section.
 * @param {Section[]} sections */
export const columns = sections => sections.map(({ name, sidebar }) => ({ label: name, items: sidebar }));

/** The section that a page belongs to. The start page and the page for a wrong address belong to none.
 * @param {Section[]} sections @param {string} path */
export const sectionAt = (sections, path) => sections.find(({ base }) => path.startsWith(base));

/** Leave on a page only what belongs to its section.
 * @param {import('@astrojs/starlight/route-data').StarlightRouteData} route @param {Section} [section] */
export function enter(route, section) {
  if (!section) {
    Object.assign(route, { sidebar: [], hasSidebar: false, pagination: {} });
    return;
  }
  const { name, title, label, base } = section;
  const column = route.sidebar.find(entry => entry.label === name);
  if (column?.type !== 'group') throw Error(`The left column has no group for the section ${name}`);
  route.sidebar = column.entries;
  // Starlight found the page before and the page after in the columns of all sections, one behind the other.
  for (const side of /** @type {const} */ (['prev', 'next'])) {
    if (!route.pagination[side]?.href.startsWith(base)) route.pagination[side] = undefined;
  }
  route.siteTitle = title;
  route.siteTitleHref = base;
  for (const element of route.head) {
    if (element.tag === 'title') element.content = `${route.entry.data.title} | Open Control ${label}`;
    if (element.attrs?.property === 'og:site_name') element.attrs.content = title;
  }
}
