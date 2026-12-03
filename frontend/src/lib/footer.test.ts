import { describe, expect, it } from 'vitest'
import { FOOTER_TEXT, buildInstant, footerText, kampalaYear } from './footer'

describe('footerText', () => {
  it('starts with the copyright sign and the year, then the club line', () => {
    expect(footerText(new Date('2026-06-15T12:00:00Z'))).toBe(
      '© 2026 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda',
    )
  })

  it('keeps the existing club line', () => {
    expect(FOOTER_TEXT).toBe('Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda')
  })

  it('ends with the town and the country', () => {
    expect(FOOTER_TEXT.endsWith(' · Hoima, Uganda')).toBe(true)
    expect(footerText(new Date('2026-06-15T12:00:00Z')).endsWith('· Hoima, Uganda')).toBe(true)
  })

  it('uses the new year once it is past midnight in Kampala', () => {
    expect(footerText(new Date('2026-12-31T21:30:00Z'))).toBe(
      '© 2027 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda',
    )
  })

  it('keeps the old year until midnight in Kampala', () => {
    expect(footerText(new Date('2026-12-31T20:59:59Z'))).toBe(
      '© 2026 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda',
    )
  })
})

describe('kampalaYear', () => {
  it('is the year in Kampala, not UTC', () => {
    expect(kampalaYear(new Date('2026-12-31T21:00:00Z'))).toBe(2027)
    expect(kampalaYear(new Date('2026-12-31T20:59:59Z'))).toBe(2026)
  })
})

describe('buildInstant', () => {
  it('reads the build time from the build version, a millisecond timestamp', () => {
    expect(buildInstant('1798752600000').toISOString()).toBe('2026-12-31T21:30:00.000Z')
  })

  it('gives the Kampala build year on both sides of New Year', () => {
    expect(footerText(buildInstant(String(Date.parse('2026-12-31T21:30:00Z'))))).toBe(
      '© 2027 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda',
    )
    expect(footerText(buildInstant(String(Date.parse('2026-12-31T20:59:59Z'))))).toBe(
      '© 2026 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda',
    )
  })

  it('refuses a version that is not a timestamp, so the build fails loudly', () => {
    expect(() => buildInstant('abc123')).toThrow()
    expect(() => buildInstant('')).toThrow()
    expect(() => buildInstant('12.5')).toThrow()
  })
})
