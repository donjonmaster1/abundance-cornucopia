// Feed items are generated into src/data/feed.json by scripts/fetch-feeds (M4).
// Until that file exists, every feed list is simply empty.

export interface FeedItem {
  id: string;
  title: string;
  url: string;
  author?: string;
  source: string;
  published: string; // ISO date-time
  excerpt?: string;
  topics: string[];
}

const files = import.meta.glob<FeedItem[]>('../data/feed.json', { eager: true, import: 'default' });
const all: FeedItem[] = (Object.values(files)[0] ?? [])
  .slice()
  .sort((a, b) => b.published.localeCompare(a.published));

export function getFeedItems(opts: { topic?: string; limit?: number } = {}): FeedItem[] {
  const items = opts.topic ? all.filter((i) => i.topics.includes(opts.topic!)) : all;
  return opts.limit ? items.slice(0, opts.limit) : items;
}
