import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { enter } from './columns.mjs';
import { sectionOf } from './sections.mjs';

// Every page passes here before Starlight draws it. A page of a section gets that section's left column, name
// and version. The components find the section in `locals`.
export const onRequest = defineRouteMiddleware(({ url, locals }) => {
  locals.section = sectionOf(url.pathname);
  enter(locals.starlightRoute, locals.section);
});
