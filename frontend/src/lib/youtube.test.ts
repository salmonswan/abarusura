import { describe, expect, it } from 'vitest'
import { youtubeId } from './youtube'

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
