import { position } from './position.ts'
import type { Cell, Stone } from './position.ts'

export const roomIdPattern = /^[0-9a-f]{32}$/
export const roomTokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export const roomProtocol = 'luozi-room-v2'
export const roomCapacity = 32
export const roomLifetime = 7 * 24 * 60 * 60 * 1000
export const inviteAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const inviteCodeLength = 8

export function normalizeInviteCode(value: string) {
  return value.toUpperCase().replace(/[\s-]/g, '')
}

export function validInviteCode(code: string) {
  return code.length === inviteCodeLength && [...code].every((character) => inviteAlphabet.includes(character))
}

export function formatInviteCode(code: string) {
  return `${code.slice(0, 4)}-${code.slice(4)}`
}

export const turnLimits = [0, 15, 30, 60, 120] as const
export const undoLimits = [0, 1, 3, 5, -1] as const
export const hintLimits = [0, 2, 3, 5] as const
export type RoomSettings = {
  turnSeconds: typeof turnLimits[number]
  undoLimit: typeof undoLimits[number]
  hostFirst: Stone
  hintLimit: typeof hintLimits[number]
}

export const defaultRoomSettings: RoomSettings = { turnSeconds: 0, undoLimit: 3, hostFirst: 'black', hintLimit: 0 }
export type RoomHint = { cell: Cell; label: string; reason: string }

export type Match = {
  moves: Cell[]
  round: number
  rematch: Stone[]
  revision: number
  deadline: number | null
  timedOut: Stone | null
  undo: { side: Stone; from: number } | null
  undoUsed: Record<Stone, number>
  undoReply: { side: Stone; accepted: boolean } | null
  hintsUsed?: Record<Stone, number>
}

type CommandBase = { round: number; revision?: number; requestId?: number }
type MatchCommand = CommandBase & (
  | { type: 'move'; turn: number; cell: Cell }
  | { type: 'rematch' }
  | { type: 'undo-request' }
  | { type: 'undo-cancel' }
  | { type: 'undo-reply'; accept: boolean }
)
export type LobbyCommand =
  | { type: 'challenge'; target: string }
  | { type: 'challenge-reply'; challengeId: string; accept: boolean }
  | { type: 'challenge-cancel'; challengeId: string }
  | { type: 'leave-table' }
  | { type: 'kick'; target: string; abortRound?: number }
  | { type: 'lock'; locked: boolean }
export type RoomCommand = MatchCommand | (CommandBase & (LobbyCommand | { type: 'hint' } | { type: 'point'; cell: Cell }))

export type RoomMember = { id: string; name: string; avatar: number; online: boolean }
export type Challenge = { id: string; from: string; to: string; expiresAt: number }
export type RoomSnapshot = {
  type: 'state'; memberId: string; ownerId: string; members: RoomMember[]; locked: boolean
  table: Record<Stone, string> | null; side: Stone | null; canChallenge: boolean; aborted: boolean; challenge?: Challenge
  match: Match; settings: RoomSettings; serverTime: number; inviteCode: string; hint?: RoomHint; requestId?: number
}

export type RoomMessage =
  | RoomSnapshot
  | { type: 'closed'; code: 4403 | 4404 | 4405 | 4406; message: string }
  | { type: 'error'; message: string; requestId?: number }
  | { type: 'point'; cell: Cell; round: number }

export const initialMatch: Match = {
  moves: [], round: 1, rematch: [], revision: 0, deadline: null, timedOut: null,
  undo: null, undoUsed: { black: 0, white: 0 }, undoReply: null,
}

export function otherSide(side: Stone): Stone {
  return side === 'black' ? 'white' : 'black'
}

export function turnDeadline(settings: RoomSettings, now: number) {
  return settings.turnSeconds ? now + settings.turnSeconds * 1000 : null
}

export function expireTurn(match: Match, now: number): Match {
  if (match.deadline === null || now < match.deadline) return match
  return {
    ...match,
    revision: match.revision + 1,
    timedOut: position(match.moves).turn,
    deadline: null,
    undo: null,
    undoReply: null,
  }
}

