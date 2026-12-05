/**
 * Abundance wins import (M6). Run with `npm run fetch-wins`.
 *
 * Pulls exports/wins.json from the Abundance wins scanner (a separate, private repo,
 * github.com/donjonmaster1/abundance-scanner), validates it, tags each win with hub
 * topics and writes src/data/wins.json. The scanner's export format is documented in
 * its src/publish/wins_export.py.
 *
 * Where it reads from, first match wins:
 *   WINS_FILE=../ABUNDANCECRAWLER/exports/wins.json   local file (development, and CI, where
 *                                                     the workflow checks out the scanner's
 *                                                     exports/ with a read-only deploy key)
 *   SCANNER_TOKEN=<token>                             GitHub API; a fine-grained token with
 *                                                     Contents: read on the scanner repo
 * With neither set it logs a notice and leaves wins.json unchanged (exit 0), so the
 * scheduled workflow is harmless until the secret is added.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { loadTopicMatchers, matchTopics } from './lib/topics.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT_FILE = join(ROOT, 'src/data/wins.json');
const TOPICS_DIR = join(ROOT, 'src/content/topics');

const SCANNER_REPO = 'donjonmaster1/abundance-scanner';
const SCANNER_BRANCH = 'master';
const EXPORT_PATH = 'exports/wins.json';
const SUPPORTED_SCHEMA = 1;
const TIMEOUT_MS = 30_000;

// Scanner categories → hub topic slugs. Topic keywords (frontmatter) add more tags.
const CATEGORY_TOPICS: Record<string, string[]> = {
  housing_supply: ['housing-zoning'],
  energy_supply: ['energy-transmission'],
  state_capacity: ['state-capacity'],
  service_provision: ['state-capacity'],
};

const ScannerItem = z.object({
  title: z.string(),
  url: z.url(),
  status: z.string().default(''),
  date: z.string(),
});

const ScannerWin = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  level: z.enum(['federal', 'state', 'local', 'other']),
  source: z.string(),
  source_label: z.string(),
  jurisdiction: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.string().default(''),
  url: z.url(),
  summary: z.string().min(1),
  significance: z.string().default(''),
  categories: z.array(z.string()).default([]),
  digest_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  items: z.array(ScannerItem).default([]),
});

const ScannerExport = z.object({
  schema_version: z.number(),
  wins: z.array(z.unknown()),
});

/** Shape stored in src/data/wins.json; mirrored by src/lib/wins.ts. */
interface Win {
  id: string;
  title: string;
  url: string;
  level: 'federal' | 'state' | 'local' | 'other';
  source: string;
  sourceLabel: string;
  jurisdiction: string;
  date: string;
  status?: string;
  summary: string;
  significance?: string;
  topics: string[];
  digestDate: string;
  items: { title: string; url: string; status?: string; date: string }[];
}

async function readExport(): Promise<unknown | undefined> {
  const file = process.env.WINS_FILE;
  if (file) {
    console.log(`Reading ${resolve(file)}`);
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  const token = process.env.SCANNER_TOKEN;
  if (token) {
    const url = `https://api.github.com/repos/${SCANNER_REPO}/contents/${EXPORT_PATH}?ref=${SCANNER_BRANCH}`;
    console.log(`Fetching ${SCANNER_REPO}/${EXPORT_PATH}`);
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.raw+json',
        'User-Agent': 'TheCornucopia-WinsFetcher/1.0',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) {
      // Either the token can't see the repo or the scanner hasn't exported yet.
      console.warn(`::warning::${EXPORT_PATH} not found in ${SCANNER_REPO} (or the token lacks access).`);
      return undefined;
    }
    if (!res.ok) throw new Error(`GitHub API ${res.status} ${res.statusText}`);
    return res.json();
  }
  console.log('Neither WINS_FILE nor SCANNER_TOKEN is set; leaving wins.json unchanged.');
  return undefined;
}

async function main() {
  const raw = await readExport();
  if (raw === undefined) return;

  const parsed = ScannerExport.parse(raw);
  if (parsed.schema_version !== SUPPORTED_SCHEMA) {
    throw new Error(
      `Scanner export is schema_version ${parsed.schema_version}; this script supports ${SUPPORTED_SCHEMA}. Update scripts/fetch-wins.ts.`,
    );
  }

  const matchers = loadTopicMatchers(TOPICS_DIR);
  const topicSlugs = new Set(matchers.map((m) => m.slug));
  const wins: Win[] = [];
  let skipped = 0;

  for (const entry of parsed.wins) {
    const result = ScannerWin.safeParse(entry);
    if (!result.success) {
      skipped++;
      console.warn(`  WARN  skipping invalid win: ${result.error.issues[0]?.message}`);
      continue;
    }
    const w = result.data;
    const fromCategories = w.categories.flatMap((c) => CATEGORY_TOPICS[c] ?? []);
    const fromKeywords = matchTopics(`${w.title}\n${w.summary}`, matchers);
    const topics = [...new Set([...fromCategories, ...fromKeywords])].filter((t) => topicSlugs.has(t));

    wins.push({
      id: w.id,
      title: w.title,
      url: w.url,
      level: w.level,
      source: w.source,
      sourceLabel: w.source_label,
      jurisdiction: w.jurisdiction,
      date: w.date,
      ...(w.status && { status: w.status }),
      summary: w.summary,
      ...(w.significance && { significance: w.significance }),
      topics,
      digestDate: w.digest_date,
      items: w.items.map((i) => ({ title: i.title, url: i.url, ...(i.status && { status: i.status }), date: i.date })),
    });
  }

  wins.sort((a, b) => b.digestDate.localeCompare(a.digestDate) || b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

  // No timestamp in the output, so CI only commits when the wins actually change.
  const json = `${JSON.stringify(wins, null, 2)}\n`;
  const before = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, 'utf8') : '';
  if (json !== before) writeFileSync(OUT_FILE, json);
  console.log(
    `${wins.length} wins written${skipped ? ` (${skipped} invalid skipped)` : ''}` +
      (json === before ? ' — no changes.' : '.'),
  );
}

await main();
