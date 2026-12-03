import { readFileSync } from 'node:fs'

// The footer year is the year of the build, in Kampala time. SvelteKit writes the build
// time (ms since the epoch) to build/_app/version.json, so the expectation follows the
// build under test, not the clock of this run.
const { version } = JSON.parse(readFileSync(new URL('../../build/_app/version.json', import.meta.url), 'utf8')) as { version: string }
if (!/^\d+$/.test(version)) throw new Error(`Build version "${version}" is not a timestamp`)

export const buildYear = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', year: 'numeric' })
  .format(new Date(Number(version)))
