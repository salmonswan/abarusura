import { describe, expect, it } from 'vitest'
import {
  byMonth, countdown, hoimaDay, hoimaMonth, hoimaTime, homeAwayLabel,
  lastResult, matchLine, nextFixture, ordered, pill, resultWords, stripScore, teamLabel,
  type Fixture,
} from './fixtures'

const now = Date.parse('2026-12-01T09:00:00Z')
function fixture(over: Partial<Fixture> = {}): Fixture {
  return {
    id: 1, kickoff: '2026-12-06T11:00:00Z', team: 'men', opponent: 'Fort Portal',
    title: null, home_away: 'home', venue: null, score_for: null, score_against: null,
    ...over,
  }
}

describe('fixture presentation', () => {
  it.each([
    [24, 12, 'Won'], [12, 24, 'Lost'], [12, 12, 'Drawn'], [0, 0, 'Drawn'],
    [null, null, 'Played'], [12, null, 'Played'], [null, 12, 'Played'],
  ] as const)('derives %s to %s as %s', (score_for, score_against, want) => {
    expect(pill(fixture({ kickoff: '2026-11-15T12:00:00Z', score_for, score_against }), now)).toBe(want)
  })
  it('marks an unscored future fixture upcoming and kick-off itself played', () => {
    expect(pill(fixture(), now)).toBe('Upcoming')
    expect(pill(fixture({ score_for: 12 }), now)).toBe('Upcoming')
    expect(pill(fixture({ kickoff: '2026-12-01T09:00:00Z' }), now)).toBe('Played')
  })
  it.each([
    [{}, 'Abarusura v Fort Portal'],
    [{ home_away: 'away' }, 'Fort Portal v Abarusura'],
    [{ score_for: 24, score_against: 12 }, 'Abarusura 24 - 12 Fort Portal'],
    [{ home_away: 'away', opponent: 'Kasese', score_for: 17, score_against: 19 }, 'Kasese 19 - 17 Abarusura'],
    [{ team: 'academy', opponent: null, title: 'Hoima Schools 7s' }, 'Hoima Schools 7s'],
    [{ score_for: 24 }, 'Abarusura v Fort Portal'],
  ] as [Partial<Fixture>, string][])('puts the home side first for %j', (over, want) => {
    expect(matchLine(fixture(over))).toBe(want)
  })
  it('puts the club score first even for an away loss', () => {
    expect(stripScore(fixture({ home_away: 'away', score_for: 17, score_against: 19 }))).toBe('17 - 19')
  })
  it.each([[24, 12, 'won'], [12, 24, 'lost'], [12, 12, 'drawn']] as const)(
    'describes a %s to %s result', (score_for, score_against, word) => {
      expect(resultWords(fixture({ opponent: 'Masindi', score_for, score_against }))).toBe(`v Masindi, ${word}`)
    },
  )
  it('labels the teams and locations for readers', () => {
    expect(['men', 'women', 'academy'].map((team) => teamLabel(team as Fixture['team']))).toEqual(['Men', 'Women', 'Academy'])
    expect([homeAwayLabel('home'), homeAwayLabel('away')]).toEqual(['Home', 'Away'])
  })
})

