/**
 * Feed ingestion (M4). Run with `npm run fetch-feeds`.
 *
 * Reads src/data/feeds.yaml plus each person's `feed` field, fetches every feed with a
 * timeout, normalizes items to FeedItem, tags them with topics, merges with the existing
 * src/data/feed.json, dedupes by URL and keeps the newest MAX_ITEMS.
 *
 * Only titles, links, dates and short plain-text excerpts are stored. Never full bodies.
 * A failing feed logs a warning and keeps its previously fetched items.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import Parser from 'rss-parser';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const ROOT = join(import.meta.dirname, '..');
const FEEDS_FILE = join(ROOT, 'src/data/feeds.yaml');
const OUT_FILE = join(ROOT, 'src/data/feed.json');
const PEOPLE_DIR = join(ROOT, 'src/content/people');
const TOPICS_DIR = join(ROOT, 'src/content/topics');

const MAX_ITEMS = 500;
const PER_FEED_LIMIT = 15; // newest items taken from each feed per run
const MAX_AGE_DAYS = 365;
const EXCERPT_CHARS = 280;
const TIMEOUT_MS = 20_000;
const CONCURRENCY = 6;
const USER_AGENT = 'AbundanceHub-FeedFetcher/1.0 (RSS reader; fetches every 3 hours)';

interface FeedItem {
  id: string;
  title: string;
  url: string;
  author?: string;
  source: string;
  person?: string;
  published: string;
  excerpt?: string;
  topics: string[];
}

// ── Config ──────────────────────────────────────────────────────────────────

const topicFiles = readdirSync(TOPICS_DIR).filter((f) => f.endsWith('.md') && !f.startsWith('_'));
const topicSlugs = new Set(topicFiles.map((f) => f.replace(/\.md$/, '')));
const topicSlug = z.string().refine((s) => topicSlugs.has(s), {
  error: (issue) => `Unknown topic "${String(issue.input)}"`,
});

const FeedSource = z.object({
  name: z.string().min(1),
  url: z.url(),
  person: z.string().optional(),
  topics: z.array(topicSlug).default([]),
  filter: z.boolean().default(false),
});
type FeedSource = z.infer<typeof FeedSource>;

function loadSources(): FeedSource[] {
  const sources = z.array(FeedSource).parse(parseYaml(readFileSync(FEEDS_FILE, 'utf8')));
  const byUrl = new Map(sources.map((s) => [s.url, s]));
  for (const s of sources) {
    if (s.person && !existsSync(join(PEOPLE_DIR, `${s.person}.yaml`))) {
      throw new Error(`feeds.yaml: "${s.name}" references unknown person "${s.person}"`);
    }
  }

  // Each person's `feed` becomes a source too (or attaches the person to an existing one).
  for (const file of readdirSync(PEOPLE_DIR).filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))) {
    const person = parseYaml(readFileSync(join(PEOPLE_DIR, file), 'utf8')) as { name: string; feed?: string };
    if (!person.feed) continue;
    const slug = file.replace(/\.yaml$/, '');
    const existing = byUrl.get(person.feed);
    if (existing) existing.person ??= slug;
    else byUrl.set(person.feed, { name: person.name, url: person.feed, person: slug, topics: [], filter: false });
  }
  return [...byUrl.values()];
}

/** One regex per topic, built from the `keywords` in each topic's frontmatter. */
function loadTopicMatchers(): { slug: string; re: RegExp[] }[] {
  return topicFiles.map((file) => {
    const fm = readFileSync(join(TOPICS_DIR, file), 'utf8').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    const keywords: string[] = (parseYaml(fm)?.keywords as string[] | undefined) ?? [];
    const re = keywords.map((k) => {
      const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const caseSensitive = k === k.toUpperCase() && /[A-Z]/.test(k); // acronyms like NEPA, ADU
      return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, caseSensitive ? '' : 'i');
    });
    return { slug: file.replace(/\.md$/, ''), re };
  });
}

// ── Normalization ───────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function plainText(html = ''): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}

/** Drop tracking params and fragments so the same post dedupes across feeds. */
function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|ref$|source$|r$|publication_id$|post_id$|isFreemail$|triedRedirect$)/.test(key)) {
        u.searchParams.delete(key);
      }
    }
    return u.toString();
  } catch {
    return raw;
  }
}

