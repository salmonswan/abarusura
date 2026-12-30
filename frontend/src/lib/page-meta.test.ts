import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parse } from 'svelte/compiler'
import { describe, expect, it } from 'vitest'
import { errorCopy } from './error-copy'
import { pageMeta, pageUrl, SITE_ORIGIN } from './page-meta'

const libDir = import.meta.dirname
const routesDir = join(libDir, '..', 'routes')
const sharedPageHead = resolve(libDir, 'components', 'PageHead.svelte')

/** The file an import specifier in `file` points to, or undefined for a package import. */
function resolveImport(specifier: string, file: string): string | undefined {
  if (specifier === '$lib' || specifier.startsWith('$lib/')) return resolve(libDir, specifier.slice('$lib/'.length))
  if (specifier.startsWith('./') || specifier.startsWith('../')) return resolve(dirname(file), specifier)
  return undefined
}

/**
 * The URL path for a route folder relative to src/routes ("" or "story"). Route groups,
 * folders named in parentheses such as "(club)", are not part of the URL.
 */
function routePath(relativeDir: string): string {
  const segments = relativeDir
    .split(/[\\/]/)
    .filter(Boolean)
    .filter((segment) => !/^\(.*\)$/.test(segment))
  return `/${segments.join('/')}`
}

/** Every +page.svelte under src/routes, mapped to its path ("/" or "/story"). */
function routeFiles(dir: string = routesDir): { path: string; file: string }[] {
  const found: { path: string; file: string }[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...routeFiles(full))
    else if (entry.name === '+page.svelte') {
      found.push({ path: routePath(relative(routesDir, dir)), file: full })
    }
  }
  return found
}

type TemplateNode = { type: string; name?: string; attributes?: unknown[]; [key: string]: unknown }

/** Every element, component and block node in a parsed template, at any depth. Comments are not nodes with children. */
function allNodes(node: unknown): TemplateNode[] {
  if (Array.isArray(node)) return node.flatMap(allNodes)
  if (!node || typeof node !== 'object') return []
  const record = node as TemplateNode
  const own = typeof record.type === 'string' ? [record] : []
  const children = Object.entries(record)
    .filter(([key]) => key !== 'attributes' && key !== 'metadata')
    .flatMap(([, value]) => (value && typeof value === 'object' ? allNodes(value) : []))
  return [...own, ...children]
}

/**
 * Problems with how a route renders its head. A route passes only if it imports the shared
 * PageHead component and renders it unconditionally at the top level of its markup with a
 * static `path` equal to its own path, and sets no <svelte:head> of its own. Commented-out
 * tags, tags inside {#if} or other blocks, and text in strings do not count.
 */
function pageHeadProblems(source: string, path: string, file: string): string[] {
  const ast = parse(source, { modern: true })
  const problems: string[] = []

  const imports = (ast.instance?.content.body ?? []).filter(
    (statement) =>
      statement.type === 'ImportDeclaration' &&
      typeof statement.source.value === 'string' &&
      resolveImport(statement.source.value, file) === sharedPageHead &&
      statement.specifiers.some(
        (specifier) => specifier.type === 'ImportDefaultSpecifier' && specifier.local.name === 'PageHead',
      ),
  )
  if (imports.length === 0) problems.push('does not import PageHead from the shared src/lib/components/PageHead.svelte')

  const everywhere = allNodes(ast.fragment)
  const topLevel = ast.fragment.nodes as unknown as TemplateNode[]
  const heads = everywhere.filter((node) => node.type === 'Component' && node.name === 'PageHead')
  const topHeads = topLevel.filter((node) => node.type === 'Component' && node.name === 'PageHead')

  if (heads.length !== 1 || topHeads.length !== 1) {
    problems.push(`renders PageHead ${heads.length} times (${topHeads.length} at top level), expected once at top level`)
  } else {
    const attributes = (topHeads[0].attributes ?? []) as {
      type: string
      name?: string
      value?: unknown
    }[]
    const pathAttributes = attributes.filter((attribute) => attribute.type === 'Attribute' && attribute.name === 'path')
    const value = pathAttributes[0]?.value
    const staticPath =
      Array.isArray(value) && value.length === 1 && (value[0] as TemplateNode).type === 'Text'
        ? (value[0] as { data: string }).data
        : undefined
    if (pathAttributes.length !== 1 || staticPath !== path) {
      problems.push(`PageHead must have path="${path}" as a plain string`)
    }
    if (attributes.some((attribute) => attribute.type === 'SpreadAttribute')) {
      problems.push('PageHead must not use spread attributes')
    }
  }

  if (everywhere.some((node) => node.type === 'SvelteHead')) problems.push('sets its own <svelte:head>')
  return problems
}

const sentences = (text: string) => text.split(/[.!?](\s|$)/).filter((part) => part?.trim().length > 0)

const descriptions = [
  ...Object.entries(pageMeta).map(([path, meta]) => [path, meta.description] as const),
  ['404', errorCopy(404).description] as const,
  ['error', errorCopy(500).description] as const,
]

