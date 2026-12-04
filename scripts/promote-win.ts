/**
 * Promote an Abundance win to a curated link (M6).
 *
 *   npm run promote-win -- <win-id> [--slug my-slug] [--topic housing-zoning ...]
 *   npm run promote-win -- --list [search text]     # find a win's id
 *
 * Writes src/content/links/<slug>.yaml with type: legislation, pre-filled from
 * src/data/wins.json. Review it before committing: rewrite `note` in our own words,
 * tidy the title, and set `status` to introduced / passed / enacted.
 * Grouped wins (several actions) can't be promoted; promote one action by hand instead.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { stringify } from 'yaml';
import type { Win } from '../src/lib/wins.ts';

const ROOT = join(import.meta.dirname, '..');
const WINS_FILE = join(ROOT, 'src/data/wins.json');
const LINKS_DIR = join(ROOT, 'src/content/links');

const PUBLISHERS: Record<string, string> = {
  congress: 'U.S. Congress',
  federal_register: 'Federal Register',
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    slug: { type: 'string' },
    topic: { type: 'string', multiple: true },
    list: { type: 'boolean' },
  },
});

if (!existsSync(WINS_FILE)) {
  console.error('src/data/wins.json not found. Run `npm run fetch-wins` first.');
  process.exit(1);
}
const wins: Win[] = JSON.parse(readFileSync(WINS_FILE, 'utf8'));

if (values.list) {
  const q = positionals.join(' ').toLowerCase();
  for (const w of wins.filter((w) => !q || `${w.title} ${w.jurisdiction}`.toLowerCase().includes(q))) {
    console.log(`${w.id}\n    ${w.date}  ${w.jurisdiction}  ${w.title.slice(0, 90)}${w.items.length ? '  [grouped]' : ''}`);
  }
  process.exit(0);
}

const id = positionals[0];
const win = wins.find((w) => w.id === id);
if (!win) {
  console.error(`No win with id "${id}". Use --list [search] to find one.`);
  process.exit(1);
}
if (win.items.length) {
  console.error('That win groups several actions; add a link for the specific one by hand.');
  process.exit(1);
}

const topics = values.topic?.length ? values.topic : win.topics;
if (!topics.length) {
  console.error('This win has no topics; pass at least one with --topic <slug>.');
  process.exit(1);
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-[^-]*$/, (m) => (m.length < 4 ? '' : m));
const slug = values.slug ?? slugify(`${win.jurisdiction} ${win.title}`);
const outFile = join(LINKS_DIR, `${slug}.yaml`);
if (existsSync(outFile)) {
  console.error(`src/content/links/${slug}.yaml already exists; pass --slug to choose another name.`);
  process.exit(1);
}

const link = {
  title: win.title,
  url: win.url,
  type: 'legislation',
  topics,
  publisher: PUBLISHERS[win.source] ?? win.jurisdiction,
  date: win.date,
  jurisdiction: win.level === 'federal' ? 'Federal' : win.jurisdiction,
  status: win.status || 'passed',
  note: win.significance || win.summary,
};

writeFileSync(
  outFile,
  `# Promoted from Abundance win ${win.id}. Review title, status and note before committing.\n` +
    stringify(link, { lineWidth: 0 }),
);
console.log(`Wrote src/content/links/${slug}.yaml`);
