import assert from 'node:assert/strict'
import test from 'node:test'
import { SIZE, coordinate, position, readMoves } from './position.ts'
import type { Cell } from './position.ts'
import { suggestMove } from './strategy.ts'

test('recognizes wins on all four axes and rejects moves after a win', () => {
  for (const [dr, dc] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const moves = Array.from({ length: 9 }, (_, index) => index % 2 === 0
      ? { row: 5 + dr * index / 2, col: 5 + dc * index / 2 }
      : { row: 0, col: index })
    const result = position(moves)
    assert.equal(result.winner, 'black')
    assert.equal(result.line.length, 5)
    assert.throws(() => position([...moves, { row: 14, col: 14 }]))
    assert.equal(suggestMove(moves), null)
  }
})

test('continues a legal overline and handles board coordinates', () => {
  const moves = [0, 1, 2, 4, 5].flatMap((col) => [{ row: 14, col }, { row: 0, col: col * 2 }])
  const result = position([...moves, { row: 14, col: 3 }])
  assert.equal(result.line.length, 6)
  assert.equal(coordinate(result.line[0]), 'A1')
  assert.throws(() => position([moves[0], moves[0]]))
  assert.throws(() => readMoves([{ row: 1.5, col: 2 }]))
  assert.throws(() => readMoves([{ row: 15, col: 2 }]))
})

test('the strategy opens centrally, blocks a loss and takes a win first', () => {
  assert.equal(suggestMove([])?.label, 'H8')
  const threat = Array.from({ length: 7 }, (_, index) => ({
    row: index % 2 === 0 ? 14 : 0,
    col: Math.floor(index / 2),
  }))
  assert.equal(suggestMove(threat)?.label, 'E1')
  const activeWin = threat.map((cell, index) => index === 6 ? { row: 0, col: 5 } : cell)
  activeWin[0] = { row: 14, col: 0 }
  activeWin[1] = { row: 0, col: 2 }
  activeWin[3] = { row: 0, col: 3 }
  activeWin[5] = { row: 0, col: 4 }
  assert.equal(suggestMove(activeWin)?.label, 'B15')
})

test('reports a draw when a full board has no five in a row', () => {
  const alternating: [Cell[], Cell[]] = [[], []]
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      alternating[(row + Math.floor(col / 2)) % 2].push({ row, col })
    }
  }
  const [black, white] = alternating
  const moves = white.flatMap((cell, index) => [black[index], cell]).concat(black.slice(white.length))
  assert.equal(position(moves.slice(0, -1)).draw, false)
  assert.equal(position(moves).draw, true)
  assert.equal(suggestMove(moves), null)
})
