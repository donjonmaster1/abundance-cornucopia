// Shared by scripts/fetch-feeds.ts and scripts/fetch-wins.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';

export interface TopicMatcher {
  slug: string;
  re: RegExp[];
}

export function topicFileNames(topicsDir: string): string[] {
  return readdirSync(topicsDir).filter((f) => f.endsWith('.md') && !f.startsWith('_'));
}

/** One regex per topic, built from the `keywords` in each topic's frontmatter. */
export function loadTopicMatchers(topicsDir: string): TopicMatcher[] {
  return topicFileNames(topicsDir).map((file) => {
    const fm = readFileSync(join(topicsDir, file), 'utf8').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    const keywords: string[] = (parseYaml(fm)?.keywords as string[] | undefined) ?? [];
    const re = keywords.map((k) => {
      const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const caseSensitive = k === k.toUpperCase() && /[A-Z]/.test(k); // acronyms like NEPA, ADU
      return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, caseSensitive ? '' : 'i');
    });
    return { slug: file.replace(/\.md$/, ''), re };
  });
}

/** Slugs of every topic with at least one keyword in `text`. */
export function matchTopics(text: string, matchers: TopicMatcher[]): string[] {
  return matchers.filter((m) => m.re.some((re) => re.test(text))).map((m) => m.slug);
}
