// Plain data with no import.meta.env, so the e2e tests can import it too.

export type PageMeta = { title: string; description: string }

/** The public origin of the site, used for absolute page URLs in link previews. */
export const SITE_ORIGIN = 'https://abarusura-preview.fikia.app'

/** Title and description of every page, keyed by path. A test checks it matches src/routes. */
export const pageMeta: Record<string, PageMeta> = {
  '/': {
    title: 'Abarusura RFC',
    description:
      'Abarusura RFC is a community rugby club in Hoima, named after the elite soldiers of Omukama Kabalega. We grow rugby across Bunyoro.',
  },
  '/story': {
    title: 'Our story · Abarusura RFC',
    description:
      "How Abarusura RFC began, from Omukama Kabalega's elite force in the 1890s to a rugby club started by seven social workers in Hoima in 2025.",
  },
  '/fixtures': {
    title: 'Fixtures and results · Abarusura RFC',
    description: 'Fixtures and results for Abarusura RFC, the community rugby club in Hoima.',
  },
  '/gallery': {
    title: 'Gallery · Abarusura RFC',
    description: 'Photo albums of Abarusura RFC match days and events in Hoima.',
  },
  '/gallery/album': {
    title: 'Album · Abarusura RFC',
    description: 'A photo album from an Abarusura RFC match day or event.',
  },
  '/academy': {
    title: 'Academy · Abarusura RFC',
    description: 'The Abarusura RFC academy plays rugby with 5 primary and 3 secondary schools.',
  },
  '/kabalega-7s': {
    title: 'Kabalega 7s · Abarusura RFC',
    description: 'The Kabalega 7s is the rugby tournament of Abarusura RFC in Hoima.',
  },
  '/partners': {
    title: 'Partners · Abarusura RFC',
    description: 'Partners of Abarusura RFC, the community rugby club in Hoima.',
  },
}

/** The absolute public URL of a path on the site. */
export function pageUrl(path: string): string {
  return `${SITE_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`
}
