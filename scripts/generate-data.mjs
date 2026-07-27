import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { cpus } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

const SOURCE_URL =
  'https://raw.githubusercontent.com/denis-berthier/Sudoku-classif/main/Royle-49158-17c/puzzles.txt'
const CACHE_PATH = resolve('.cache/royle-49158-puzzles.txt')
const OUTPUT_PATH = resolve('public/data/puzzles-v1.bin')
const EXPECTED_COUNT = 49_158
const RECORD_SIZE = 81
const ALL_DIGITS = 0b1111111110

async function getSource() {
  if (existsSync(CACHE_PATH)) return readFile(CACHE_PATH, 'utf8')
  console.log(`Downloading representative puzzles from ${SOURCE_URL}`)
  const response = await fetch(SOURCE_URL)
  if (!response.ok) throw new Error(`Download failed: ${response.status}`)
  const source = await response.text()
  await mkdir(dirname(CACHE_PATH), { recursive: true })
  await writeFile(CACHE_PATH, source)
  return source
}

function solve(input) {
  const cells = Uint8Array.from(input)
  const rows = new Uint16Array(9)
  const columns = new Uint16Array(9)
  const boxes = new Uint16Array(9)

  for (let index = 0; index < 81; index += 1) {
    const digit = cells[index]
    if (!digit) continue
    const row = Math.floor(index / 9)
    const column = index % 9
    const box = Math.floor(row / 3) * 3 + Math.floor(column / 3)
    const bit = 1 << digit
    if ((rows[row] | columns[column] | boxes[box]) & bit) return null
    rows[row] |= bit
    columns[column] |= bit
    boxes[box] |= bit
  }

  function search() {
    let target = -1
    let targetMask = 0
    let fewest = 10
    for (let index = 0; index < 81; index += 1) {
      if (cells[index]) continue
      const row = Math.floor(index / 9)
      const column = index % 9
      const box = Math.floor(row / 3) * 3 + Math.floor(column / 3)
      const mask = ALL_DIGITS & ~(rows[row] | columns[column] | boxes[box])
      const count = countBits(mask)
      if (count === 0) return false
      if (count < fewest) {
        target = index
        targetMask = mask
        fewest = count
        if (count === 1) break
      }
    }
    if (target === -1) return true

    const row = Math.floor(target / 9)
    const column = target % 9
    const box = Math.floor(row / 3) * 3 + Math.floor(column / 3)
    for (let mask = targetMask; mask; mask &= mask - 1) {
      const bit = mask & -mask
      const digit = 31 - Math.clz32(bit)
      cells[target] = digit
      rows[row] |= bit
      columns[column] |= bit
      boxes[box] |= bit
      if (search()) return true
      cells[target] = 0
      rows[row] ^= bit
      columns[column] ^= bit
      boxes[box] ^= bit
    }
    return false
  }

  return search() ? cells : null
}

function countBits(value) {
  let count = 0
  for (let remaining = value; remaining; remaining &= remaining - 1) count += 1
  return count
}

async function main() {
  const source = await getSource()
  const puzzles = source
    .trim()
    .split(/\r?\n/)
    .map((line) => line.slice(0, 81).replaceAll('.', '0'))

  if (puzzles.length !== EXPECTED_COUNT) {
    throw new Error(`Expected ${EXPECTED_COUNT} puzzles, found ${puzzles.length}`)
  }

  const representatives = new Uint8Array(EXPECTED_COUNT * RECORD_SIZE)
  const solutions = new Uint8Array(EXPECTED_COUNT * RECORD_SIZE)
  const started = performance.now()
  const workerCount = Math.min(12, cpus().length, puzzles.length)
  const chunkSize = Math.ceil(puzzles.length / workerCount)
  let completed = 0
  console.log(`Solving ${EXPECTED_COUNT} puzzles with ${workerCount} workers`)
  await Promise.all(
    Array.from({ length: workerCount }, (_, workerIndex) => {
      const start = workerIndex * chunkSize
      const chunk = puzzles.slice(start, Math.min(start + chunkSize, puzzles.length))
      if (!chunk.length) return Promise.resolve()
      return new Promise((resolveWorker, rejectWorker) => {
        const worker = new Worker(new URL(import.meta.url), {
          workerData: { start, puzzles: chunk },
        })
        worker.on('message', (message) => {
          if (message.type === 'done') {
            representatives.set(message.representatives, message.start * RECORD_SIZE)
            solutions.set(message.solutions, message.start * RECORD_SIZE)
            completed += message.count
            console.log(`Solved ${completed}/${EXPECTED_COUNT}`)
            resolveWorker()
          } else if (message.type === 'error') {
            rejectWorker(new Error(message.message))
          }
        })
        worker.on('error', rejectWorker)
        worker.on('exit', (code) => {
          if (code !== 0) rejectWorker(new Error(`Data worker exited with code ${code}`))
        })
      })
    }),
  )

  const header = new Uint8Array(12)
  header.set(new TextEncoder().encode('ESD1'))
  const view = new DataView(header.buffer)
  view.setUint32(4, EXPECTED_COUNT, true)
  view.setUint32(8, RECORD_SIZE, true)
  const output = new Uint8Array(header.length + representatives.length + solutions.length)
  output.set(header)
  output.set(representatives, header.length)
  output.set(solutions, header.length + representatives.length)
  await mkdir(dirname(OUTPUT_PATH), { recursive: true })
  await writeFile(OUTPUT_PATH, output)
  console.log(
    `Wrote ${(output.length / 1024 / 1024).toFixed(2)} MiB to ${OUTPUT_PATH} in ${(
      (performance.now() - started) /
      1000
    ).toFixed(1)}s`,
  )
}

function runWorker() {
  const { start, puzzles } = workerData
  const representatives = new Uint8Array(puzzles.length * RECORD_SIZE)
  const solutions = new Uint8Array(puzzles.length * RECORD_SIZE)
  for (let localIndex = 0; localIndex < puzzles.length; localIndex += 1) {
    const puzzle = Uint8Array.from(puzzles[localIndex], Number)
    const clueCount = puzzle.reduce((count, digit) => count + Number(digit > 0), 0)
    if (clueCount !== 17) {
      parentPort.postMessage({ type: 'error', message: `Puzzle ${start + localIndex} has ${clueCount} clues` })
      return
    }
    const solution = solve(puzzle)
    if (!solution) {
      parentPort.postMessage({ type: 'error', message: `Puzzle ${start + localIndex} has no solution` })
      return
    }
    representatives.set(puzzle, localIndex * RECORD_SIZE)
    solutions.set(solution, localIndex * RECORD_SIZE)
  }
  parentPort.postMessage(
    { type: 'done', start, count: puzzles.length, representatives, solutions },
    [representatives.buffer, solutions.buffer],
  )
}

if (isMainThread) await main()
else runWorker()