describe('fixture selection and grouping', () => {
  it('orders future rows soonest first then past rows newest first without mutating the input', () => {
    const rows = [
      fixture({ id: 1, kickoff: '2026-11-15T12:00:00Z' }),
      fixture({ id: 2, kickoff: '2026-12-20T12:00:00Z' }),
      fixture({ id: 3, kickoff: '2026-11-28T12:00:00Z' }),
      fixture({ id: 4, kickoff: '2026-12-06T11:00:00Z' }),
    ]
    expect(ordered(rows, now).map((row) => row.id)).toEqual([4, 2, 3, 1])
    expect(rows.map((row) => row.id)).toEqual([1, 2, 3, 4])
  })
  it('keeps repeated months as consecutive groups', () => {
    const rows = [
      fixture({ id: 1, kickoff: '2026-11-28T12:00:00Z' }),
      fixture({ id: 2, kickoff: '2026-12-06T11:00:00Z' }),
      fixture({ id: 3, kickoff: '2026-11-15T12:00:00Z' }),
      fixture({ id: 4, kickoff: '2026-10-25T12:00:00Z' }),
    ]
    expect(byMonth(rows, Date.parse('2026-11-20T09:00:00Z')).map(({ label, rows }) => [label, rows.map((row) => row.id)])).toEqual([
      ['NOVEMBER 2026', [1]], ['DECEMBER 2026', [2]], ['NOVEMBER 2026', [3]], ['OCTOBER 2026', [4]],
    ])
  })
  it('groups adjacent rows in the same month', () => {
    const rows = [
      fixture({ id: 1, kickoff: '2026-12-20T12:00:00Z' }),
      fixture({ id: 2, kickoff: '2026-12-06T11:00:00Z' }),
      fixture({ id: 3, kickoff: '2026-11-15T12:00:00Z' }),
      fixture({ id: 4, kickoff: '2026-11-01T12:00:00Z' }),
    ]
    expect(byMonth(rows, now).map(({ label, rows }) => [label, rows.map((row) => row.id)])).toEqual([
      ['DECEMBER 2026', [2, 1]], ['NOVEMBER 2026', [3, 4]],
    ])
    expect(byMonth([], now)).toEqual([])
  })
  it('chooses the soonest fixture from any team', () => {
    const academy = fixture({ id: 2, team: 'academy', kickoff: '2026-12-02T11:00:00Z' })
    expect(nextFixture([fixture(), academy], now)).toEqual(academy)
    expect(nextFixture([fixture({ kickoff: '2026-12-01T09:00:00Z' })], now)).toBeNull()
    expect(nextFixture([], now)).toBeNull()
  })
  it('chooses the latest scored result of the requested team', () => {
    const result = fixture({ id: 2, kickoff: '2026-11-15T12:00:00Z', score_for: 0, score_against: 12 })
    const rows = [
      fixture({ kickoff: '2026-11-28T12:00:00Z' }), result,
      fixture({ team: 'women', kickoff: '2026-11-29T12:00:00Z', score_for: 24, score_against: 12 }),
      fixture({ kickoff: '2026-11-01T12:00:00Z', score_for: 12, score_against: 12 }),
      fixture({ kickoff: '2026-11-30T12:00:00Z', score_for: 12 }),
    ]
    expect(lastResult(rows, 'men', now)).toEqual(result)
    expect(lastResult(rows, 'academy', now)).toBeNull()
    expect(lastResult([], 'men', now)).toBeNull()
  })
})

describe('Hoima time and countdown', () => {
  it('splits whole seconds into countdown units', () => {
    expect(countdown(new Date(now + (3 * 86400 + 4 * 3600 + 12 * 60 + 5) * 1000).toISOString(), now)).toEqual({ days: 3, hours: 4, minutes: 12, seconds: '05' })
    expect(countdown(new Date(now + 1999).toISOString(), now)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: '01' })
  })
  it('never counts below zero', () => {
    expect(countdown('2026-11-30T09:00:00Z', now)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: '00' })
    expect(countdown('2026-12-01T09:00:00Z', now)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: '00' })
  })
  it('shows Sunday 6 December at 14:00 in Hoima', () => {
    expect(hoimaDay('2026-12-06T11:00:00Z')).toBe('Sun 6 Dec')
    expect(hoimaTime('2026-12-06T11:00:00Z')).toBe('14:00')
  })
  it('uses the next local day and month across UTC boundaries', () => {
    expect(hoimaDay('2026-12-06T22:30:00Z')).toBe('Mon 7 Dec')
    expect(hoimaTime('2026-12-06T22:30:00Z')).toBe('01:30')
    expect(hoimaMonth('2026-11-30T22:00:00Z')).toBe('DECEMBER 2026')
  })
})
