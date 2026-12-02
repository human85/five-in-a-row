import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { CENTER, COLUMNS, SIZE, coordinate } from '../game/position'
import type { Board as BoardState, Cell } from '../game/position'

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
  onPlace: (cell: Cell) => void
}

export function Board({ board, lastMove, winningLine, locked, onPlace }: Props) {
  const [focus, setFocus] = useState({ row: CENTER, col: CENTER })
  const nodes = useRef<(HTMLButtonElement | null)[]>([])
  const winners = new Set(winningLine.map(coordinate))

  function navigate(event: KeyboardEvent<HTMLButtonElement>, row: number, col: number) {
    const direction = axes[event.key]
    if (!direction) return
    event.preventDefault()
    const nextRow = Math.min(SIZE - 1, Math.max(0, row + direction[0]))
    const nextCol = Math.min(SIZE - 1, Math.max(0, col + direction[1]))
    nodes.current[nextRow * SIZE + nextCol]?.focus()
  }

  return (
    <section className="board" role="group" aria-label="十五路棋盘，可用方向键移动，回车落子">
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
          const blocked = locked || stone !== null
          const star = starAxes.includes(rowIndex) && starAxes.includes(colIndex)
          const title = stone === 'black' ? '黑子' : stone === 'white' ? '白子' : '空位'
          return (
            <button
              type="button"
              className={`intersection${star ? ' star' : ''}`}
              key={label}
              aria-label={`${label} ${title}`}
              aria-disabled={blocked}
              tabIndex={focus.row === rowIndex && focus.col === colIndex ? 0 : -1}
              ref={(node) => { nodes.current[rowIndex * SIZE + colIndex] = node }}
              onFocus={() => setFocus(cell)}
              onKeyDown={(event) => navigate(event, rowIndex, colIndex)}
              onClick={() => { if (!blocked) onPlace(cell) }}
            >
              {stone ? (
                <span className={`stone ${stone}${winners.has(label) ? ' winning' : ''}${last ? ' last' : ''}`} />
              ) : null}
            </button>
          )
        }))}
      </div>
    </section>
  )
}
