// The sections of this site, in the order of the start page. A project gets an entry here when its pages are
// on the site.
import { columns, sectionAt } from './columns.mjs';
import { base, label, sidebar } from './guide.mjs';
import { edition, statements } from './identity.mjs';

/** @type {import('./columns.mjs').Section[]} */
export const sections = [{
  name: 'Engine', title: 'Open Control Engine', label, base, about: `${base}explore/scope/`, sidebar,
  links: [{ text: 'Guide home', href: base }, { text: 'Engineering contents', href: `${base}toc.html` }],
  statements: editing => statements(edition, editing),
}];

export const sidebars = columns(sections);
/** @param {string} path */
export const sectionOf = path => sectionAt(sections, path);
