/// <reference lib="webworker" />

import { TOTAL_PUZZLES, unrank } from './lib/generator'

const DATA_URL = new URL('../data/puzzles-v1.bin', self.location.href)
const HEADER_SIZE = 12
const RECORD_SIZE = 81

let representatives: Uint8Array | null = null
let solutions: Uint8Array | null = null

function post(message: unknown) {
  self.postMessage(message)
}

async function initialize() {
  try {
    const response = await fetch(DATA_URL)
    if (!response.ok || !response.body) {
      throw new Error(`Puzzle data could not be loaded (${response.status}).`)
    }

    const totalBytes = Number(response.headers.get('content-length') ?? 0)
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let loaded = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      loaded += value.length
      post({ type: 'progress', loaded, total: totalBytes })
    }

    const file = new Uint8Array(loaded)
    let offset = 0
    for (const chunk of chunks) {
      file.set(chunk, offset)
      offset += chunk.length
    }

    const magic = new TextDecoder().decode(file.subarray(0, 4))
    const view = new DataView(file.buffer)
    const count = view.getUint32(4, true)
    const recordSize = view.getUint32(8, true)
    if (magic !== 'ESD1' || recordSize !== RECORD_SIZE) {
      throw new Error('Puzzle data is not compatible with enumeration version 1.')
    }

    const valuesPerSection = count * RECORD_SIZE
    representatives = file.slice(HEADER_SIZE, HEADER_SIZE + valuesPerSection)
    solutions = file.slice(
      HEADER_SIZE + valuesPerSection,
      HEADER_SIZE + valuesPerSection * 2,
    )
    post({ type: 'ready', count, totalPuzzles: TOTAL_PUZZLES.toString() })
  } catch (error) {
    post({
      type: 'error',
      message: error instanceof Error ? error.message : 'Puzzle data could not be loaded.',
    })
  }
}

self.onmessage = (event: MessageEvent<{ type: string; index?: string }>) => {
  if (event.data.type === 'init') {
    void initialize()
    return
  }
  if (event.data.type === 'generate' && event.data.index) {
    if (!representatives || !solutions) {
      post({ type: 'error', message: 'The puzzle generator is not ready yet.' })
      return
    }
    try {
      post({ type: 'generated', ...unrank(BigInt(event.data.index), representatives, solutions) })
    } catch (error) {
      post({
        type: 'error',
        message: error instanceof Error ? error.message : 'Puzzle generation failed.',
      })
    }
  }
}

export {}
