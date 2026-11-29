import { describe, expect, it } from 'vitest'
import { nextTab } from './tabs'

describe('nextTab', () => {
  it.each([
    [0, 'ArrowRight', 1],
    [3, 'ArrowRight', 0],
    [2, 'ArrowLeft', 1],
    [0, 'ArrowLeft', 3],
    [2, 'Home', 0],
    [1, 'End', 3],
    [1, 'Tab', null],
  ])('moves tab %i with %s to %s', (index, key, expected) => {
    expect(nextTab(index as number, key as string, 4)).toBe(expected)
  })
})
