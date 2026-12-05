// Open Graph images, rendered at build time with satori (layout → SVG) and resvg (SVG → PNG).
// One per page: /og/index.png, /og/topics/<slug>.png, /og/people/<slug>.png, etc.
// BaseLayout points og:image at the image matching the current path.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { SITE } from '../../site';

const WIDTH = 1200;
const HEIGHT = 630;
const COLORS = { ink: '#1c1917', muted: '#57534e', paper: '#fafaf7', line: '#e7e5e4', accent: '#15803d' };

const font = (pkg: string, file: string) => readFileSync(join(process.cwd(), 'node_modules/@fontsource', pkg, 'files', file));
const FONTS = [
  { name: 'Serif', data: font('source-serif-4', 'source-serif-4-latin-600-normal.woff'), weight: 600 as const, style: 'normal' as const },
  { name: 'Sans', data: font('inter', 'inter-latin-400-normal.woff'), weight: 400 as const, style: 'normal' as const },
  { name: 'Sans', data: font('inter', 'inter-latin-600-normal.woff'), weight: 600 as const, style: 'normal' as const },
];

interface Card {
  kicker: string; // small label above the title, e.g. "Topic"
  title: string;
  description?: string;
  photo?: string; // data: URI
}

const PAGES: Record<string, Card> = {
  index: { kicker: 'Abundance movement', title: 'The people, writing and ideas behind building more.', description: SITE.description },
  feed: { kicker: 'Feed', title: 'The latest writing on Abundance', description: 'Newsletters, blogs and think tanks, linked to the original.' },
  people: { kicker: 'People', title: 'Who is building the Abundance movement', description: 'And what they are working on right now.' },
  topics: { kicker: 'Topics', title: 'Housing, permitting, energy and more', description: 'Issue areas with curated research, thinkpieces and legislation.' },
  wins: { kicker: 'Wins', title: 'Abundance wins, week by week', description: 'Federal, state and local actions that move building forward.' },
  about: { kicker: 'About', title: `About ${SITE.name}`, description: 'Mission, inclusion criteria and corrections policy.' },
  search: { kicker: 'Search', title: `Search ${SITE.name}`, description: 'People, topics, resources, posts and wins.' },
  '404': { kicker: 'Not found', title: SITE.name, description: SITE.description },
};

function photoDataUri(slug: string): string | undefined {
  for (const ext of ['jpg', 'jpeg', 'png'] as const) {
    const file = join(process.cwd(), 'src/assets/people', `${slug}.${ext}`);
    if (existsSync(file)) {
      return `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${readFileSync(file).toString('base64')}`;
    }
  }
  return undefined;
}

export const getStaticPaths = (async () => {
  const [topics, people] = await Promise.all([getCollection('topics'), getCollection('people')]);
  return [
    ...Object.entries(PAGES).map(([path, card]) => ({ params: { path }, props: { card } })),
    ...topics.map((t) => ({
      params: { path: `topics/${t.id}` },
      props: { card: { kicker: 'Topic', title: t.data.title, description: t.data.summary } },
    })),
    ...people.map((p) => ({
      params: { path: `people/${p.id}` },
      props: {
        card: {
          kicker: 'Person',
          title: p.data.name,
          description: p.data.role ? `${p.data.role}, ${p.data.affiliation}` : p.data.affiliation,
          photo: p.data.photo ? photoDataUri(p.id) : undefined,
        },
      },
    })),
  ];
}) satisfies GetStaticPaths;

// Minimal element helper: satori takes React-element-shaped objects, no React needed.
type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node => ({
  type,
  props: { style, children, ...extra },
});

const clamp = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

function layout({ kicker, title, description, photo }: Card): Node {
  const titleSize = title.length > 60 ? 60 : title.length > 32 ? 72 : 84;
  return h(
    'div',
    { width: WIDTH, height: HEIGHT, display: 'flex', flexDirection: 'column', background: COLORS.paper, fontFamily: 'Sans' },
    [
      h('div', { height: 14, background: COLORS.accent, display: 'flex' }),
      h('div', { flex: 1, display: 'flex', alignItems: 'center', padding: '0 80px', gap: 56 }, [
        h('div', { flex: 1, display: 'flex', flexDirection: 'column' }, [
          h('div', { fontSize: 26, fontWeight: 600, color: COLORS.accent, textTransform: 'uppercase', letterSpacing: 3 }, kicker),
          h('div', { fontFamily: 'Serif', fontWeight: 600, fontSize: titleSize, lineHeight: 1.08, color: COLORS.ink, marginTop: 18 }, clamp(title, 110)),
          description
            ? h('div', { fontSize: 30, lineHeight: 1.4, color: COLORS.muted, marginTop: 26 }, clamp(description, 150))
            : null,
        ]),
        photo
          ? h('img', { width: 280, height: 280, borderRadius: 140, objectFit: 'cover', border: `6px solid ${COLORS.line}` }, undefined, {
              src: photo,
              width: 280,
              height: 280,
            })
          : null,
      ]),
      h(
        'div',
        { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '28px 80px', borderTop: `2px solid ${COLORS.line}` },
        [
          h('div', { fontFamily: 'Serif', fontWeight: 600, fontSize: 34, color: COLORS.ink }, SITE.name),
          h('div', { fontSize: 24, color: COLORS.muted }, 'Housing · Energy · Permitting · State capacity'),
        ],
      ),
    ],
  );
}

export const GET: APIRoute = async ({ props }) => {
  const svg = await satori(layout((props as { card: Card }).card) as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: FONTS,
  });
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH } }).render().asPng();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
