import { describe, expect, it } from 'vitest'
import {
  albumDate, albumHref, kindLabel, MAX_ALBUM_ID, parseAlbumId, photoAlt, photoCaption, stepPhoto, swipeStep, thumbUrl, viewerIndexes, webUrl,
} from './gallery'

describe('parseAlbumId', () => {
  it.each([
    ['1', 1],
    ['7', 7],
    ['42', 42],
    ['2147483647', 2147483647],
  ])('accepts %s', (raw, id) => {
    expect(parseAlbumId(raw)).toBe(id)
  })

  it.each([
    [null],
    [undefined],
    [''],
    [' 1'],
    ['1 '],
    ['0'],
    ['00'],
    ['01'],
    ['-1'],
    ['+1'],
    ['1.0'],
    ['1.5'],
    ['1e3'],
    ['0x1f'],
    ['abc'],
    ['１'],
    ['2147483648'],
    ['9999999999'],
    ['9007199254740993'],
    ['99999999999'],
    [3],
  ])('refuses %j', (raw) => {
    expect(parseAlbumId(raw)).toBeNull()
  })

  it('uses the Postgres integer limit', () => {
    expect(MAX_ALBUM_ID).toBe(2147483647)
  })
})

describe('albumHref', () => {
  it('links to the album page with the id in the query', () => {
    expect(albumHref(12)).toBe('/gallery/album?id=12')
  })
})

describe('thumbUrl', () => {
  it('asks the photo route for the thumbnail size', () => {
    const photo = 'https://cms.example.org/album-photos/0b4a0c5e-8a5f-4f0e-9a51-6f3b1f0f8c11'
    expect(thumbUrl(photo)).toBe(`${photo}?size=thumb`)
  })
})

describe('kindLabel', () => {
  it('names the album type', () => {
    expect(kindLabel('match')).toBe('Match')
    expect(kindLabel('event')).toBe('Event')
  })
})

describe('albumDate', () => {
  it.each([
    ['2099-12-06', 'Sun 6 Dec 2099'],
    ['2026-11-28', 'Sat 28 Nov 2026'],
    ['2026-01-01', 'Thu 1 Jan 2026'],
    ['2026-12-31', 'Thu 31 Dec 2026'],
  ])('shows %s as the Kampala calendar day %s', (date, label) => {
    expect(albumDate(date)).toBe(label)
  })

  it('shows the same day whatever the visitor time zone', () => {
    // The formatter fixes Africa/Kampala, so the label does not move with the process zone.
    const original = process.env.TZ
    try {
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
        process.env.TZ = zone
        expect(albumDate('2099-12-06')).toBe('Sun 6 Dec 2099')
      }
    } finally {
      process.env.TZ = original
    }
  })

  it.each(['', 'soon', '2026-13-01', '2026-02-30', '06/12/2099'])('shows %j as it is when it is not a calendar date', (date) => {
    expect(albumDate(date)).toBe(date)
  })
})

describe('photoAlt', () => {
  it('numbers the photo and names the album', () => {
    expect(photoAlt(1, 50, 'Kabalega 7s')).toBe('Photo 1 of 50, Kabalega 7s')
    expect(photoAlt(50, 50, 'Kabalega 7s')).toBe('Photo 50 of 50, Kabalega 7s')
  })
})

describe('webUrl', () => {
  it('is the photo route with no size, the public web copy', () => {
    const photo = 'https://cms.example.org/album-photos/0b4a0c5e-8a5f-4f0e-9a51-6f3b1f0f8c11'
    expect(webUrl(photo)).toBe(photo)
  })
})

describe('stepPhoto', () => {
  it('moves to the next or previous photo', () => {
    expect(stepPhoto(0, 1, 3)).toBe(1)
    expect(stepPhoto(1, 1, 3)).toBe(2)
    expect(stepPhoto(2, -1, 3)).toBe(1)
    expect(stepPhoto(1, -1, 3)).toBe(0)
  })

  it('does not move past either end and never wraps', () => {
    expect(stepPhoto(0, -1, 3)).toBeNull()
    expect(stepPhoto(2, 1, 3)).toBeNull()
    expect(stepPhoto(0, 1, 1)).toBeNull()
    expect(stepPhoto(0, -1, 1)).toBeNull()
  })

  it('does not move for a zero step', () => {
    expect(stepPhoto(1, 0, 3)).toBeNull()
  })
})

describe('swipeStep', () => {
  it('goes to the next photo on a left swipe and the previous on a right swipe', () => {
    expect(swipeStep(-80, 5)).toBe(1)
    expect(swipeStep(80, -5)).toBe(-1)
  })

  it('needs at least 50px across', () => {
    expect(swipeStep(-50, 0)).toBe(1)
    expect(swipeStep(50, 0)).toBe(-1)
    expect(swipeStep(-49, 0)).toBe(0)
    expect(swipeStep(49, 0)).toBe(0)
    expect(swipeStep(0, 0)).toBe(0)
  })

  it('ignores a move that is mostly up or down', () => {
    expect(swipeStep(-60, 80)).toBe(0)
    expect(swipeStep(60, -80)).toBe(0)
    expect(swipeStep(-60, 60)).toBe(0)
    expect(swipeStep(-60, -59)).toBe(1)
  })

  it('takes a different threshold', () => {
    expect(swipeStep(-90, 0, 100)).toBe(0)
    expect(swipeStep(-100, 0, 100)).toBe(1)
  })
})

describe('viewerIndexes', () => {
  it('loads the first photo and the next one', () => {
    expect(viewerIndexes(0, 50)).toEqual([0, 1])
  })

  it('loads a middle photo and both neighbours', () => {
    expect(viewerIndexes(24, 50)).toEqual([23, 24, 25])
  })

  it('loads the last photo and the one before it', () => {
    expect(viewerIndexes(49, 50)).toEqual([48, 49])
  })

  it('loads only the photo in an album of one', () => {
    expect(viewerIndexes(0, 1)).toEqual([0])
  })

  it('loads nothing for an empty album or an index out of range', () => {
    expect(viewerIndexes(0, 0)).toEqual([])
    expect(viewerIndexes(5, 3)).toEqual([])
    expect(viewerIndexes(-1, 3)).toEqual([])
  })
})

describe('photoCaption', () => {
  it('numbers the photo', () => {
    expect(photoCaption(2, 3)).toBe('Photo 2 of 3')
  })
})