const parser = new Parser({ timeout: TIMEOUT_MS });

async function fetchSource(
  source: FeedSource,
  matchers: ReturnType<typeof loadTopicMatchers>,
  personNames: Map<string, string>,
): Promise<FeedItem[]> {
  const res = await fetch(source.url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const feed = await parser.parseString(await res.text());

  const cutoff = Date.now() - MAX_AGE_DAYS * 86_400_000;
  const items: FeedItem[] = [];
  for (const it of feed.items) {
    const link = it.link?.trim();
    const dateStr = it.isoDate ?? it.pubDate;
    const published = dateStr ? new Date(dateStr) : undefined;
    if (!link || !it.title || !published || Number.isNaN(published.getTime())) continue;
    if (published.getTime() < cutoff || published.getTime() > Date.now() + 86_400_000) continue;

    const title = plainText(it.title);
    const excerptSource = it.contentSnippet || it.summary || it.content || '';
    const excerpt = truncate(plainText(excerptSource), EXCERPT_CHARS) || undefined;

    const haystack = `${title} ${excerpt ?? ''}`;
    const matched = matchers.filter((m) => m.re.some((re) => re.test(haystack))).map((m) => m.slug);
    if (source.filter && matched.length === 0) continue;

    const url = canonicalUrl(link);
    const rawAuthor = (it as { creator?: string; author?: string }).creator ?? (it as { author?: string }).author;
    items.push({
      id: createHash('sha1').update(url).digest('hex').slice(0, 16),
      title,
      url,
      author: plainText(rawAuthor) || (source.person ? personNames.get(source.person) : undefined),
      source: source.name,
      person: source.person,
      published: published.toISOString(),
      excerpt,
      topics: [...new Set([...source.topics, ...matched])].sort(),
    });
  }
  return items
    .sort((a, b) => b.published.localeCompare(a.published))
    .slice(0, PER_FEED_LIMIT);
}

/** Run `fn` over `items` with at most `limit` in flight. */
async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const sources = loadSources();
  const matchers = loadTopicMatchers();
  const personNames = new Map(
    readdirSync(PEOPLE_DIR)
      .filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))
      .map((f) => [f.replace(/\.yaml$/, ''), (parseYaml(readFileSync(join(PEOPLE_DIR, f), 'utf8')) as { name: string }).name]),
  );

  console.log(`Fetching ${sources.length} feeds…`);
  const results = await mapPool(sources, CONCURRENCY, (s) => fetchSource(s, matchers, personNames));

  const fresh: FeedItem[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => {
    const s = sources[i];
    if (r.status === 'fulfilled') {
      fresh.push(...r.value);
      console.log(`  ok    ${s.name} (${r.value.length})`);
    } else {
      failed.push(s.name);
      const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
      console.warn(`  WARN  ${s.name}: ${msg}`);
    }
  });

  // Merge with previous output so a temporarily failing feed keeps its items.
  // Items from sources no longer configured are dropped.
  const activeNames = new Set(sources.map((s) => s.name));
  const previous: FeedItem[] = existsSync(OUT_FILE) ? JSON.parse(readFileSync(OUT_FILE, 'utf8')) : [];
  const byUrl = new Map<string, FeedItem>();
  for (const item of previous) if (activeNames.has(item.source)) byUrl.set(item.url, item);
  for (const item of fresh) byUrl.set(item.url, item); // fresh wins

  const cutoff = new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString();
  const merged = [...byUrl.values()]
    .filter((i) => i.published >= cutoff)
    .sort((a, b) => b.published.localeCompare(a.published))
    .slice(0, MAX_ITEMS);

  const json = `${JSON.stringify(merged, null, 2)}\n`;
  const before = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, 'utf8') : '';
  if (json !== before) writeFileSync(OUT_FILE, json);

  console.log(
    `\n${merged.length} items written (${fresh.length} fetched, ${sources.length - failed.length}/${sources.length} feeds ok)` +
      (json === before ? ' — no changes.' : '.'),
  );
  if (failed.length === sources.length) {
    console.error('Every feed failed; check network access.');
    process.exit(1);
  }
}

await main();
