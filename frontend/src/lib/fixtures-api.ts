import { directusUrl } from './config'
import type { Fixture } from './fixtures'

export async function loadFixtures(fetchFn: typeof fetch = fetch, base = directusUrl(), timeoutMs = 10_000): Promise<Fixture[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchFn(`${base}/items/fixtures?fields=id,kickoff,team,opponent,title,home_away,venue,score_for,score_against&filter[status][_eq]=published&sort=kickoff&limit=-1`, {
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`Fixtures request failed: ${response.status}`)
    const body: unknown = await response.json()
    if (typeof body !== 'object' || body === null || !('data' in body) || !Array.isArray(body.data)) {
      throw new Error('Fixtures response must contain a data array')
    }
    return body.data
  } finally {
    clearTimeout(timer)
  }
}
