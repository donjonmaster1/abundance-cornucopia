import { readdirSync } from 'node:fs';
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Astro's reference() logs unknown slugs but doesn't fail the build, so we validate
// topic slugs against the files on disk instead. (In `npm run dev`, restart the
// server after adding a new topic file.)
const TOPIC_SLUGS = new Set(
  readdirSync('./src/content/topics')
    .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
    .map((f) => f.replace(/\.md$/, '')),
);
const topicSlug = z.string().refine((s) => TOPIC_SLUGS.has(s), {
  error: (issue) =>
    `Unknown topic "${String(issue.input)}". Valid topics: ${[...TOPIC_SLUGS].join(', ')}`,
});

// Files whose names start with "_" (e.g. _TEMPLATE.yaml) are ignored.
const people = defineCollection({
  loader: glob({ pattern: '**/[^_]*.yaml', base: './src/content/people' }),
  schema: ({ image }) =>
    z
      .object({
        name: z.string().min(1),
        affiliation: z.string().min(1),
        role: z.string().optional(),
        topics: z.array(topicSlug).default([]),
        bio: z.string().min(1).max(400),
        working_on: z
          .array(
            z.object({
              summary: z.string().min(1),
              source: z.url(), // required: every claim needs a public source
              as_of: z.coerce.date(), // required: every claim needs a date
            }),
          )
          .default([]),
        links: z
          .object({
            substack: z.url().optional(),
            website: z.url().optional(),
            bluesky: z.url().optional(),
            x: z.url().optional(),
          })
          .default({}),
        feed: z.url().optional(),
        // Path relative to the YAML file, e.g. ../../assets/people/jane-doe.jpg (Astro optimizes it).
        photo: image().optional(),
        photo_source: z.url().optional(), // page the photo came from; required with photo
        added: z.coerce.date(),
        placeholder: z.boolean().default(false), // test data; shown with a badge, delete before launch
      })
      .refine((p) => !p.photo || p.photo_source, {
        message: 'A `photo` needs a `photo_source` URL saying where it came from.',
      }),
});

const topics = defineCollection({
  loader: glob({ pattern: '**/[^_]*.md', base: './src/content/topics' }),
  schema: z.object({
    title: z.string().min(1),
    summary: z.string().min(1).max(200),
    parent: topicSlug.optional(),
    featured: z.boolean().default(false),
    // Feed posts whose title or excerpt contains one of these (whole word, case-insensitive;
    // ALL-CAPS keywords are case-sensitive) get tagged with this topic. Used by scripts/fetch-feeds.
    keywords: z.array(z.string().min(2)).default([]),
  }),
});

const LINK_TYPES = ['research', 'thinkpiece', 'legislation', 'data', 'explainer'] as const;

const links = defineCollection({
  loader: glob({ pattern: '**/[^_]*.yaml', base: './src/content/links' }),
  schema: z
    .object({
      title: z.string().min(1),
      url: z.url(),
      type: z.enum(LINK_TYPES),
      topics: z.array(topicSlug).min(1),
      authors: z.array(z.string()).default([]),
      publisher: z.string().optional(),
      date: z.coerce.date().optional(), // omit rather than guess
      jurisdiction: z.string().optional(),
      status: z.string().optional(),
      note: z.string().min(1),
    })
    .refine((l) => l.type !== 'legislation' || (l.jurisdiction && l.status), {
      message: 'Legislation links need both `jurisdiction` and `status`.',
    }),
});

export const collections = { people, topics, links };