export function undoFrom(match: Match, side: Stone) {
  const last = match.moves.length - 1
  return (last % 2 === 0 ? 'black' : 'white') === side ? last : last - 1
}

export function checkRoomRevision(match: Match, command: CommandBase) {
  if (command.round !== match.round ||
      (command.revision !== undefined && command.revision !== match.revision)) {
    throw new Error('棋局已更新，请重试。')
  }
}

export function consumeHint(match: Match, side: Stone, settings: RoomSettings, now: number): Match {
  const current = position(match.moves)
  if (!settings.hintLimit) throw new Error('本房间未开启电脑提示。')
  if (current.winner || current.draw || match.timedOut || (match.deadline !== null && now >= match.deadline)) {
    throw new Error('本局已结束。')
  }
  if (current.turn !== side) throw new Error('轮到你落子时才能请求提示。')
  const used = match.hintsUsed ?? { black: 0, white: 0 }
  if (used[side] >= settings.hintLimit) throw new Error('本局提示次数已用完。')
  return { ...match, hintsUsed: { ...used, [side]: used[side] + 1 } }
}

export function playOnline(
  match: Match,
  side: Stone,
  command: MatchCommand,
  settings = defaultRoomSettings,
  now = Date.now(),
): Match {
  checkRoomRevision(match, command)
  const current = position(match.moves)
  const over = current.winner || current.draw || match.timedOut
  const revision = match.revision + 1

  if (command.type === 'rematch') {
    if (!over) throw new Error('本局结束后可以再来一局。')
    if (match.undo) throw new Error('请先处理悔棋申请。')
    if (match.rematch.includes(side)) return match
    if (match.rematch.length) {
      return { ...initialMatch, revision, round: match.round + 1, deadline: turnDeadline(settings, now) }
    }
    return { ...match, revision, rematch: [side] }
  }

  if (match.timedOut || (match.deadline !== null && now >= match.deadline)) throw new Error('本局已结束。')

  if (command.type === 'undo-request') {
    if (match.undo) throw new Error('已有悔棋申请等待处理。')
    if (settings.undoLimit >= 0 && match.undoUsed[side] >= settings.undoLimit) {
      throw new Error('本局的悔棋次数已用完。')
    }
    const from = undoFrom(match, side)
    if (from < 0) throw new Error('你还没有可以撤回的落子。')
    return { ...match, revision, undo: { side, from }, undoReply: null, rematch: [] }
  }

  if (command.type === 'undo-cancel') {
    if (match.undo?.side !== side) throw new Error('当前没有可以撤回的申请。')
    return { ...match, revision, undo: null, undoReply: null }
  }

  if (command.type === 'undo-reply') {
    const request = match.undo
    if (!request || request.side === side) throw new Error('当前没有需要你确认的悔棋申请。')
    const undoReply = { side: request.side, accepted: command.accept }
    if (!command.accept) return { ...match, revision, undo: null, undoReply }
    return {
      ...match,
      revision,
      moves: match.moves.slice(0, request.from),
      deadline: turnDeadline(settings, now),
      undo: null,
      undoReply,
      undoUsed: { ...match.undoUsed, [request.side]: match.undoUsed[request.side] + 1 },
    }
  }

  if (over) throw new Error('本局已结束。')
  if (command.revision === undefined && (match.undoUsed.black || match.undoUsed.white)) {
    throw new Error('请刷新页面，再继续这局对弈。')
  }
  if (command.turn !== match.moves.length) throw new Error('棋局已更新，请重试。')
  if (current.turn !== side) throw new Error('还没轮到你落子。')
  const { row, col } = command.cell
  if (current.board[row]?.[col] !== null) throw new Error('这个位置无法落子。')
  const moves = [...match.moves, command.cell]
  const next = position(moves)
  return {
    ...match,
    revision,
    moves,
    deadline: next.winner || next.draw ? null : turnDeadline(settings, now),
    undo: null,
    undoReply: null,
  }
}
