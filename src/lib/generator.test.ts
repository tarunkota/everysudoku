import { describe, expect, it } from 'vitest'
import {
  formatIndex,
  MAX_INDEX,
  ORBIT_SIZE,
  parseIndex,
  REPRESENTATIVE_COUNT,
  sliderToIndex,
  SLIDER_RESOLUTION,
  TOTAL_PUZZLES,
  unrank,
} from './generator'

const solution = Uint8Array.from(
  Array.from({ length: 81 }, (_, index) => {
    const row = Math.floor(index / 9)
    const column = index % 9
    return ((row * 3 + Math.floor(row / 3) + column) % 9) + 1
  }),
)
const puzzle = Uint8Array.from(solution, (digit, index) => (index < 17 ? digit : 0))

describe('version 1 indexing', () => {
  it('defines the complete BigInt range', () => {
    expect(TOTAL_PUZZLES).toBe(REPRESENTATIVE_COUNT * ORBIT_SIZE)
    expect(sliderToIndex(SLIDER_RESOLUTION)).toBe(MAX_INDEX)
  })

  it('parses exact indexes without Number conversion', () => {
    expect(parseIndex('34,321 2')).toBe(343212n)
    expect(parseIndex('-1')).toBeNull()
    expect(parseIndex('1.5')).toBeNull()
    expect(parseIndex(TOTAL_PUZZLES.toString())).toBeNull()
    expect(formatIndex(343212n)).toBe('343,212')
  })

  it('deterministically transforms a representative and its solution', () => {
    const generated = unrank(0n, puzzle, solution)
    expect(generated.puzzle.filter(Boolean)).toHaveLength(17)
    expect(generated.puzzle.every((digit, index) => !digit || digit === generated.solution[index])).toBe(true)
    expect(unrank(0n, puzzle, solution)).toEqual(generated)
  })

  it('keeps transformations valid away from index zero', () => {
    const generated = unrank(987_654_321n, puzzle, solution)
    expect(generated.puzzle.filter(Boolean)).toHaveLength(17)
    expect(new Set(generated.solution.slice(0, 9)).size).toBe(9)
    expect(generated.puzzle.every((digit, index) => !digit || digit === generated.solution[index])).toBe(true)
  })
})
