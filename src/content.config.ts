import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { guide } from './guide.mjs';
import { projectPages } from './pages.mjs';

export const collections = {
  docs: defineCollection({
    loader: guide ? projectPages(docsLoader(), guide) : docsLoader(),
    // A page of a project can have a layout of its own, from the list in src/list.mjs.
    schema: docsSchema({ extend: z.object({ layout: z.enum(['start']).optional() }) }),
  }),
};
