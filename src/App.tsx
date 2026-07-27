import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  ENUMERATION_VERSION,
  formatIndex,
  indexToSlider,
  MAX_INDEX,
  parseIndex,
  randomIndex,
  sliderToIndex,
  SLIDER_RESOLUTION,
  TOTAL_PUZZLES,
} from './lib/generator'

type Generated = {
  index: string
  puzzle: number[]
  solution: number[]
  representative: number
}

type HistoryEntry = {
  before: number[]
  after: number[]
  hintCell: number | null
}

const EMPTY_BOARD = Array<number>(81).fill(0)
const TOTAL_LABEL = formatIndex(TOTAL_PUZZLES)
const SOCIAL_LINKS = {
  linkedin: 'https://www.linkedin.com/',
  github: 'https://github.com/',
}

function initialIndex() {
  const params = new URLSearchParams(window.location.search)
  if (params.get('v') !== String(ENUMERATION_VERSION)) return 0n
  return parseIndex(params.get('p') ?? '') ?? 0n
}

function findConflicts(values: number[]) {
  const conflicts = new Set<number>()
  const groups: number[][] = []
  for (let row = 0; row < 9; row += 1) {
    groups.push(Array.from({ length: 9 }, (_, column) => row * 9 + column))
  }
  for (let column = 0; column < 9; column += 1) {
    groups.push(Array.from({ length: 9 }, (_, row) => row * 9 + column))
  }
  for (let boxRow = 0; boxRow < 3; boxRow += 1) {
    for (let boxColumn = 0; boxColumn < 3; boxColumn += 1) {
      groups.push(
        Array.from({ length: 9 }, (_, offset) => {
          const row = boxRow * 3 + Math.floor(offset / 3)
          const column = boxColumn * 3 + (offset % 3)
          return row * 9 + column
        }),
      )
    }
  }
  for (const group of groups) {
    const positions = new Map<number, number[]>()
    for (const index of group) {
      const value = values[index]
      if (!value) continue
      positions.set(value, [...(positions.get(value) ?? []), index])
    }
    for (const indexes of positions.values()) {
      if (indexes.length > 1) indexes.forEach((index) => conflicts.add(index))
    }
  }
  return conflicts
}

