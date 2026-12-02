import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { CENTER, COLUMNS, SIZE, coordinate } from '../game/position'
import type { Board as BoardState, Cell, Stone } from '../game/position'
import { VictoryBurst } from './VictoryBurst'

const axes: Record<string, readonly [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
}
const indices = Array.from({ length: SIZE }, (_, index) => index)
const starAxes = [3, CENTER, SIZE - 4]

type Props = {
  board: BoardState
  lastMove?: Cell
  winningLine: Cell[]
  locked: boolean
  turn: Stone
  theme: string
  optimistic?: Cell | null
  victory: boolean
  hint?: Cell
  localPoint?: Cell
  remotePoint?: Cell
  onPoint?: (cell: Cell) => void
  onCancelPoint?: () => void
  onPlace: (cell: Cell) => void
}

export function Board({
  board, lastMove, winningLine, locked, turn, theme, optimistic, victory, hint, localPoint, remotePoint, onPoint, onCancelPoint, onPlace,
}: Props) {
  const [focus, setFocus] = useState({ row: CENTER, col: CENTER })
  const [marked, setMarked] = useState<{ cell: Cell; board: BoardState } | null>(null)
  const touch = useRef(false)
  const preview = !locked && !onPoint && marked?.board === board ? marked.cell : null
  const nodes = useRef<(HTMLButtonElement | null)[]>([])
  const winners = new Set(winningLine.map(coordinate))

  function navigate(event: KeyboardEvent<HTMLButtonElement>, row: number, col: number) {
    if (event.key === 'Escape') {
      setMarked(null)
      onCancelPoint?.()
    }
    const direction = axes[event.key]
    if (!direction) return
    event.preventDefault()
    const nextRow = Math.min(SIZE - 1, Math.max(0, row + direction[0]))
    const nextCol = Math.min(SIZE - 1, Math.max(0, col + direction[1]))
    nodes.current[nextRow * SIZE + nextCol]?.focus()
  }

  return (
    <div className="board-area">
      <section className="board" data-board={theme} data-pointing={!!onPoint} role="group" aria-label="十五路棋盘，可用方向键移动，回车落子">
        <div className="column-labels" aria-hidden="true">
          {[...COLUMNS].map((letter) => <span key={letter}>{letter}</span>)}
        </div>
        <div className="row-labels" aria-hidden="true">
          {indices.map((row) => <span key={row}>{SIZE - row}</span>)}
        </div>
        <div className="grid-lines" aria-hidden="true" />
        <div className="intersections">
          {board.flatMap((row, rowIndex) => row.map((stone, colIndex) => {
            const cell = { row: rowIndex, col: colIndex }
            const label = coordinate(cell)
            const last = lastMove?.row === rowIndex && lastMove.col === colIndex
            const ghost = preview?.row === rowIndex && preview.col === colIndex
            const syncing = optimistic?.row === rowIndex && optimistic.col === colIndex
            const blocked = !onPoint && (locked || stone !== null)
            const suggested = hint?.row === rowIndex && hint.col === colIndex
            const pointedLocally = localPoint?.row === rowIndex && localPoint.col === colIndex
            const pointedRemotely = remotePoint?.row === rowIndex && remotePoint.col === colIndex
            const star = starAxes.includes(rowIndex) && starAxes.includes(colIndex)
            const title = stone === 'black' ? '黑子' : stone === 'white' ? '白子' : '空位'
            return (
              <button
                type="button"
                className={`intersection${star ? ' star' : ''}`}
                key={label}
                aria-label={`${label} ${ghost ? '再点落子' : title}`}
                aria-disabled={blocked}
                tabIndex={focus.row === rowIndex && focus.col === colIndex ? 0 : -1}
                ref={(node) => { nodes.current[rowIndex * SIZE + colIndex] = node }}
                onFocus={() => setFocus(cell)}
                onKeyDown={(event) => navigate(event, rowIndex, colIndex)}
                onPointerDown={(event) => { touch.current = event.pointerType === 'touch' }}
                onClick={(event) => {
                  const needsConfirmation = event.detail > 0 && touch.current
                  touch.current = false
                  if (onPoint) {
                    setMarked(null)
                    onPoint(cell)
                    return
                  }
                  if (blocked) {
                    setMarked(null)
                    return
                  }
                  if (needsConfirmation && !ghost) {
                    setMarked({ cell, board })
                    return
                  }
                  setMarked(null)
                  onPlace(cell)
                }}
              >
                {stone ? (
                  <span className={`stone ${stone}${winners.has(label) ? ' winning' : ''}${last ? ' last' : ''}${syncing ? ' syncing' : ''}`} />
                ) : ghost ? <span className={`stone ${turn} stone-preview`} aria-hidden="true" /> : null}
                {suggested ? <span className="board-marker hint-marker" aria-hidden="true" /> : null}
                {pointedRemotely ? <span className="board-marker remote-marker" aria-hidden="true" /> : null}
                {pointedLocally ? <span className="board-marker local-marker" aria-hidden="true" /> : null}
              </button>
            )
          }))}
        </div>
        {victory ? <VictoryBurst /> : null}
      </section>
      {preview ? <p className="touch-preview-tip" role="status">{coordinate(preview)} · 再点一次落子</p> : null}
    </div>
  )
}
