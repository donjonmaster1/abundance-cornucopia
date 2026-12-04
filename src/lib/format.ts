// YAML dates parse as UTC midnight, so format in UTC to avoid off-by-one days.
const dateFmt = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

export function formatDate(d: Date): string {
  return dateFmt.format(d);
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
