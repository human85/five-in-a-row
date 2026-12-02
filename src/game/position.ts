export const SIZE = 15
export const CENTER = Math.floor(SIZE / 2)
export const COLUMNS = 'ABCDEFGHIJKLMNO'

export type Stone = 'black' | 'white'
export type Cell = { row: number; col: number }
export type Board = (Stone | null)[][]

export const directions = [[0, 1], [1, 0], [1, 1], [1, -1]] as const

export function inBounds(row: number, col: number) {
  return row >= 0 && row < SIZE && col >= 0 && col < SIZE
}

export function coordinate({ row, col }: Cell) {
  return `${COLUMNS[col]}${SIZE - row}`
}

export function turnAt(index: number): Stone {
  return index % 2 === 0 ? 'black' : 'white'
}

export function lineThrough(board: Board, { row, col }: Cell, stone: Stone, dr: number, dc: number) {
  const before: Cell[] = []
  const after: Cell[] = []
  for (let step = 1; board[row - dr * step]?.[col - dc * step] === stone; step++) {
    before.push({ row: row - dr * step, col: col - dc * step })
  }
  for (let step = 1; board[row + dr * step]?.[col + dc * step] === stone; step++) {
    after.push({ row: row + dr * step, col: col + dc * step })
  }
  return [...before.reverse(), { row, col }, ...after]
}

function winningLine(board: Board, cell: Cell, stone: Stone) {
  return directions
    .map(([dr, dc]) => lineThrough(board, cell, stone, dr, dc))
    .find((line) => line.length >= 5) ?? []
}

export function position(moves: readonly Cell[]) {
  const board: Board = Array.from({ length: SIZE }, () => Array<Stone | null>(SIZE).fill(null))
  let line: Cell[] = []
  let winner: Stone | null = null

  for (const [index, cell] of moves.entries()) {
    const stone = turnAt(index)
    if (winner || !inBounds(cell.row, cell.col) || board[cell.row]?.[cell.col] !== null) {
      throw new Error('棋谱包含无效落子')
    }
    board[cell.row][cell.col] = stone
    line = winningLine(board, cell, stone)
    if (line.length) winner = stone
  }

  return { board, line, winner, draw: !winner && moves.length === SIZE * SIZE, turn: turnAt(moves.length) }
}

export function readMoves(value: unknown): Cell[] {
  if (!Array.isArray(value) || value.length > SIZE * SIZE) throw new Error('棋谱格式无效')
  return value.map((cell: unknown) => {
    if (typeof cell !== 'object' || cell === null || !('row' in cell) || !('col' in cell)) {
      throw new Error('坐标格式无效')
    }
    const { row, col } = cell
    if (typeof row !== 'number' || typeof col !== 'number' || !Number.isInteger(row) ||
        !Number.isInteger(col) || !inBounds(row, col)) {
      throw new Error('坐标超出棋盘')
    }
    return { row, col }
  })
}