describe('pageMeta', () => {
  it('has an entry for exactly the routes that exist', () => {
    const routes = routeFiles().map((route) => route.path).sort()
    expect(routes.length).toBeGreaterThan(0)
    const missing = routes.filter((path) => !(path in pageMeta))
    const extra = Object.keys(pageMeta).filter((path) => !routes.includes(path))
    expect(missing, `routes with no entry in pageMeta: ${missing.join(', ')}`).toEqual([])
    expect(extra, `pageMeta entries with no route: ${extra.join(', ')}`).toEqual([])
  })

  for (const route of routeFiles()) {
    it(`${route.path} uses PageHead with its own path and no head of its own`, () => {
      const source = readFileSync(route.file, 'utf8')
      expect(pageHeadProblems(source, route.path, route.file), `${route.path} must render <PageHead path="${route.path}" />`).toEqual([])
    })
  }

  describe('route head check', () => {
    const script = `<script lang="ts">\n  import PageHead from '../../lib/components/PageHead.svelte'\n</script>\n`
    const storyFile = join(routesDir, 'story', '+page.svelte')
    const check = (source: string, path: string) => pageHeadProblems(source, path, storyFile)

    it('accepts a route that imports PageHead through $lib', () => {
      const source = `<script lang="ts">\n  import PageHead from '$lib/components/PageHead.svelte'\n</script>\n<PageHead path="/story" />`
      expect(check(source, '/story')).toEqual([])
    })

    it('rejects a route that imports a PageHead component of its own', () => {
      const source = `<script lang="ts">\n  import PageHead from './components/PageHead.svelte'\n</script>\n<PageHead path="/story" />`
      expect(check(source, '/story')).not.toEqual([])
    })

    it('rejects a route that imports PageHead from another lib folder', () => {
      const source = `<script lang="ts">\n  import PageHead from '../../other/components/PageHead.svelte'\n</script>\n<PageHead path="/story" />`
      expect(check(source, '/story')).not.toEqual([])
    })

    it('accepts a route that renders PageHead with its own path', () => {
      expect(check(`${script}<PageHead path="/story" />\n<p>Body</p>`, '/story')).toEqual([])
    })

    it('rejects a route whose PageHead tag is commented out', () => {
      expect(check(`${script}<!-- <PageHead path="/story" /> -->\n<p>Body</p>`, '/story')).not.toEqual([])
    })

    it('rejects a route that only mentions PageHead in text or script', () => {
      const source = `<script lang="ts">\n  import PageHead from '../../lib/components/PageHead.svelte'\n  const note = '<PageHead path="/story" />'\n</script>\n<p>{note}</p>`
      expect(check(source, '/story')).not.toEqual([])
    })

    it('rejects a route that renders PageHead only inside a block', () => {
      expect(check(`${script}{#if false}<PageHead path="/story" />{/if}`, '/story')).not.toEqual([])
    })

    it('rejects a route that uses another path', () => {
      expect(check(`${script}<PageHead path="/" />`, '/story')).not.toEqual([])
    })

    it('rejects a route that does not import PageHead', () => {
      expect(check(`<PageHead path="/story" />`, '/story')).not.toEqual([])
    })

    it('rejects a route with its own svelte:head', () => {
      const source = `${script}<PageHead path="/story" />\n<svelte:head><title>x</title></svelte:head>`
      expect(check(source, '/story')).not.toEqual([])
    })

    it('rejects a route that renders PageHead twice', () => {
      expect(check(`${script}<PageHead path="/story" />\n<PageHead path="/story" />`, '/story')).not.toEqual([])
    })
  })

  describe('route path', () => {
    it('maps the routes folder to /', () => {
      expect(routePath('')).toBe('/')
    })

    it('maps nested folders to their path', () => {
      expect(routePath('story')).toBe('/story')
      expect(routePath(['club', 'story'].join(sep))).toBe('/club/story')
    })

    it('leaves route groups out of the path', () => {
      expect(routePath('(club)')).toBe('/')
      expect(routePath(['(club)', 'story'].join(sep))).toBe('/story')
      expect(routePath(['(club)', 'teams', '(senior)', 'men'].join(sep))).toBe('/teams/men')
    })
  })

  it('keeps the existing page titles', () => {
    expect(Object.fromEntries(Object.entries(pageMeta).map(([path, meta]) => [path, meta.title]))).toEqual({
      '/': 'Abarusura RFC',
      '/story': 'Our story · Abarusura RFC',
      '/fixtures': 'Fixtures and results · Abarusura RFC',
      '/gallery': 'Gallery · Abarusura RFC',
      '/gallery/album': 'Album · Abarusura RFC',
      '/academy': 'Academy · Abarusura RFC',
      '/kabalega-7s': 'Kabalega 7s · Abarusura RFC',
      '/partners': 'Partners · Abarusura RFC',
    })
  })

  for (const [name, description] of descriptions) {
    it(`gives ${name} a short plain description of one or two sentences`, () => {
      expect(description.trim()).toBe(description)
      expect(description.length).toBeGreaterThanOrEqual(1)
      expect(description.length).toBeLessThanOrEqual(160)
      expect(sentences(description).length).toBeGreaterThanOrEqual(1)
      expect(sentences(description).length).toBeLessThanOrEqual(2)
      expect(description).toMatch(/[.!?]$/)
      expect(description).not.toMatch(/[<>&"]/)
      expect(description).not.toMatch(/\s{2,}|\n/)
    })
  }

  it('gives every page a different description', () => {
    const texts = descriptions.map(([, description]) => description)
    expect(new Set(texts).size).toBe(texts.length)
  })
})

describe('pageUrl', () => {
  it('uses the production domain for public links', () => {
    expect(pageUrl('/')).toBe('https://abarusurarugby.org/')
    expect(pageUrl('/gallery/album')).toBe('https://abarusurarugby.org/gallery/album')
  })

  it('uses an https origin with no trailing slash', () => {
    expect(SITE_ORIGIN).toMatch(/^https:\/\/[^/]+$/)
  })

  it('builds absolute URLs from paths', () => {
    expect(pageUrl('/')).toBe(`${SITE_ORIGIN}/`)
    expect(pageUrl('/story')).toBe(`${SITE_ORIGIN}/story`)
    expect(pageUrl('/no-such-page')).toBe(`${SITE_ORIGIN}/no-such-page`)
  })

  it('adds a missing leading slash', () => {
    expect(pageUrl('story')).toBe(`${SITE_ORIGIN}/story`)
  })
})
