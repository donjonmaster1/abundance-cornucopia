// RSS feed of the site's own aggregated feed: titles, short excerpts and links to the
// originals (never full bodies, same as the /feed/ page).
import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { getFeedItems } from '../lib/feed';
import { SITE } from '../site';

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const GET: APIRoute = (context) =>
  rss({
    title: `${SITE.name}: latest posts`,
    description: 'The latest posts on Abundance topics from newsletters, blogs and think tanks, linked to the original.',
    site: context.site!,
    // RSS 2.0 <author> must be an email address, so names go in Dublin Core's dc:creator.
    xmlns: { dc: 'http://purl.org/dc/elements/1.1/' },
    items: getFeedItems({ limit: 100 }).map((item) => ({
      title: item.title,
      link: item.url,
      pubDate: new Date(item.published),
      description: item.excerpt,
      customData: `<dc:creator>${xmlEscape(item.author ?? item.source)}</dc:creator>`,
      categories: [item.source, ...item.topics],
    })),
    customData: '<language>en-us</language>',
  });
