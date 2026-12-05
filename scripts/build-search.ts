/**
 * Builds the Pagefind search index into dist/pagefind (M7). Runs after `astro build`
 * as part of `npm run build`.
 *
 * Two kinds of records, all tagged with a `Type` filter:
 *  - Pages: person, topic and about pages (BaseLayout's `searchType` prop marks them with
 *    data-pagefind-body and their Type).
 *  - Custom records for things that live on list pages or off-site: feed posts, wins and
 *    curated resources. Their URLs point at the original source, so a result goes straight
 *    to it, same as clicking the item on /feed/, /wins/ or a topic page.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pagefind from 'pagefind';
import { parse as parseYaml } from 'yaml';
import type { FeedItem } from '../src/lib/feed.ts';
import type { Win } from '../src/lib/wins.ts';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const LINKS_DIR = join(ROOT, 'src/content/links');

const readJson = <T>(rel: string): T[] => {
  const file = join(ROOT, rel);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T[]) : [];
};

interface LinkEntry {
  title: string;
  url: string;
  type: string;
  publisher?: string;
  authors?: string[];
  note: string;
}

async function main() {
  const { index, errors } = await pagefind.createIndex({ forceLanguage: 'en' });
  if (!index) throw new Error(`Pagefind failed to start: ${errors.join('; ')}`);
  const fail = (what: string, errs: string[]) => {
    if (errs.length) throw new Error(`Pagefind ${what}: ${errs.join('; ')}`);
  };

  const pages = await index.addDirectory({ path: DIST });
  fail('indexing pages', pages.errors);

  let records = 0;
  // Excerpts come from the start of `content`, and the title is shown separately, so the
  // title goes last: still searchable, but not repeated in the excerpt.
  const add = async (record: Omit<pagefind.CustomRecord, 'language'>) => {
    const res = await index.addCustomRecord({ language: 'en', ...record });
    fail(`adding ${record.url}`, res.errors);
    records++;
  };

  for (const item of readJson<FeedItem>('src/data/feed.json')) {
    const byline = [item.source, item.author !== item.source ? item.author : undefined].filter(Boolean).join(', ');
    await add({
      url: item.url,
      content: `${item.excerpt ?? ''} ${byline}. ${item.title}.`,
      meta: { title: item.title },
      filters: { Type: ['Post'] },
      sort: { date: item.published },
    });
  }

  for (const win of readJson<Win>('src/data/wins.json')) {
    await add({
      url: win.url,
      content: `${win.summary} ${win.significance ?? ''} ${win.jurisdiction}. ${win.title}.`,
      meta: { title: `${win.title} (${win.jurisdiction})` },
      filters: { Type: ['Win'] },
      sort: { date: win.date },
    });
  }

  for (const file of readdirSync(LINKS_DIR).filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))) {
    const link = parseYaml(readFileSync(join(LINKS_DIR, file), 'utf8')) as LinkEntry;
    await add({
      url: link.url,
      content: [link.note, link.publisher, link.authors?.join(', '), link.title].filter(Boolean).join('. '),
      meta: { title: link.title },
      filters: { Type: ['Resource'] },
    });
  }

  fail('writing files', (await index.writeFiles({ outputPath: join(DIST, 'pagefind') })).errors);
  await pagefind.close();
  console.log(`Search index: ${pages.page_count} pages + ${records} posts, wins and resources.`);
}

await main();
