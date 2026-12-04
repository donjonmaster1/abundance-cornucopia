import { getCollection, type CollectionEntry } from 'astro:content';

export type Topic = CollectionEntry<'topics'>;
export type Link = CollectionEntry<'links'>;
export type Person = CollectionEntry<'people'>;
export type LinkType = Link['data']['type'];

export const LINK_TYPE_ORDER: LinkType[] = ['research', 'thinkpiece', 'legislation', 'data', 'explainer'];

export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  research: 'Research',
  thinkpiece: 'Thinkpieces',
  legislation: 'Legislation',
  data: 'Data',
  explainer: 'Explainers',
};

export interface TopicBundle {
  topic: Topic;
  links: Link[];
  people: Person[];
  children: Topic[];
  parent?: Topic;
}

/** Newest first; undated links go last; ties broken by title. */
function byDateThenTitle(a: Link, b: Link): number {
  const da = a.data.date?.getTime() ?? -Infinity;
  const db = b.data.date?.getTime() ?? -Infinity;
  return db - da || a.data.title.localeCompare(b.data.title);
}

/** Every topic with its related links, people and subtopics, ordered featured-first then A–Z. */
export async function getTopicBundles(): Promise<TopicBundle[]> {
  const [topics, links, people] = await Promise.all([
    getCollection('topics'),
    getCollection('links'),
    getCollection('people'),
  ]);
  const byId = new Map(topics.map((t) => [t.id, t]));

  return topics
    .map((topic) => ({
      topic,
      links: links.filter((l) => l.data.topics.includes(topic.id)).sort(byDateThenTitle),
      people: people
        .filter((p) => p.data.topics.includes(topic.id))
        .sort((a, b) => a.data.name.localeCompare(b.data.name)),
      children: topics.filter((t) => t.data.parent === topic.id),
      parent: topic.data.parent ? byId.get(topic.data.parent) : undefined,
    }))
    .sort(
      (a, b) =>
        Number(b.topic.data.featured) - Number(a.topic.data.featured) ||
        a.topic.data.title.localeCompare(b.topic.data.title),
    );
}

export function groupLinksByType(links: Link[]): { type: LinkType; label: string; links: Link[] }[] {
  return LINK_TYPE_ORDER.map((type) => ({
    type,
    label: LINK_TYPE_LABELS[type],
    links: links.filter((l) => l.data.type === type),
  })).filter((g) => g.links.length > 0);
}
