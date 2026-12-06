import { describe, expect, it } from 'vitest'
import { embedUrl, highlightLabel, watchUrl, youtubeId } from './youtube'

const id = 'dQw4w9WgXcQ'

describe('youtubeId', () => {
  it.each([
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/watch?v=${id}&t=42s`,
    `https://www.youtube.com/watch?feature=share&v=${id}`,
    `https://youtu.be/${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://m.youtube.com/shorts/${id}/`,
    `  https://youtu.be/${id}  `,
    `https://WWW.YouTube.com/watch?v=${id}`,
  ])('accepts %s', (url) => {
    expect(youtubeId(url)).toBe(id)
  })

  it('keeps ids with dashes and underscores', () => {
    expect(youtubeId('https://youtu.be/a-b_c-d_e-f')).toBe('a-b_c-d_e-f')
  })

  it.each([
    '',
    '   ',
    `javascript:alert(1)//https://youtu.be/${id}`,
    `http://www.youtube.com/watch?v=${id}`,
    `http://youtu.be/${id}`,
    `https://evil.example/watch?v=${id}`,
    `https://youtube.com.evil.example/watch?v=${id}`,
    `https://evilyoutube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://www.youtube.com:8443/watch?v=${id}`,
    `https://user:pass@www.youtube.com/watch?v=${id}`,
    `https://user@youtu.be/${id}`,
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${id}x`,
    `https://www.youtube.com/watch?v=${id.slice(0, 10)}!`,
    `https://www.youtube.com/watch?v=${id}&v=${id}`,
    `https://www.youtube.com/watch`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/shorts/${id}/extra`,
    `https://youtu.be/${id}/extra`,
    `https://youtu.be/`,
    `https://www.youtube.com/watch/?v=${id}`,
    `//www.youtube.com/watch?v=${id}`,
    `www.youtube.com/watch?v=${id}`,
    `data:text/html,https://youtu.be/${id}`,
    `https://www.youtube.com/watch?v=${id}#<script>`,
  ])('rejects %j', (url) => {
    expect(youtubeId(url)).toBeNull()
  })

  it.each([null, undefined, 42, {}, [], true])('rejects a non-string %j', (value) => {
    expect(youtubeId(value)).toBeNull()
  })
})

describe('embedUrl and watchUrl', () => {
  it('build the privacy-enhanced embed and the canonical watch link from a valid id', () => {
    expect(embedUrl(id)).toBe(`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`)
    expect(watchUrl(id)).toBe(`https://www.youtube.com/watch?v=${id}`)
    expect(embedUrl('a-b_c-d_e-f')).toBe('https://www.youtube-nocookie.com/embed/a-b_c-d_e-f?autoplay=1&rel=0')
  })

  it.each([
    'dQw4w9WgXc/', 'dQw4w9WgXc?', 'dQw4w9WgXc#', 'dQw4w9WgXc"', 'dQw4w9WgXc<', 'dQw4w9 gXcQ',
    'dQw4w9WgXc', 'dQw4w9WgXcQQ', '', ` ${id}`, `${id} `, `https://youtu.be/${id}`,
  ])('refuse the id %j', (bad) => {
    expect(embedUrl(bad)).toBeNull()
    expect(watchUrl(bad)).toBeNull()
  })

  it.each([null, undefined, 12345678901, {}, [id], { toString: () => id }])('refuse the non-string %j', (bad) => {
    expect(embedUrl(bad)).toBeNull()
    expect(watchUrl(bad)).toBeNull()
  })
})

describe('highlightLabel', () => {
  it('names a highlight by its title', () => {
    expect(highlightLabel('Final v Kasese', 1, 2)).toBe('Play highlight: Final v Kasese')
  })

  it.each([null, undefined, '', '   '])('names an untitled highlight by its place: %j', (title) => {
    expect(highlightLabel(title, 2, 3)).toBe('Play highlight 2 of 3')
  })

  it('returns a title with markup unchanged, as plain text', () => {
    const title = '<script>alert(1)</script><img src=x onerror="alert(2)">'
    expect(highlightLabel(title, 1, 1)).toBe(`Play highlight: ${title}`)
  })

  it('trims the title', () => {
    expect(highlightLabel('  Try time  ', 1, 1)).toBe('Play highlight: Try time')
  })
})