function Icon({ name }: { name: 'copy' | 'random' | 'undo' | 'redo' | 'hint' | 'eye' }) {
  const paths = {
    copy: <><rect x="8" y="8" width="10" height="10" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
    random: <><path d="M4 7h2.5c4 0 5 10 9 10H20" /><path d="m17 14 3 3-3 3M4 17h2.5c1.6 0 2.7-1.6 3.7-3.5M14 7c.5 0 1 .1 1.5 0H20" /><path d="m17 4 3 3-3 3" /></>,
    undo: <><path d="m9 7-5 5 5 5" /><path d="M20 17a7 7 0 0 0-7-7H4" /></>,
    redo: <><path d="m15 7 5 5-5 5" /><path d="M4 17a7 7 0 0 1 7-7h9" /></>,
    hint: <><path d="M9 18h6M10 22h4" /><path d="M8.2 14.5a7 7 0 1 1 7.6 0c-.7.5-.8 1.1-.8 1.5H9c0-.4-.1-1-.8-1.5Z" /></>,
    eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" /></>,
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24">{paths[name]}</svg>
}

export default function App() {
  const initialIndexRef = useRef(initialIndex())
  const requestedIndexRef = useRef(initialIndexRef.current)
  const workerRef = useRef<Worker | null>(null)
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [retryKey, setRetryKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadProgress, setLoadProgress] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [generated, setGenerated] = useState<Generated | null>(null)
  const [currentIndex, setCurrentIndex] = useState(initialIndexRef.current)
  const [sliderValue, setSliderValue] = useState(indexToSlider(initialIndexRef.current))
  const [inputValue, setInputValue] = useState(formatIndex(initialIndexRef.current))
  const [inputError, setInputError] = useState('')
  const [entries, setEntries] = useState<number[]>(EMPTY_BOARD)
  const [selectedCell, setSelectedCell] = useState<number | null>(null)
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([])
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([])
  const [hintCell, setHintCell] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [copied, setCopied] = useState(false)
  const sliderTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const worker = new Worker(new URL('./puzzle.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    setLoading(true)
    setLoadError('')
    setLoadProgress(0)
    worker.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
      const message = event.data
      if (message.type === 'progress') {
        const total = Number(message.total)
        setLoadProgress(total ? Number(message.loaded) / total : 0.25)
      } else if (message.type === 'ready') {
        setLoading(false)
        setLoadProgress(1)
        worker.postMessage({ type: 'generate', index: requestedIndexRef.current.toString() })
      } else if (message.type === 'generated') {
        const next = message as unknown as Generated & { type: string }
        if (next.index !== requestedIndexRef.current.toString()) return
        const index = BigInt(next.index)
        setGenerated(next)
        setCurrentIndex(index)
        setSliderValue(indexToSlider(index))
        setInputValue(formatIndex(index))
        setEntries([...EMPTY_BOARD])
        setUndoStack([])
        setRedoStack([])
        setHintCell(null)
        setSelectedCell(null)
        setAnnouncement(`Puzzle ${formatIndex(index)} ready.`)
        const url = new URL(window.location.href)
        url.search = ''
        url.searchParams.set('v', String(ENUMERATION_VERSION))
        url.searchParams.set('p', index.toString())
        window.history.replaceState({}, '', url)
      } else if (message.type === 'error') {
        setLoading(false)
        setLoadError(String(message.message))
      }
    }
    worker.postMessage({ type: 'init' })
    return () => {
      worker.terminate()
      if (sliderTimer.current) clearTimeout(sliderTimer.current)
    }
  }, [retryKey])

  const boardValues = useMemo(
    () => generated?.puzzle.map((given, index) => given || entries[index]) ?? EMPTY_BOARD,
    [entries, generated],
  )
  const conflicts = useMemo(() => findConflicts(boardValues), [boardValues])
  const hasProgress = generated?.puzzle.some((given, index) => !given && entries[index] !== 0) ?? false
  const isSolved =
    Boolean(generated) && boardValues.every((value, index) => value === generated!.solution[index])

  const pushEdit = (after: number[], nextHintCell: number | null = null) => {
    if (after.every((value, index) => value === entries[index])) return
    setUndoStack((history) => [...history, { before: [...entries], after: [...after], hintCell: nextHintCell }])
    setRedoStack([])
    setEntries(after)
    setHintCell(nextHintCell)
  }

  const enterDigit = (digit: number) => {
    if (selectedCell === null || !generated || generated.puzzle[selectedCell]) return
    const next = [...entries]
    next[selectedCell] = digit
    pushEdit(next)
  }

  const moveSelection = (rowDelta: number, columnDelta: number) => {
    const start = selectedCell ?? 0
    const row = (Math.floor(start / 9) + rowDelta + 9) % 9
    const column = ((start % 9) + columnDelta + 9) % 9
    const next = row * 9 + column
    setSelectedCell(next)
    cellRefs.current[next]?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault()
      enterDigit(Number(event.key))
    } else if (event.key === 'Backspace' || event.key === 'Delete' || event.key === '0') {
      event.preventDefault()
      enterDigit(0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveSelection(-1, 0)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveSelection(1, 0)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      moveSelection(0, -1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      moveSelection(0, 1)
    }
  }

  const requestPuzzle = (index: bigint) => {
    if (index === currentIndex && generated) return
    if (hasProgress && !window.confirm('Change puzzles? Your current progress will be cleared.')) {
      setInputValue(formatIndex(currentIndex))
      setSliderValue(indexToSlider(currentIndex))
      return
    }
    requestedIndexRef.current = index
    setEntries([...EMPTY_BOARD])
    setUndoStack([])
    setRedoStack([])
    setHintCell(null)
    setAnnouncement(`Generating puzzle ${formatIndex(index)}…`)
    workerRef.current?.postMessage({ type: 'generate', index: index.toString() })
  }

  const submitIndex = (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseIndex(inputValue)
    if (parsed === null) {
      setInputError(`Enter a whole number from 0 to ${formatIndex(MAX_INDEX)}.`)
      return
    }
    setInputError('')
    requestPuzzle(parsed)
  }

  const handleSlider = (rawValue: string) => {
    setSliderValue(Number(rawValue))
    const index = sliderToIndex(BigInt(rawValue))
    setInputValue(formatIndex(index))
    if (sliderTimer.current) clearTimeout(sliderTimer.current)
    sliderTimer.current = setTimeout(() => requestPuzzle(index), 180)
  }

  const undo = () => {
    const action = undoStack.at(-1)
    if (!action) return
    setUndoStack((history) => history.slice(0, -1))
    setRedoStack((history) => [...history, action])
    setEntries(action.before)
    setHintCell(null)
    setAnnouncement('Last move undone.')
  }

  const redo = () => {
    const action = redoStack.at(-1)
    if (!action) return
    setRedoStack((history) => history.slice(0, -1))
    setUndoStack((history) => [...history, action])
    setEntries(action.after)
    setHintCell(action.hintCell)
    setAnnouncement('Move redone.')
  }

  const giveHint = () => {
    if (!generated || isSolved) return
    const preferred =
      selectedCell !== null &&
      !generated.puzzle[selectedCell] &&
      entries[selectedCell] !== generated.solution[selectedCell]
        ? selectedCell
        : generated.puzzle.findIndex(
            (given, index) => !given && entries[index] !== generated.solution[index],
          )
    if (preferred < 0) return
    const next = [...entries]
    next[preferred] = generated.solution[preferred]
    pushEdit(next, preferred)
    setSelectedCell(preferred)
    cellRefs.current[preferred]?.focus()
    setAnnouncement(`Hint placed in row ${Math.floor(preferred / 9) + 1}, column ${(preferred % 9) + 1}.`)
  }

  const showSolution = () => {
    if (!generated || isSolved || !window.confirm('Show the complete solution? You can undo this action.')) return
    const next = generated.puzzle.map((given, index) => (given ? 0 : generated.solution[index]))
    pushEdit(next)
    setAnnouncement('Solution shown. You can still undo.')
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setAnnouncement('Permanent puzzle link copied.')
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setAnnouncement('Copy failed. Select the address in your browser to share this puzzle.')
    }
  }

  const coverage = formatIndex((TOTAL_PUZZLES * BigInt(Math.round(loadProgress * 10_000))) / 10_000n)

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="./" aria-label="EverySudoku home">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
          <span>EverySudoku</span>
        </a>
        <div className="header-meta">
          <span>17 clues</span><span className="meta-dot" /><span>∞ possibilities</span>
        </div>
      </header>

      <main>
        <section className="hero" aria-labelledby="page-title">
          <div className="eyebrow"><span /> The indexed Sudoku universe</div>
          <h1 id="page-title">One index.<br /><em>One puzzle.</em></h1>
          <p>Explore every concrete form of 49,158 minimal 17-clue Sudoku puzzles. Generated in your browser, ready to solve and share.</p>
          <div className="hero-stats" aria-label="Collection statistics">
            <div><strong>49,158</strong><span>Representatives</span></div>
            <div><strong>{TOTAL_LABEL}</strong><span>Indexed puzzles</span></div>
            <div><strong>0</strong><span>Servers needed</span></div>
          </div>
        </section>

        {loading || loadError ? (
          <section className="loading-card card" aria-live="polite">
            <div className="loader-grid" aria-hidden="true">
              {Array.from({ length: 9 }, (_, index) => <span key={index} style={{ '--delay': `${index * 55}ms` } as React.CSSProperties} />)}
            </div>
            {loadError ? (
              <>
                <p className="eyebrow error-eyebrow">Something went wrong</p>
                <h2>The puzzle library couldn’t be prepared.</h2>
                <p>{loadError}</p>
                <button className="button primary" onClick={() => setRetryKey((value) => value + 1)}>Retry loading</button>
              </>
            ) : (
              <>
                <p className="eyebrow">Preparing the collection</p>
                <h2>Opening up the Sudoku universe…</h2>
                <p>Preparing access to {coverage} of {TOTAL_LABEL} puzzles.</p>
                <div className="progress-track" role="progressbar" aria-label="Loading puzzle data" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(loadProgress * 100)}>
                  <span style={{ width: `${Math.max(4, loadProgress * 100)}%` }} />
                </div>
                <small>{Math.round(loadProgress * 100)}% · representative data stays in your browser</small>
              </>
            )}
          </section>
        ) : (
          <>
            <section className="navigator card" aria-labelledby="navigator-title">
              <div className="section-heading">
                <div>
                  <span className="step-number">01</span>
                  <div><p className="eyebrow">Find your puzzle</p><h2 id="navigator-title">Puzzle navigator</h2></div>
                </div>
                <button className="button ghost compact" type="button" onClick={() => requestPuzzle(randomIndex())}><Icon name="random" /> Surprise me</button>
              </div>

              <div className="index-display">
                <span>Current index</span>
                <strong>{formatIndex(currentIndex)}</strong>
                <small>of {formatIndex(MAX_INDEX)}</small>
              </div>

              <div className="slider-wrap">
                <input
                  aria-label="Approximate puzzle index"
                  type="range"
                  min="0"
                  max={SLIDER_RESOLUTION.toString()}
                  value={sliderValue}
                  onChange={(event) => handleSlider(event.target.value)}
                />
                <div><span>0</span><span>{TOTAL_LABEL}</span></div>
              </div>

              <div className="navigation-row">
                <button className="square-button" aria-label="Previous puzzle" disabled={currentIndex === 0n} onClick={() => requestPuzzle(currentIndex - 1n)}>←</button>
                <form className="index-form" onSubmit={submitIndex}>
                  <label htmlFor="exact-index">Go to exact index</label>
                  <div className={inputError ? 'input-control invalid' : 'input-control'}>
                    <span>#</span>
                    <input id="exact-index" inputMode="numeric" value={inputValue} onChange={(event) => setInputValue(event.target.value)} aria-invalid={Boolean(inputError)} aria-describedby={inputError ? 'index-error' : undefined} />
                    <button type="submit">Go</button>
                  </div>
                  {inputError && <small id="index-error" className="field-error">{inputError}</small>}
                </form>
                <button className="square-button" aria-label="Next puzzle" disabled={currentIndex === MAX_INDEX} onClick={() => requestPuzzle(currentIndex + 1n)}>→</button>
                <button className="button secondary copy-button" type="button" onClick={copyLink}><Icon name="copy" /> {copied ? 'Copied!' : 'Copy link'}</button>
              </div>
            </section>

            <section className="solver-section card" aria-labelledby="solver-title">
              <div className="section-heading">
                <div>
                  <span className="step-number mint">02</span>
                  <div><p className="eyebrow mint-text">Play</p><h2 id="solver-title">Solve the puzzle</h2></div>
                </div>
                <span className="puzzle-tag">Puzzle #{formatIndex(currentIndex)}</span>
              </div>

              <div className="solver-layout">
                <div>
                  <div className={isSolved ? 'sudoku-board solved' : 'sudoku-board'} role="grid" aria-label={`Sudoku puzzle ${formatIndex(currentIndex)}`} onKeyDown={handleKeyDown}>
                    {boardValues.map((value, index) => {
                      const row = Math.floor(index / 9)
                      const column = index % 9
                      const given = Boolean(generated?.puzzle[index])
                      const related =
                        selectedCell !== null &&
                        (Math.floor(selectedCell / 9) === row ||
                          selectedCell % 9 === column ||
                          (Math.floor(Math.floor(selectedCell / 9) / 3) === Math.floor(row / 3) &&
                            Math.floor((selectedCell % 9) / 3) === Math.floor(column / 3)))
                      const classNames = [
                        'sudoku-cell',
                        given ? 'given' : 'editable',
                        selectedCell === index ? 'selected' : '',
                        related && selectedCell !== index ? 'related' : '',
                        conflicts.has(index) ? 'conflict' : '',
                        hintCell === index ? 'hinted' : '',
                      ].filter(Boolean).join(' ')
                      return (
                        <button
                          key={index}
                          ref={(element) => { cellRefs.current[index] = element }}
                          type="button"
                          role="gridcell"
                          aria-label={`Row ${row + 1}, column ${column + 1}${value ? `, ${value}` : ', empty'}${given ? ', given' : ''}`}
                          aria-selected={selectedCell === index}
                          className={classNames}
                          onClick={() => setSelectedCell(index)}
                        >
                          {value || ''}
                        </button>
                      )
                    })}
                  </div>
                  <div className="board-legend" aria-label="Board legend">
                    <span><i className="legend-given" /> Given</span>
                    <span><i className="legend-entry" /> Your entry</span>
                    <span><i className="legend-conflict" /> Conflict</span>
                  </div>
                </div>

                <aside className="solver-controls" aria-label="Puzzle controls">
                  {isSolved && <div className="solved-message"><span>✓</span><div><strong>Puzzle solved!</strong><small>Beautifully done.</small></div></div>}
                  <div className="number-pad" aria-label="Number pad">
                    {Array.from({ length: 9 }, (_, index) => (
                      <button type="button" key={index + 1} onClick={() => enterDigit(index + 1)}>{index + 1}</button>
                    ))}
                    <button type="button" className="erase-key" onClick={() => enterDigit(0)}>Clear</button>
                  </div>
                  <div className="history-controls">
                    <button type="button" disabled={!undoStack.length} onClick={undo}><Icon name="undo" /> Undo</button>
                    <button type="button" disabled={!redoStack.length} onClick={redo}><Icon name="redo" /> Redo</button>
                  </div>
                  <button className="button hint-button" type="button" onClick={giveHint} disabled={isSolved}><Icon name="hint" /> Give me a hint</button>
                  <button className="button solution-button" type="button" onClick={showSolution} disabled={isSolved}><Icon name="eye" /> Show solution</button>
                  <p className="keyboard-tip"><kbd>1–9</kbd> to enter · <kbd>⌫</kbd> to clear<br /><kbd>Arrow keys</kbd> to move</p>
                </aside>
              </div>
            </section>
          </>
        )}

        <section className="about-section card" aria-labelledby="about-title">
          <div className="about-number">49<span>,</span>158</div>
          <div className="about-copy">
            <p className="eyebrow rose-text">The project</p>
            <h2 id="about-title">Every puzzle has<br />a place in the universe.</h2>
            <p>EverySudoku lets you explore the complete indexed universe generated from 49,158 minimal 17-clue Sudoku representatives. Each index deterministically creates one concrete puzzle entirely inside your browser. No giant database of concrete puzzles or server-side generator is required. Choose an index, solve the puzzle, and share its permanent link.</p>
            <div className="project-links">
              <a href={SOCIAL_LINKS.linkedin} target="_blank" rel="noreferrer" aria-label="EverySudoku on LinkedIn (opens in a new tab)">LinkedIn <span>↗</span></a>
              <a href={SOCIAL_LINKS.github} target="_blank" rel="noreferrer" aria-label="EverySudoku project on GitHub (opens in a new tab)">GitHub project <span>↗</span></a>
              <a href="https://github.com/denis-berthier/Sudoku-classif/tree/main/Royle-49158-17c" target="_blank" rel="noreferrer" aria-label="Royle 49158 collection on GitHub (opens in a new tab)">Puzzle source <span>↗</span></a>
            </div>
            <p className="credit">Representative puzzle collection: Gordon Royle’s 49,158 minimal 17-clue puzzles, distributed by Denis Berthier.</p>
          </div>
        </section>
      </main>

      <footer>
        <a className="brand footer-brand" href="./"><span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span><span>EverySudoku</span></a>
        <p>Every index has a puzzle. Every puzzle has a story.</p>
        <span>Enumeration v{ENUMERATION_VERSION}</span>
      </footer>
      <div className="sr-only" aria-live="polite">{announcement}</div>
    </div>
  )
}
