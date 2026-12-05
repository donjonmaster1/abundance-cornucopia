// Site-wide constants. Name and domain are still an open decision (see CLAUDE.md).
export const SITE = {
  name: 'The Cornucopia',
  description:
    'A wiki, rolodex and community hub for the Abundance movement: the latest writing, the people, and the issues.',
  nav: [
    { href: '/feed/', label: 'Feed' },
    { href: '/people/', label: 'People' },
    { href: '/topics/', label: 'Topics' },
    { href: '/wins/', label: 'Wins' },
    { href: '/about/', label: 'About' },
    { href: '/search/', label: 'Search' },
  ],
  repo: 'https://github.com/donjonmaster1/abundance-cornucopia',
  // Where "Suggest a person" goes. A GitHub issue form for now; swap in a Tally or
  // Google Form URL here to accept suggestions from people without GitHub accounts.
  suggestPersonUrl:
    'https://github.com/donjonmaster1/abundance-cornucopia/issues/new?template=suggest-person.yml',
  suggestResourceUrl:
    'https://github.com/donjonmaster1/abundance-cornucopia/issues/new?template=suggest-resource.yml',
  correctionUrl: 'https://github.com/donjonmaster1/abundance-cornucopia/issues/new?template=correction.yml',
} as const;

/** Pre-filled GitHub issue for a person to request an edit or removal of their entry. */
export function editRequestUrl(personName: string, slug: string): string {
  const params = new URLSearchParams({
    title: `Edit or removal request: ${personName}`,
    body: `Entry: src/content/people/${slug}.yaml\n\nWhat should change (or "please remove")?\n\n`,
  });
  return `${SITE.repo}/issues/new?${params}`;
}
