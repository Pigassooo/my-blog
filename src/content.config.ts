import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const articleFields = {
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  date: z.coerce.date(),
  tags: z.array(z.string().trim().min(1)).default([]),
};

const webLink = z.url({ protocol: /^https?$/ });

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '**/*.md' }),
  schema: z.object({
    ...articleFields,
    featured: z.boolean().default(false),
    role: z.string().trim().min(1).optional(),
    repoUrl: webLink.optional(),
    demoUrl: webLink.optional(),
  }),
});

const writing = defineCollection({
  loader: glob({ base: './src/content/writing', pattern: '**/*.md' }),
  schema: z.object(articleFields),
});

export const collections = { projects, writing };
