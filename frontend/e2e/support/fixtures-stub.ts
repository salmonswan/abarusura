import type { Page } from '@playwright/test'
import type { Fixture } from '../../src/lib/fixtures'

type Answer = Fixture[] | 'error' | { rows: Fixture[]; gate: Promise<void> }

export async function stubFixtures(page: Page, answer: Answer | Answer[]): Promise<{ readonly count: number }> {
  const answers: Answer[] = Array.isArray(answer) && answer.length > 0 &&
    (Array.isArray(answer[0]) || answer[0] === 'error' || 'gate' in answer[0])
    ? answer as Answer[] : [answer as Answer]
  let count = 0
  await page.route('**/items/fixtures**', async (route) => {
    const current = answers[Math.min(count, answers.length - 1)]!
    count += 1
    const headers = { 'access-control-allow-origin': '*' }
    if (current === 'error') {
      await route.fulfill({ status: 503, contentType: 'application/json', headers, body: JSON.stringify({ errors: [{ message: 'Unavailable' }] }) })
      return
    }
    const rows = Array.isArray(current) ? current : current.rows
    if (!Array.isArray(current)) await current.gate
    await route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ data: rows }) })
  })
  return { get count() { return count } }
}

export function fixture(over: Partial<Fixture>): Fixture {
  return {
    id: 1, kickoff: '2026-12-06T11:00:00Z', team: 'men', opponent: 'Fort Portal',
    title: null, home_away: 'home', venue: null, score_for: null, score_against: null,
    ...over,
  }
}
