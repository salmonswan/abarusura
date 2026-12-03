import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { errorCopy } from './error-copy'
import { pageMeta, pageUrl, SITE_ORIGIN } from './page-meta'

const routesDir = join(import.meta.dirname, '..', 'routes')

/** Every +page.svelte under src/routes, mapped to its path ("/" or "/story"). */
function routeFiles(dir: string = routesDir): { path: string; file: string }[] {
  const found: { path: string; file: string }[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...routeFiles(full))
    else if (entry.name === '+page.svelte') {
      const rel = relative(routesDir, dir).split(sep).filter(Boolean).join('/')
      found.push({ path: `/${rel}`, file: full })
    }
  }
  return found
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
      expect(source, `${route.path} must use <PageHead path="${route.path}" />`).toContain(`<PageHead path="${route.path}"`)
      expect(source, `${route.path} must not set its own <svelte:head>`).not.toContain('<svelte:head>')
    })
  }

  it('keeps the existing page titles', () => {
    expect(Object.fromEntries(Object.entries(pageMeta).map(([path, meta]) => [path, meta.title]))).toEqual({
      '/': 'Abarusura RFC',
      '/story': 'Our story · Abarusura RFC',
      '/fixtures': 'Fixtures and results · Abarusura RFC',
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
