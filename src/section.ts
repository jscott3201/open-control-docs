import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { base, release, revision } from './guide.mjs';

// A page of the engine's section has the engine's name in the header, which leads to the start of
// that section, and its title says which version it describes. Other pages keep the site's name.
export const onRequest = defineRouteMiddleware(({ url, locals }) => {
  if (!url.pathname.startsWith(base)) return;
  const name = 'Open Control Engine';
  const route = locals.starlightRoute;
  route.siteTitle = name;
  route.siteTitleHref = base;
  for (const element of route.head) {
    if (element.tag === 'title') {
      element.content = `${route.entry.data.title} | Open Control ${release} · ${revision.slice(0, 8)}`;
    }
    if (element.attrs?.property === 'og:site_name') element.attrs.content = name;
  }
});
