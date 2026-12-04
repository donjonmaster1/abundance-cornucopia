// Site-wide constants. Name and domain are still an open decision (see CLAUDE.md).
export const SITE = {
  name: 'Abundance Hub',
  description:
    'A wiki, rolodex and community hub for the Abundance movement: the latest writing, the people, and the issues.',
  nav: [
    { href: '/feed/', label: 'Feed' },
    { href: '/people/', label: 'People' },
    { href: '/topics/', label: 'Topics' },
    { href: '/about/', label: 'About' },
  ],
} as const;
