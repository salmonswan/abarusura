export type Team = 'men' | 'women' | 'academy'
export type Fixture = {
  id: number
  kickoff: string
  team: Team
  opponent: string | null
  title: string | null
  home_away: 'home' | 'away'
  venue: string | null
  score_for: number | null
  score_against: number | null
}

type Now = number | Date
function scored(f: Fixture): boolean {
  return f.score_for !== null && f.score_against !== null
}

export function pill(f: Fixture, now: Now): 'Won' | 'Lost' | 'Drawn' | 'Played' | 'Upcoming' {
  if (scored(f)) {
    if (f.score_for! > f.score_against!) return 'Won'
    if (f.score_for! < f.score_against!) return 'Lost'
    return 'Drawn'
  }
  return Date.parse(f.kickoff) > Number(now) ? 'Upcoming' : 'Played'
}

export function matchLine(f: Fixture): string {
  if (f.title) return f.title
  const home = f.home_away === 'home'
  const first = home ? 'Abarusura' : f.opponent
  const second = home ? f.opponent : 'Abarusura'
  if (!scored(f)) return `${first} v ${second}`
  const firstScore = home ? f.score_for : f.score_against
  const secondScore = home ? f.score_against : f.score_for
  return `${first} ${firstScore} - ${secondScore} ${second}`
}

export function stripScore(f: Fixture): string {
  return `${f.score_for} - ${f.score_against}`
}

export function resultWords(f: Fixture): string {
  const word = f.score_for! > f.score_against! ? 'won' : f.score_for! < f.score_against! ? 'lost' : 'drawn'
  return `v ${f.opponent}, ${word}`
}

export function teamLabel(team: Team): string {
  return { men: 'Men', women: 'Women', academy: 'Academy' }[team]
}

export function homeAwayLabel(homeAway: Fixture['home_away']): string {
  return homeAway === 'home' ? 'Home' : 'Away'
}

export function ordered(list: readonly Fixture[], now: Now): Fixture[] {
  const time = Number(now)
  return [...list].sort((a, b) => {
    const aTime = Date.parse(a.kickoff)
    const bTime = Date.parse(b.kickoff)
    const aFuture = aTime > time
    const bFuture = bTime > time
    if (aFuture !== bFuture) return aFuture ? -1 : 1
    return aFuture ? aTime - bTime : bTime - aTime
  })
}

export function byMonth(list: readonly Fixture[], now: Now): { label: string; rows: Fixture[] }[] {
  const groups: { label: string; rows: Fixture[] }[] = []
  for (const row of ordered(list, now)) {
    const label = hoimaMonth(row.kickoff)
    const last = groups.at(-1)
    if (last?.label === label) last.rows.push(row)
    else groups.push({ label, rows: [row] })
  }
  return groups
}

export function nextFixture(list: readonly Fixture[], now: Now): Fixture | null {
  let next: Fixture | null = null
  let nextTime = Infinity
  for (const row of list) {
    const time = Date.parse(row.kickoff)
    if (time > Number(now) && time < nextTime) {
      next = row
      nextTime = time
    }
  }
  return next
}

export function lastResult(list: readonly Fixture[], team: Team, now: Now): Fixture | null {
  let last: Fixture | null = null
  let lastTime = -Infinity
  for (const row of list) {
    if (row.team !== team || !scored(row)) continue
    const time = Date.parse(row.kickoff)
    if (time <= Number(now) && time > lastTime) {
      last = row
      lastTime = time
    }
  }
  return last
}

export function countdown(kickoff: string, now: Now): { days: number; hours: number; minutes: number; seconds: string } {
  const total = Math.max(0, Math.floor((Date.parse(kickoff) - Number(now)) / 1000))
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor(total / 3600) % 24,
    minutes: Math.floor(total / 60) % 60,
    seconds: String(total % 60).padStart(2, '0'),
  }
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Kampala', weekday: 'short', day: 'numeric', month: 'short',
})
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Kampala', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const monthFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Kampala', month: 'long', year: 'numeric',
})

export function hoimaDay(iso: string): string {
  return dayFormat.format(new Date(iso)).replace(',', '')
}

export function hoimaTime(iso: string): string {
  return timeFormat.format(new Date(iso))
}

export function hoimaMonth(iso: string): string {
  return monthFormat.format(new Date(iso)).toUpperCase()
}
