// Abundance wins are imported into src/data/wins.json by scripts/fetch-wins (M6) from the
// wins scanner's weekly export. Until that file exists, every wins list is simply empty.

export type WinLevel = 'federal' | 'state' | 'local' | 'other';

export interface Win {
  id: string;
  title: string;
  url: string;
  level: WinLevel;
  source: string; // congress | federal_register | legiscan | legistar
  sourceLabel: string;
  jurisdiction: string;
  date: string; // YYYY-MM-DD: action or publication date
  status?: string;
  summary: string;
  significance?: string;
  topics: string[];
  digestDate: string; // YYYY-MM-DD: the weekly scan that found it
  items: { title: string; url: string; status?: string; date: string }[]; // grouped actions
}

export const WIN_LEVEL_LABELS: Record<WinLevel, string> = {
  federal: 'Federal',
  state: 'State',
  local: 'Local',
  other: 'Other',
};

const files = import.meta.glob<Win[]>('../data/wins.json', { eager: true, import: 'default' });
const all: Win[] = (Object.values(files)[0] ?? [])
  .slice()
  .sort((a, b) => b.date.localeCompare(a.date) || b.digestDate.localeCompare(a.digestDate));

export function getWins(opts: { topic?: string; limit?: number } = {}): Win[] {
  let wins = all;
  if (opts.topic) wins = wins.filter((w) => w.topics.includes(opts.topic!));
  return opts.limit ? wins.slice(0, opts.limit) : wins;
}
