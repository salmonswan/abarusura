/** The club line in the footer, after the copyright year. */
export const FOOTER_TEXT = 'Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima'

const yearFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', year: 'numeric' })

/** The calendar year of `now` in Kampala time. */
export function kampalaYear(now: Date): number {
  return Number(yearFormat.format(now))
}

/** The footer text: the copyright sign, the Kampala year of `now`, then the club line. */
export function footerText(now: Date): string {
  return `© ${kampalaYear(now)} ${FOOTER_TEXT}`
}
