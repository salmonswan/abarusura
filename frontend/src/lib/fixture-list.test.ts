import { describe, expect, it } from 'vitest'
import { emptyMessage, filterByTeam, fixtureTabs, refreshFixtures, type FixturePatch } from './fixture-list'
import type { Fixture } from './fixtures'
import { fixture } from '../../e2e/support/fixtures-stub'

const rows: Fixture[] = [
  fixture({ id: 1, team: 'men' }),
  fixture({ id: 2, team: 'women' }),
  fixture({ id: 3, team: 'academy' }),
  fixture({ id: 4, team: 'men' }),
  fixture({ id: 5, team: 'academy' }),
]

function recorder() {
  const calls: FixturePatch[] = []
  return { calls, set: (patch: FixturePatch) => { calls.push(patch) } }
}

describe('fixtureTabs', () => {
  it('lists All, Men, Women and Academy in order', () => {
    expect(fixtureTabs).toEqual([
      { label: 'All', team: null },
      { label: 'Men', team: 'men' },
      { label: 'Women', team: 'women' },
      { label: 'Academy', team: 'academy' },
    ])
  })
})

describe('filterByTeam', () => {
  it('returns every row in input order for All', () => {
    expect(filterByTeam(rows, null).map((row) => row.id)).toEqual([1, 2, 3, 4, 5])
  })
  it.each([
    ['men', [1, 4]],
    ['women', [2]],
    ['academy', [3, 5]],
  ] as const)('returns only %s rows', (team, ids) => {
    expect(filterByTeam(rows, team).map((row) => row.id)).toEqual(ids)
  })
})

describe('emptyMessage', () => {
  const someRows = [fixture({ id: 9, team: 'women' })]
  it.each([
    ['men', "No men's fixtures yet"],
    ['women', "No women's fixtures yet"],
    ['academy', 'No academy fixtures yet'],
    [null, 'No fixtures yet'],
  ] as const)('names the tab when there are fixtures but none for %s', (team, message) => {
    expect(emptyMessage(someRows, team)).toBe(message)
  })
  it.each(['men', 'women', 'academy', null] as const)('says No fixtures yet with no fixtures at all for %s', (team) => {
    expect(emptyMessage([], team)).toBe('No fixtures yet')
  })
})

describe('refreshFixtures', () => {
  it('sets loading, then ready with the rows and the clock time', async () => {
    const { calls, set } = recorder()
    await refreshFixtures(async () => rows, () => true, set, () => 1234)
    expect(calls).toEqual([{ requestState: 'loading' }, { requestState: 'ready', rows, now: 1234 }])
  })
  it('sets loading, then error, without touching rows or now when load rejects', async () => {
    const { calls, set } = recorder()
    await refreshFixtures(async () => { throw new Error('down') }, () => true, set, () => 1234)
    expect(calls).toEqual([{ requestState: 'loading' }, { requestState: 'error' }])
  })
  it('recovers on retry after an error', async () => {
    const { calls, set } = recorder()
    await refreshFixtures(async () => { throw new Error('down') }, () => true, set, () => 1)
    const fresh = [fixture({ id: 42, team: 'women' })]
    await refreshFixtures(async () => fresh, () => true, set, () => 2)
    expect(calls).toEqual([
      { requestState: 'loading' },
      { requestState: 'error' },
      { requestState: 'loading' },
      { requestState: 'ready', rows: fresh, now: 2 },
    ])
  })
  it.each(['resolves', 'rejects'] as const)('sets nothing after loading when unmounted before load %s', async (outcome) => {
    const { calls, set } = recorder()
    let active = true
    const { promise, resolve, reject } = Promise.withResolvers<Fixture[]>()
    const done = refreshFixtures(() => promise, () => active, set, () => 1)
    expect(calls).toEqual([{ requestState: 'loading' }])
    active = false
    if (outcome === 'resolves') resolve(rows)
    else reject(new Error('down'))
    await done
    expect(calls).toEqual([{ requestState: 'loading' }])
  })
})
