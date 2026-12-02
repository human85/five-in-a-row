import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canChallenge, clearTable, createChallenge, makeSpace, newMember, nextRoomAlarm, removeMember, resolveChallenge, settleRoom, tableSides } from '../../worker/groupRoom.ts'
import type { Room } from '../../worker/groupRoom.ts'
import { defaultRoomSettings, initialMatch, playOnline, roomCapacity } from './online.ts'

function fixture(): Room {
  return {
    version: 2, ownerId: 'owner', locked: false, challenges: [], table: null, aborted: false, match: initialMatch,
    expiresAt: 1_000_000, inviteCode: 'ABCDEFGH', settings: { ...defaultRoomSettings, hostFirst: 'white' },
    members: ['owner', 'one', 'two', 'three', 'four'].map((id, avatar) => ({ id, avatar, name: id, token: id, offlineSince: null })),
  }
}

test('joining leaves the board free and any two members can accept a challenge in a single seat race', () => {
  const room = fixture()
  assert.deepEqual(tableSides(room), null)
  const first = createChallenge(room, 'one', 'two', 100)
  const both = createChallenge(first, 'three', 'four', 100)
  assert.throws(() => resolveChallenge(both, 'owner', both.challenges[0].id, 'accept', 101), /失效/)
  assert.throws(() => resolveChallenge(both, 'two', both.challenges[0].id, 'accept', 60_100), /失效/)
  assert.equal(tableSides(both), null)
  const started = resolveChallenge(both, 'two', both.challenges[0].id, 'accept', 101)
  assert.deepEqual(tableSides(started), { black: 'one', white: 'two' })
  assert.equal(canChallenge(started), false)
  assert.throws(() => resolveChallenge(started, 'four', both.challenges[1].id, 'accept', 101), /失效/)
})

test('the host color is honored even when challenged, and a rematch swaps colors', () => {
  const offered = createChallenge(fixture(), 'one', 'owner', 100)
  const started = resolveChallenge(offered, 'owner', offered.challenges[0].id, 'accept', 101)
  assert.deepEqual(tableSides(started), { black: 'one', white: 'owner' })
  const over = { ...started.match, timedOut: 'black' } as const
  const rematch = { type: 'rematch', round: 1 } as const
  const next = playOnline(playOnline(over, 'black', rematch), 'white', rematch)
  assert.deepEqual(tableSides({ ...started, match: next }), { black: 'owner', white: 'one' })
})

test('removing an active player retains the board and releases both seats', () => {
  const offered = createChallenge(fixture(), 'one', 'two', 100)
  const started = resolveChallenge(offered, 'two', offered.challenges[0].id, 'accept', 101)
  const match = playOnline(started.match, 'black', { type: 'move', round: 1, turn: 0, cell: { row: 7, col: 7 } })
  const removed = removeMember({ ...started, match }, 'one')
  assert.equal(removed.aborted, true)
  assert.deepEqual(removed.match.moves, match.moves)
  assert.equal(removed.match.deadline, null)
  assert.equal(removed.table, null)
  assert.equal(canChallenge(removed), true)
  assert.equal(removed.members.some(({ id }) => id === 'one'), false)
})

test('spectators can reserve the next game after a finish, including while the former players leave the table', () => {
  const offered = createChallenge(fixture(), 'one', 'two', 100)
  const started = resolveChallenge(offered, 'two', offered.challenges[0].id, 'accept', 101)
  const finished = { ...started, match: { ...started.match, timedOut: 'black' as const } }
  const upcoming = createChallenge(finished, 'three', 'four', 102)
  const available = clearTable(upcoming)
  assert.equal(available.aborted, false)
  const next = resolveChallenge(available, 'four', upcoming.challenges[0].id, 'accept', 103)
  assert.deepEqual(tableSides(next), { black: 'three', white: 'four' })
  assert.equal(next.match.round, started.match.round + 1)
  assert.equal(next.match.timedOut, null)
})

test('an abandoned game frees both seats after the reconnect window', () => {
  const offered = createChallenge(fixture(), 'one', 'two', 100)
  assert.equal(nextRoomAlarm(offered), 60_100)
  assert.equal(settleRoom(offered, 60_100).challenges.length, 0)
  const started = resolveChallenge(offered, 'two', offered.challenges[0].id, 'accept', 101)
  const offline = { ...started, members: started.members.map((member) =>
    member.id === 'one' ? { ...member, offlineSince: 200 } : member) }
  assert.equal(nextRoomAlarm(offline), 60_200)
  assert.equal(settleRoom(offline, 60_199), offline)
  assert.deepEqual(settleRoom(offline, 60_200).table, null)
})

test('profiles have unique names at capacity and a stale spectator can make room', () => {
  const room = fixture()
  const members: Room['members'] = []
  for (let index = 0; index < roomCapacity; index++) members.push(newMember(members, String(index), 100))
  assert.equal(new Set(members.map(({ name }) => name)).size, roomCapacity)
  const atCapacity = { ...room, members, ownerId: members[0].id }
  assert.equal(makeSpace(atCapacity, 101), atCapacity)
  const next = makeSpace(atCapacity, 1_000_000)
  assert.equal(next.members.length, roomCapacity - 1)
  assert.equal(next.members[0].id, atCapacity.ownerId)
})
