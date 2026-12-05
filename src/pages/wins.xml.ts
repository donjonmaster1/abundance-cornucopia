// RSS feed of Abundance wins from the weekly scanner (see /wins/).
import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { getWins, WIN_LEVEL_LABELS } from '../lib/wins';
import { SITE } from '../site';

export const GET: APIRoute = (context) =>
  rss({
    title: `${SITE.name}: Abundance wins`,
    description: 'Federal, state and local actions on housing, energy, permitting and state capacity, found by a weekly scan.',
    site: context.site!,
    items: getWins({ limit: 100 }).map((win) => ({
      title: `${win.title} (${win.jurisdiction})`,
      link: win.url,
      pubDate: new Date(`${win.date}T00:00:00Z`),
      description: [win.summary, win.significance && `Why it matters: ${win.significance}`].filter(Boolean).join(' '),
      categories: [WIN_LEVEL_LABELS[win.level], ...win.topics],
    })),
    customData: '<language>en-us</language>',
  });
