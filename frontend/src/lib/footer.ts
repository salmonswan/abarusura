/** The club line in the footer, after the copyright year. */
export const FOOTER_TEXT = 'Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda'

const yearFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', year: 'numeric' })

/** The calendar year of `now` in Kampala time. */
export function kampalaYear(now: Date): number {
  return Number(yearFormat.format(now))
}

/** The footer text: the copyright sign, the Kampala year of `now`, then the club line. */
export function footerText(now: Date): string {
  return `© ${kampalaYear(now)} ${FOOTER_TEXT}`
}

/**
 * The build time, read from the SvelteKit build version (`version` from `$app/env`).
 * SvelteKit sets it once per build to `Date.now()` and bakes it into the server and the
 * client bundles, so every page, the 404 page and the hydrated client share one instant.
 * Throws if the version is not a millisecond timestamp, so a changed `version.name`
 * breaks the build instead of showing a wrong year.
 */
export function buildInstant(version: string): Date {
  if (!/^\d+$/.test(version)) throw new Error(`Build version "${version}" is not a timestamp`)
  return new Date(Number(version))
}
