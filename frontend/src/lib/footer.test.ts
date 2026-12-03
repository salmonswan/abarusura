import { describe, expect, it } from 'vitest'
import { FOOTER_TEXT, footerText, kampalaYear } from './footer'

describe('footerText', () => {
  it('starts with the copyright sign and the year, then the club line', () => {
    expect(footerText(new Date('2026-06-15T12:00:00Z'))).toBe(
      '© 2026 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima',
    )
  })

  it('keeps the existing club line', () => {
    expect(FOOTER_TEXT).toBe('Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima')
  })

  it('uses the new year once it is past midnight in Kampala', () => {
    expect(footerText(new Date('2026-12-31T21:30:00Z'))).toBe(
      '© 2027 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima',
    )
  })

  it('keeps the old year until midnight in Kampala', () => {
    expect(footerText(new Date('2026-12-31T20:59:59Z'))).toBe(
      '© 2026 Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima',
    )
  })
})

describe('kampalaYear', () => {
  it('is the year in Kampala, not UTC', () => {
    expect(kampalaYear(new Date('2026-12-31T21:00:00Z'))).toBe(2027)
    expect(kampalaYear(new Date('2026-12-31T20:59:59Z'))).toBe(2026)
  })
})
