import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  consumeHint, defaultRoomSettings, expireTurn, formatInviteCode, initialMatch,
  normalizeInviteCode, playOnline, seatSide, validInviteCode,
} from './online.ts'
import type { Match, RoomSettings } from './online.ts'

test('invite codes accept the displayed format and reject ambiguous characters', () => {
  const input = normalizeInviteCode('  abcd- 2345 ')
  assert.equal(input, 'ABCD2345')
  assert.equal(formatInviteCode(input), 'ABCD-2345')
  assert.equal(validInviteCode(input), true)
  assert.equal(validInviteCode('ABCD0123'), false)
  assert.equal(validInviteCode('ABC2345'), false)
})

test('online moves require the correct seat, current round and turn, and a free point', () => {
  const first = { type: 'move', cell: { row: 7, col: 7 }, round: 1, turn: 0 } as const
  assert.throws(() => playOnline(initialMatch, 'white', first), /还没轮到/)
  const next = playOnline(initialMatch, 'black', first)
  assert.deepEqual(next.moves, [first.cell])
  assert.throws(() => playOnline(next, 'black', first), /棋局已更新/)
  assert.throws(() => playOnline(next, 'white', { ...first, turn: 1 }), /无法落子/)
  assert.throws(() => playOnline(next, 'white', { ...first, round: 2, turn: 1 }), /棋局已更新/)
  assert.deepEqual(initialMatch.moves, [])
})

test('both seats must approve a rematch, then they switch colors and reset the round', () => {
  const rematch = { type: 'rematch', round: 1 } as const
  const match: Match = {
    ...initialMatch,
    moves: Array.from({ length: 9 }, (_, index) => ({ row: index % 2, col: Math.floor(index / 2) })),
  }
  const settings: RoomSettings = { ...defaultRoomSettings, turnSeconds: 30, hostFirst: 'white' }
  assert.throws(() => playOnline(initialMatch, 'black', rematch), /本局结束后/)
  const offered = playOnline(match, 'black', rematch)
  assert.deepEqual(offered.rematch, ['black'])
  assert.deepEqual(offered.moves, match.moves)
  assert.equal(playOnline(offered, 'black', rematch), offered)
  const restarted = playOnline(offered, 'white', rematch, settings, 1000)
  assert.deepEqual(restarted, { ...initialMatch, round: 2, revision: 2, deadline: 31_000 })
  assert.equal(seatSide(settings, match.round, 'host'), 'white')
  assert.equal(seatSide(settings, restarted.round, 'host'), 'black')
  assert.equal(seatSide(settings, restarted.round, 'guest'), 'white')
  assert.throws(() => playOnline(restarted, 'black', rematch), /棋局已更新/)
})

test('undo requires the other seat and charges only approved requests', () => {
  const moves = [{ row: 3, col: 3 }, { row: 3, col: 4 }, { row: 4, col: 4 }, { row: 5, col: 5 }]
  const match: Match = { ...initialMatch, moves }
  const settings: RoomSettings = { ...defaultRoomSettings, undoLimit: 1 }
  const request = { type: 'undo-request', round: 1, revision: 0 } as const
  const offered = playOnline(match, 'black', request, settings)
  assert.deepEqual(offered.undo, { side: 'black', from: 2 })
  const reply = { type: 'undo-reply', round: 1, revision: 1, accept: true } as const
  assert.throws(() => playOnline(offered, 'black', reply, settings), /没有需要你确认/)
  const denied = playOnline(offered, 'white', { ...reply, accept: false }, settings)
  assert.equal(denied.moves, moves)
  assert.equal(denied.undoUsed.black, 0)
  assert.throws(() => playOnline(denied, 'white', reply, settings), /棋局已更新/)
  const offeredAgain = playOnline(denied, 'black', { ...request, revision: 2 }, settings)
  const undone = playOnline(offeredAgain, 'white', { ...reply, revision: 3 }, settings)
  assert.deepEqual(undone.moves, moves.slice(0, 2))
  assert.equal(undone.undoUsed.black, 1)
  assert.throws(() => playOnline(undone, 'black', { ...request, revision: 4 }, settings), /次数已用完/)
})

test('a timed turn expires at its deadline and cannot be reset by an undo request', () => {
  const match: Match = { ...initialMatch, deadline: 16_000, moves: [{ row: 1, col: 1 }] }
  const request = { type: 'undo-request', round: 1, revision: 0 } as const
  const offered = playOnline(match, 'black', request, defaultRoomSettings, 15_999)
  assert.equal(offered.deadline, match.deadline)
  assert.equal(expireTurn(offered, 15_999), offered)
  const finished = expireTurn(offered, 16_000)
  assert.equal(finished.timedOut, 'white')
  assert.equal(finished.deadline, null)
  assert.equal(finished.undo, null)
  assert.throws(() => playOnline(finished, 'black', { ...request, revision: finished.revision }), /本局已结束/)
})

test('the losing side can request undo after five in a row and continue after approval', () => {
  const moves = Array.from({ length: 9 }, (_, index) => ({ row: index % 2, col: Math.floor(index / 2) }))
  const match: Match = { ...initialMatch, moves, rematch: ['black'] }
  const settings: RoomSettings = { ...defaultRoomSettings, turnSeconds: 30 }
  const offer = playOnline(match, 'white', { type: 'undo-request', round: 1 }, settings, 2_000)
  assert.deepEqual(offer.undo, { side: 'white', from: 7 })
  assert.deepEqual(offer.rematch, [])
  assert.throws(() => playOnline(offer, 'black', { type: 'rematch', round: 1 }), /请先处理/)
  assert.throws(() => playOnline(offer, 'white', { type: 'undo-reply', round: 1, accept: true }), /没有需要你确认/)
  const resumed = playOnline(offer, 'black', { type: 'undo-reply', round: 1, accept: true }, settings, 3_000)
  assert.deepEqual(resumed.moves, moves.slice(0, 7))
  assert.equal(resumed.undoUsed.white, 1)
  assert.equal(resumed.deadline, 33_000)
  const continued = playOnline(resumed, 'white', { type: 'move', round: 1, revision: 2, turn: 7, cell: { row: 0, col: 4 } }, settings, 4_000)
  assert.equal(continued.moves.length, 8)
})

test('hints are limited per side and usable only on a live own turn', () => {
  const settings: RoomSettings = { ...defaultRoomSettings, hintLimit: 2 }
  assert.throws(() => consumeHint(initialMatch, 'black', defaultRoomSettings, 0), /未开启/)
  assert.throws(() => consumeHint(initialMatch, 'white', settings, 0), /轮到你/)
  assert.throws(() => consumeHint({ ...initialMatch, deadline: 5 }, 'black', settings, 5), /已结束/)
  const used = consumeHint(consumeHint(initialMatch, 'black', settings, 0), 'black', settings, 0)
  assert.deepEqual(used.hintsUsed, { black: 2, white: 0 })
  assert.throws(() => consumeHint(used, 'black', settings, 0), /次数已用完/)
  assert.deepEqual(consumeHint({ ...used, moves: [{ row: 7, col: 7 }] }, 'white', settings, 0).hintsUsed, { black: 2, white: 1 })
})
