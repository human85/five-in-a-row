import { CENTER, SIZE, coordinate, directions, lineThrough, position } from './position.ts'
import type { Board, Cell, Stone } from './position.ts'

const patternScores = [
  [0, 0, 0],
  [0, 2, 5],
  [0, 14, 48],
  [0, 150, 700],
  [0, 2400, 9000],
]

function threat(board: Board, cell: Cell, stone: Stone) {
  let score = 0
  for (const [dr, dc] of directions) {
    const line = lineThrough(board, cell, stone, dr, dc)
    if (line.length >= 5) return { win: true, score }
    const first = line[0]
    const last = line[line.length - 1]
    const open = Number(board[first.row - dr]?.[first.col - dc] === null) +
      Number(board[last.row + dr]?.[last.col + dc] === null)
    score += patternScores[line.length][open]
  }
  return { win: false, score }
}

export function suggestMove(moves: readonly Cell[]) {
  const { board, turn, draw, winner } = position(moves)
  if (draw || winner) return null

  const opponent = turn === 'black' ? 'white' : 'black'
  let best: { cell: Cell; score: number; reason: string } | undefined

  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (board[row][col] !== null) continue
      const cell = { row, col }
      const attack = threat(board, cell, turn)
      const defense = threat(board, cell, opponent)
      const center = (SIZE - Math.abs(row - CENTER) - Math.abs(col - CENTER)) / SIZE
      const score = (attack.win ? 2_000_000 : 0) + (defense.win ? 1_000_000 : 0) +
        attack.score + defense.score * 0.95 + center
      const reason = attack.win ? '这一手可以连成五子，直接获胜。'
        : defense.win ? '先封住对手下一手即可连成五子的落点。'
        : attack.score >= defense.score && attack.score >= 48 ? '这一手能延伸己方连线，保留更多进攻方向。'
        : defense.score >= 48 ? '这一手能卡住对手的延伸方向。'
        : '这个落点靠近棋盘中心，便于向多个方向展开。'
      if (!best || score > best.score) best = { cell, score, reason }
    }
  }

  if (!best) return null
  return { cell: best.cell, label: coordinate(best.cell), reason: best.reason }
}
