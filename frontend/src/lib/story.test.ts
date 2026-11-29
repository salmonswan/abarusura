import { describe, expect, it } from 'vitest'
import { ballTop, currentStep, progressOf, steps } from './story'

describe('story reading progress', () => {
  it('presents the four chapters in reading order', () => {
    expect(steps.map(({ year, heading }) => [year, heading])).toEqual([
      ['1890s', 'The Abarusura'], ['2025', 'Seven social workers'],
      ['Today', 'The academy'], ['Next', 'The Kabalega 7s'],
    ])
  })
  it.each([[-1, 4], [0, 4], [0.5, 49], [1, 94], [2, 94]])(
    'keeps ball progress %s inside the try lines at %s percent', (progress, want) => {
      expect(ballTop(progress)).toBe(want)
    },
  )
  it.each([[800, 2400, 800, 0], [400, 2400, 800, 0], [-800, 2400, 800, 0.5], [-2000, 2400, 800, 1], [-3000, 2400, 800, 1]])(
    'maps steps top %s and height %s to viewport %s progress %s', (top, height, viewport, want) => {
      expect(progressOf(top, height, viewport)).toBe(want)
    },
  )
  it.each([
    [[500, 1200, 1900, 2600], 0], [[-600, 100, 800, 1500], 1],
    [[-2200, -1500, -800, -100], 3], [[440, 1140, 1840, 2540], 0],
  ] as [number[], number][])('selects the last chapter above the reading line for %j', (tops, want) => {
    expect(currentStep(tops, 800)).toBe(want)
  })
})
