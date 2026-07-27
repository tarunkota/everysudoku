export const ENUMERATION_VERSION = 1
export const REPRESENTATIVE_COUNT = 49_158n
export const DIGIT_PERMUTATIONS = 362_880n
export const POSITION_TRANSFORMATIONS = 3_359_232n
export const ORBIT_SIZE = DIGIT_PERMUTATIONS * POSITION_TRANSFORMATIONS
export const TOTAL_PUZZLES = REPRESENTATIVE_COUNT * ORBIT_SIZE
export const MAX_INDEX = TOTAL_PUZZLES - 1n
export const SLIDER_RESOLUTION = 1_000_000n

export type GeneratedPuzzle = {
  index: string
  puzzle: number[]
  solution: number[]
  representative: number
}

const PERMUTATIONS_3: readonly (readonly number[])[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]

export function sliderToIndex(value: bigint): bigint {
  return (value * MAX_INDEX) / SLIDER_RESOLUTION
}

export function indexToSlider(index: bigint): number {
  return Number((index * SLIDER_RESOLUTION) / MAX_INDEX)
}

export function parseIndex(value: string): bigint | null {
  const normalized = value.replace(/[,\s]/g, '')
  if (!/^\d+$/.test(normalized)) return null
  const index = BigInt(normalized)
  return index < TOTAL_PUZZLES ? index : null
}

export function formatIndex(index: bigint): string {
  return index.toLocaleString('en-US')
}

function unrankPermutation(rank: number, size: number): number[] {
  const available = Array.from({ length: size }, (_, index) => index)
  const result: number[] = []
  let remainder = rank
  for (let places = size; places > 0; places -= 1) {
    let factorial = 1
    for (let factor = 2; factor < places; factor += 1) factorial *= factor
    const selected = Math.floor(remainder / factorial)
    remainder %= factorial
    result.push(available.splice(selected, 1)[0])
  }
  return result
}

function decodePosition(rank: bigint) {
  const choices: number[] = []
  let remainder = rank
  for (let part = 0; part < 8; part += 1) {
    choices.push(Number(remainder % 6n))
    remainder /= 6n
  }
  const transpose = remainder === 1n
  const bandOrder = PERMUTATIONS_3[choices[0]]
  const rowOrders = choices.slice(1, 4).map((choice) => PERMUTATIONS_3[choice])
  const stackOrder = PERMUTATIONS_3[choices[4]]
  const columnOrders = choices.slice(5, 8).map((choice) => PERMUTATIONS_3[choice])

  const rows = bandOrder.flatMap((band) =>
    rowOrders[band].map((row) => band * 3 + row),
  )
  const columns = stackOrder.flatMap((stack) =>
    columnOrders[stack].map((column) => stack * 3 + column),
  )
  return { rows, columns, transpose }
}

function transform(
  source: Uint8Array,
  positionRank: bigint,
  digitRank: number,
): number[] {
  const { rows, columns, transpose } = decodePosition(positionRank)
  const digitMapping = unrankPermutation(digitRank, 9).map((digit) => digit + 1)
  const result = new Array<number>(81)

  for (let row = 0; row < 9; row += 1) {
    for (let column = 0; column < 9; column += 1) {
      const sourceRow = transpose ? rows[column] : rows[row]
      const sourceColumn = transpose ? columns[row] : columns[column]
      const digit = source[sourceRow * 9 + sourceColumn]
      result[row * 9 + column] = digit === 0 ? 0 : digitMapping[digit - 1]
    }
  }
  return result
}

export function unrank(
  index: bigint,
  representatives: Uint8Array,
  solutions: Uint8Array,
): GeneratedPuzzle {
  if (index < 0n || index >= TOTAL_PUZZLES) {
    throw new RangeError('Puzzle index is outside the version 1 range.')
  }

  const representative = Number(index / ORBIT_SIZE)
  const localIndex = index % ORBIT_SIZE
  const digitRank = Number(localIndex % DIGIT_PERMUTATIONS)
  const positionRank = localIndex / DIGIT_PERMUTATIONS
  const start = representative * 81
  const end = start + 81

  return {
    index: index.toString(),
    representative,
    puzzle: transform(representatives.subarray(start, end), positionRank, digitRank),
    solution: transform(solutions.subarray(start, end), positionRank, digitRank),
  }
}

export function randomIndex(): bigint {
  const bytes = new Uint8Array(8)
  const ceiling = (1n << 64n) - ((1n << 64n) % TOTAL_PUZZLES)
  let candidate: bigint
  do {
    crypto.getRandomValues(bytes)
    candidate = bytes.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n)
  } while (candidate >= ceiling)
  return candidate % TOTAL_PUZZLES
}
