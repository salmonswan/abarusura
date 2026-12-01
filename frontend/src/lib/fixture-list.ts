import type { Fixture, Team } from './fixtures'

export type RequestState = 'loading' | 'ready' | 'error'

export type FixturePatch = Partial<{ requestState: RequestState; rows: Fixture[]; now: number }>

export const fixtureTabs: { label: string; team: Team | null }[] = [
  { label: 'All', team: null },
  { label: 'Men', team: 'men' },
  { label: 'Women', team: 'women' },
  { label: 'Academy', team: 'academy' },
]

export function filterByTeam(rows: readonly Fixture[], team: Team | null): Fixture[] {
  return team === null ? [...rows] : rows.filter((row) => row.team === team)
}

export function emptyMessage(rows: readonly Fixture[], team: Team | null): string {
  if (rows.length === 0 || team === null) return 'No fixtures yet'
  return `No ${team === 'academy' ? 'academy' : `${team}'s`} fixtures yet`
}

/** Loads fixtures and reports state changes; sets nothing after `loading` once `isActive()` is false. */
export async function refreshFixtures(
  load: () => Promise<Fixture[]>,
  isActive: () => boolean,
  set: (patch: FixturePatch) => void,
  clock: () => number = Date.now,
): Promise<void> {
  set({ requestState: 'loading' })
  try {
    const answer = await load()
    if (!isActive()) return
    set({ requestState: 'ready', rows: answer, now: clock() })
  } catch {
    if (isActive()) set({ requestState: 'error' })
  }
}
