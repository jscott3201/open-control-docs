import { join } from 'node:path';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { base, origin, repository, site } from './src/guide.mjs';
import { engineeringFiles } from './assemble.mjs';
import { publicApi } from './rustdoc.mjs';
import sitemap from '@astrojs/sitemap';
import { chapters } from './src/chapters.mjs';
import { sidebars } from './src/sections.mjs';
import { engine } from './src/sources.mjs';

export default defineConfig({
  site: origin,
  base: site,
  trailingSlash: 'always',
  // Two pages at one address are a mistake. Astro would only warn and drop one.
  prerenderConflictBehavior: 'error',
  // The checkouts hold thousands of files that no page watches.
  vite: { server: { watch: { ignored: ['**/sources/**'] } } },
  integrations: [engineeringFiles(),
    sitemap({
      filter: url => !url.startsWith(`${origin}${base}reference/`) || url.endsWith('/reference/'),
      customPages: chapters.map(c => origin + base + c.path),
    }), starlight({
    title: 'Open Control Docs',
    routeMiddleware: './src/section.ts',
    description: 'Run and test building control sequences from the terminal or inside a Rust host.',
    social: [{ icon: 'github', label: 'GitHub', href: repository }],
    logo: { src: './src/mark.svg' },
    favicon: '/mark.svg',
    // src/section.ts leaves only the column of its own section on a page.
    sidebar: sidebars,
    // The engine's own pages get the same marks on headings and code as the pages here.
    markdown: { processedDirs: [join(engine.root, 'docs')] },
    // Deep Rust indentation otherwise leaves no room to wrap at phone widths.
    // One set of code colours serves the light theme and high contrast, which asks for 7 to 1.
    expressiveCode: { defaultProps: { wrap: true, preserveIndent: false }, minSyntaxHighlightingColorContrast: 7 },
    customCss: ['./src/theme/theme.css', './src/guide.css'],
    components: {
      Hero: './src/Hero.astro', Footer: './src/Footer.astro', Banner: './src/Banner.astro',
      Search: './src/Search.astro', MarkdownContent: './src/Content.astro',
    },
  }), publicApi()],
});
