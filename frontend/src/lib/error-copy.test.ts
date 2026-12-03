import { describe, expect, it } from 'vitest'
import { errorCopy } from './error-copy'

const sentences = (text: string) => text.split(/[.!?](\s|$)/).filter((part) => part.trim().length > 0)

describe('errorCopy', () => {
  it('gives the not found copy for 404', () => {
    expect(errorCopy(404)).toEqual({
      kicker: 'ERROR 404',
      title: 'Page not found',
      sentence: 'The address may be mistyped, or the page has moved.',
      description: 'This page of the Abarusura RFC site could not be found.',
    })
  })

  for (const status of [500, 503, 400, 0]) {
    it(`gives the general copy for ${status}`, () => {
      expect(errorCopy(status)).toEqual({
        kicker: 'SORRY',
        title: 'Something went wrong',
        sentence: 'Something broke on our side, so please try again soon.',
        description: 'Something went wrong on the Abarusura RFC site.',
      })
    })
  }

  for (const status of [404, 500, 503, 400, 0]) {
    it(`gives one short non-empty sentence for ${status}`, () => {
      const { kicker, title, sentence } = errorCopy(status)
      expect(kicker.trim()).not.toBe('')
      expect(title.trim()).not.toBe('')
      expect(sentence.trim()).not.toBe('')
      expect(sentences(sentence)).toHaveLength(1)
      expect(sentence.length).toBeLessThanOrEqual(80)
    })
  }

  it('gives different descriptions for not found and other errors', () => {
    expect(errorCopy(404).description).not.toBe(errorCopy(500).description)
  })

  for (const status of [500, 503, 400, 0]) {
    it(`never mentions a status code or a stack for ${status}`, () => {
      const text = Object.values(errorCopy(status)).join(' ')
      expect(text).not.toMatch(/\d/)
      expect(text.toLowerCase()).not.toContain('stack')
    })
  }
})
