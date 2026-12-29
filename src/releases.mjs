// The table of versions on the start page. Its values come from pins.json and from the files in which a
// pinned release names the versions of the other projects. Nothing of it is written by hand. Those files
// belong to another repository, so each value has to have exactly the form that it has today.
import { parseList } from './list.mjs';
import { short, textsFrom } from './identity.mjs';
import { stop } from './mistakes.mjs';
import { findFile, readText } from './names.mjs';

/** @typedef {import('./sources.mjs').Project} Project */
/** @typedef {{ version: string, commit: string }} Release */
/** What a release names of another project. `note` compares it with the version of that project here.
 * @typedef {{ text: string, commit: string, href: string, differs: boolean, note: string }} Named */
/** `texts` says which later commit the texts of a release come from, if there is one.
 * @typedef {{ title: string, release?: { version: string, commit: string, href: string, texts?: string }, names: Named[],
 *   documentation: { href: string, text: string, here: boolean } }} Row */

/** The three projects in the order of the start page. `live` is where a project without a section here has its
 * documentation. */
export const projects = {
  engine: { title: 'Open Control Engine', live: { text: 'Its guide', href: 'https://jscott3201.github.io/open-control-engine/' } },
  library: { title: 'Open Control Library', live: { text: 'Its book', href: 'https://jscott3201.github.io/open-control-library/' } },
  ontology: { title: 'Open Control Ontology', live: { text: 'Its repository', href: 'https://github.com/jscott3201/open-control-ontology' } },
};

/** The most that is read of each file. The first has 41 bytes today, the second 491,611 and the third 2,740. */
const files = /** @type {const} */ ({
  engine: ['ENGINE_PIN', 100], index: ['registry.json', 5_000_000], ontology: ['routines/ontology/ontology-pins.json', 100_000],
});
const forms = { commit: /^[0-9a-f]{40}$/, version: /^\d{1,9}\.\d{1,9}\.\d{1,9}$/, tag: /^v\d{1,9}\.\d{1,9}\.\d{1,9}$/ };

/** Read a file of the project, and name it in every mistake. @template T @param {Project} project
 * @param {readonly [string, number]} file @param {(text: string) => T} take @returns {T} */
function reading(project, [file, limit], take) {
  try {
    return take(readText(findFile(project, file), limit));
  } catch (error) {
    return stop([`${project.name}: ${file}: ${/** @type {Error} */ (error).message}`]);
  }
}

/** Take one value out of data that can have any form. @param {unknown} data @param {string[]} path @param {RegExp} form */
function valueAt(data, path, form) {
  const value = path.reduce((/** @type {any} */ at, key) => at !== null && typeof at === 'object' && Object.hasOwn(at, key) ? at[key] : undefined, data);
  if (typeof value !== 'string' || !form.test(value)) throw Error(`${path.join('.')} does not have the form ${form}`);
  return value;
}

/** The versions of the engine and the ontology that a release of the library names. ENGINE_PIN has only a
 * commit. The version of that commit stands in the index of all rules.
 * @param {Project} library @returns {{ engine: Release, ontology: Release }} */
export function namedBy(library) {
  const commit = reading(library, files.engine, text => valueAt({ commit: text.replace(/\n$/, '') }, ['commit'], forms.commit));
  const version = reading(library, files.index, text => valueAt(parseList(text), ['engine_version'], forms.version));
  const ontology = reading(library, files.ontology, text => {
    const data = parseList(text);
    valueAt(data, ['oco', 'repository'], /^jscott3201\/open-control-ontology$/);
    return { version: valueAt(data, ['oco', 'release'], forms.tag).slice(1), commit: valueAt(data, ['oco', 'commit'], forms.commit) };
  });
  return { engine: { version, commit }, ontology };
}

/** @param {string} name @param {Release} named @param {Project} [here] The same project, at its pin here. */
function compare(name, { version, commit }, here) {
  if (!here) return { differs: false, note: '' };
  if (here.version !== version) return { differs: true, note: `Another version than on this site, which has ${name} ${here.version}.` };
  return { differs: false, note: here.commit === commit ? 'The same release as on this site.'
    : `The same version as on this site, but not the commit of its release, ${short(here.commit)}.` };
}

/** @param {Map<string, Project>} pinned The projects of pins.json. @param {Pick<import('./columns.mjs').Section, 'title'|'base'>[]} sections @returns {Row[]} */
export function versionTable(pinned, sections) {
  for (const name of pinned.keys()) if (!Object.hasOwn(projects, name)) stop([`pins.json: the start page does not know the project ${name}`]);
  const [engine, library, ontology] = ['engine', 'library', 'ontology'].map(name => pinned.get(name));
  const named = library && namedBy(library);
  /** @type {Named[]} */
  const names = named ? [
    { text: `Engine ${named.engine.version}`, commit: short(named.engine.commit), href: `${engine?.repository}/commit/${named.engine.commit}`, ...compare('Engine', named.engine, engine) },
    { text: `Ontology ${named.ontology.version}`, commit: short(named.ontology.commit), href: `${projects.ontology.live.href}/commit/${named.ontology.commit}`, ...compare('Ontology', named.ontology, ontology) },
  ] : [];
  return Object.entries(projects).map(([name, { title, live }]) => {
    const project = pinned.get(name);
    const section = sections.find(section => section.title === title);
    return {
      title, names: name === 'library' ? names : [],
      ...project && { release: { version: project.version, commit: short(project.commit), href: `${project.repository}/releases/tag/${project.tag}`,
        ...project.pinned !== project.commit && { texts: textsFrom(project.pinned) } } },
      documentation: section ? { href: section.base, text: 'On this site', here: true } : { ...live, here: false },
    };
  });
}
