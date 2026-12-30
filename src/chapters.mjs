// The engine's chapters and design notes, from its docs/site.json. Publication order is also the reading
// order of the printable reference. Titles come from the first heading, including inline code.
import { guide } from './guide.mjs';
import { chapterAddress, listFile, movedFile, pagesOf } from './list.mjs';

const { list } = guide;
/** The files under docs/ that are neither a chapter nor served with one. */
export const drafts = [listFile, ...guide.project.files.has(movedFile) ? [movedFile] : [], ...pagesOf(list).map(page => page.file), ...list.unpublished];

export const chapters = [
  ...list.chapters.map(file => ({ file, historical: false })),
  ...list.archive.map(file => ({ file, historical: true })),
].map(chapter => ({ ...chapter, path: chapterAddress(chapter.file).slice(1) }));
export const assets = list.files;
