import { DurableObject } from 'cloudflare:workers'
import { timingSafeEqual } from 'node:crypto'
import {
  checkRoomRevision, consumeHint, defaultRoomSettings, expireTurn, initialMatch, playOnline, roomLifetime, roomPointCapability, roomProtocol,
  roomTokenPattern, seatSide, turnDeadline,
} from '../src/game/online.ts'
import type { Match, RoomCommand, RoomHint, RoomMessage, RoomSettings } from '../src/game/online.ts'
import { position, readMoves } from '../src/game/position.ts'
import type { Cell, Stone } from '../src/game/position.ts'
import { suggestMove } from '../src/game/strategy.ts'

type Seat = 'host' | 'guest'
type Room = {
  host: string; guest: string | null; match: Match; settings: RoomSettings; expiresAt: number
  pausedRemaining?: number | null
  inviteCode?: string
  hint?: { seat: Seat; suggestion: RoomHint }
}
type Invite = { roomId: string; expiresAt: number }
type LegacyRoom = { black: string; white: string | null; match: Pick<Match, 'moves' | 'round' | 'rematch'> }
const tokenEncoder = new TextEncoder()

function seatFor(room: Room, token: string): Seat | null {
  const matches = (saved: string) =>
    timingSafeEqual(tokenEncoder.encode(saved), tokenEncoder.encode(token))
  if (matches(room.host)) return 'host'
  return room.guest && matches(room.guest) ? 'guest' : null
}

function readCommand(message: string | ArrayBuffer): RoomCommand {
  if (typeof message !== 'string' || message.length > 256) throw new Error('请求格式无效。')
  const data: unknown = JSON.parse(message)
  if (!data || typeof data !== 'object' || !('type' in data) || !('round' in data) ||
      typeof data.round !== 'number' || !Number.isSafeInteger(data.round)) {
    throw new Error('请求格式无效。')
  }
  const revision = 'revision' in data ? data.revision : undefined
  const requestId = 'requestId' in data ? data.requestId : undefined
  if ((revision !== undefined && (typeof revision !== 'number' || !Number.isSafeInteger(revision))) ||
      (requestId !== undefined && (typeof requestId !== 'number' || !Number.isSafeInteger(requestId)))) {
    throw new Error('请求格式无效。')
  }

  const base = { round: data.round, revision, requestId }
  if (typeof data.type === 'string' && data.type.startsWith('undo-') && revision === undefined) {
    throw new Error('棋局已更新，请重试。')
  }
  if (data.type === 'rematch' || data.type === 'undo-request' || data.type === 'undo-cancel' || data.type === 'hint') {
    return { ...base, type: data.type }
  }
  if (data.type === 'undo-reply' && 'accept' in data && typeof data.accept === 'boolean') {
    return { ...base, type: data.type, accept: data.accept }
  }
  if (data.type === 'point' && 'cell' in data) {
    const [cell] = readMoves([data.cell])
    return { ...base, type: 'point', cell }
  }
  if (data.type !== 'move' || !('cell' in data) || !('turn' in data) ||
      typeof data.turn !== 'number' || !Number.isSafeInteger(data.turn)) {
    throw new Error('请求格式无效。')
  }
  const [cell] = readMoves([data.cell])
  return { ...base, type: 'move', turn: data.turn, cell }
}

export class GomokuRoom extends DurableObject<unknown> {
  private lastPoint: Record<Seat, number> = { host: -Infinity, guest: -Infinity }
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env)
    const stored = ctx.storage.kv.get<Room | LegacyRoom>('room')
    if (!stored || 'host' in stored) return

    ctx.blockConcurrencyWhile(async () => {
      const expiresAt = await ctx.storage.getAlarm() ?? Date.now() + roomLifetime
      // Keep both existing seats and the current colors, then alternate from this round.
      const hostFirst: Stone = stored.match.round % 2 === 1 ? 'black' : 'white'
      const room: Room = {
        host: stored.black,
        guest: stored.white,
        expiresAt,
        match: { ...initialMatch, ...stored.match },
        settings: { ...defaultRoomSettings, hostFirst },
      }
      await this.save(room)
    })
  }

  private room() {
    return this.ctx.storage.kv.get<Room>('room')
  }

  private save(room: Room) {
    this.ctx.storage.kv.put('room', room)
    return this.ctx.storage.setAlarm(Math.min(room.expiresAt, room.match.deadline ?? room.expiresAt))
  }

  async reserveInvite(invite: Invite) {
    const now = Date.now()
    if (this.lookupInvite() || invite.expiresAt <= now) return false
    this.ctx.storage.kv.put('invite', invite)
    await this.ctx.storage.setAlarm(invite.expiresAt)
    return true
  }

  lookupInvite() {
    const invite = this.ctx.storage.kv.get<Invite>('invite')
    return invite && Date.now() < invite.expiresAt ? invite.roomId : null
  }

  async releaseInvite(roomId: string) {
    if (this.ctx.storage.kv.get<Invite>('invite')?.roomId === roomId) {
      await this.ctx.storage.deleteAll()
    }
  }

  async create(token: string, settings: RoomSettings, inviteCode: string, expiresAt: number) {
    if (this.room()) return false
    await this.save({ host: token, guest: null, settings, match: initialMatch, inviteCode, expiresAt })
    return true
  }

  async join(token: string) {
    const room = this.room()
    const now = Date.now()
    if (!room || now >= room.expiresAt) return 'missing'
    if (seatFor(room, token)) return 'joined'
    if (room.guest) return 'full'
    const current = position(room.match.moves)
    const over = current.winner || current.draw || room.match.timedOut
    const deadline = over ? null : room.pausedRemaining != null
      ? now + room.pausedRemaining : turnDeadline(room.settings, now)
    const match = { ...room.match, deadline, revision: room.match.revision + 1 }
    const joined = { ...room, guest: token, pausedRemaining: null, match }
    const persisted = this.save(joined)
    this.broadcast(joined)
    await persisted
    return 'joined'
  }

  async leave(token: string) {
    const room = this.room()
    const now = Date.now()
    if (!room || now >= room.expiresAt) return 'missing'
    if (seatFor(room, token) !== 'guest') return 'forbidden'

    const settled = expireTurn(room.match, now)
    const pausedRemaining = settled.deadline === null ? null : settled.deadline - now
    const match = {
      ...settled, revision: settled.revision + 1, deadline: null,
      undo: null, undoReply: null, rematch: [],
    }
    const updated = { ...room, guest: null, match, pausedRemaining, hint: undefined }
    const persisted = this.save(updated)
    for (const socket of this.ctx.getWebSockets()) {
      if (this.socketSeat(socket) !== 'guest') continue
      socket.serializeAttachment(null)
      if (socket.readyState === WebSocket.OPEN) socket.close(4405, '座位已释放，可以使用邀请链接重新加入。')
    }
    this.broadcast(updated)
    await persisted
    return 'left'
  }

  async fetch(request: Request) {
    const [protocol, token, capability] = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map((value) => value.trim()) ?? []
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        protocol !== roomProtocol || !token || !roomTokenPattern.test(token)) {
      return new Response(null, { status: 400 })
    }

    let room = this.room()
    const now = Date.now()
    const validRoom = room && now < room.expiresAt ? room : undefined
    const seat = validRoom ? seatFor(validRoom, token) : null
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server, capability === roomPointCapability ? [roomPointCapability] : [])
    if (room && seat) {
      const settled = expireTurn(room.match, now)
      if (settled !== room.match) {
        room = { ...room, match: settled, hint: undefined }
        const persisted = this.save(room)
        this.broadcast(room)
        server.serializeAttachment(seat)
        this.sendState(server, seat, room)
        await persisted
      } else {
        server.serializeAttachment(seat)
        this.sendState(server, seat, room)
      }
    } else {
      server.close(validRoom ? 4403 : 4404, validRoom ? '座位验证失败。' : '房间不存在或已过期。')
    }

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': roomProtocol },
    })
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const room = this.room()
    const seat = this.socketSeat(socket)
    if (!room || !seat) return
    const now = Date.now()
    if (now >= room.expiresAt) {
      socket.close(4404, '房间已过期。')
      return
    }

    let command: RoomCommand | undefined
    const expired = expireTurn(room.match, now)
    const current = expired === room.match ? room : { ...room, match: expired, hint: undefined }
    let updated = current
    try {
      command = readCommand(message)
      if (command.type === 'point') {
        if (current !== room) {
          const persisted = this.save(current)
          this.broadcast(current)
          await persisted
        }
        if (room.guest && command.round === current.match.round) {
          this.point(seat, command.cell, command.round, now)
        }
        return
      }
      if (!room.guest) throw new Error('等好友加入后就能落子。')
      const side = seatSide(room.settings, current.match.round, seat)
      if (command.type === 'hint') {
        checkRoomRevision(current.match, command)
        if (current.hint?.seat === seat) {
          this.sendState(socket, seat, current, command.requestId)
          return
        }
        const match = consumeHint(current.match, side, room.settings, now)
        const suggestion = suggestMove(match.moves)
        if (!suggestion) throw new Error('当前没有可以提示的落点。')
        updated = { ...current, match, hint: { seat, suggestion } }
      } else {
        const match = playOnline(current.match, side, command, room.settings, now)
        const hint = match.moves === current.match.moves && match.round === current.match.round ? current.hint : undefined
        updated = { ...current, match, hint }
      }
    } catch (error) {
      if (current !== room) {
        const persisted = this.save(current)
        this.broadcast(current)
        await persisted
      }
      const detail = error instanceof SyntaxError || !(error instanceof Error) ? '请求格式无效。' : error.message
      this.send(socket, { type: 'error', requestId: command?.requestId, message: detail })
      return
    }
    const persisted = this.save(updated)
    this.broadcast(updated, socket)
    this.sendState(socket, seat, updated, command.requestId)
    await persisted
  }

  async alarm() {
    const room = this.room()
    if (!room) {
      if (!this.lookupInvite()) await this.ctx.storage.deleteAll()
      return
    }
    const now = Date.now()
    if (now >= room.expiresAt) {
      for (const socket of this.ctx.getWebSockets()) socket.close(4404, '房间已过期。')
      await this.ctx.storage.deleteAll()
      return
    }

    const match = expireTurn(room.match, now)
    const updated = { ...room, match, hint: match === room.match ? room.hint : undefined }
    const persisted = this.save(updated)
    if (match !== room.match) this.broadcast(updated)
    await persisted
  }

  private socketSeat(socket: WebSocket): Seat | null {
    const seat = socket.deserializeAttachment()
    if (seat === 'host' || seat === 'black') return 'host'
    if (seat === 'guest' || seat === 'white') return 'guest'
    return null
  }

  private broadcast(room: Room, sender?: WebSocket) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === sender) continue
      const seat = this.socketSeat(socket)
      if (seat) this.sendState(socket, seat, room)
    }
  }

  private point(sender: Seat, cell: Cell, round: number, now: number) {
    if (now - this.lastPoint[sender] < 450) return
    this.lastPoint[sender] = now
    for (const socket of this.ctx.getWebSockets(roomPointCapability)) {
      const seat = this.socketSeat(socket)
      if (seat && seat !== sender) this.send(socket, { type: 'point', cell, round })
    }
  }

  private sendState(socket: WebSocket, seat: Seat, room: Room, requestId?: number) {
    this.send(socket, {
      type: 'state', side: seatSide(room.settings, room.match.round, seat), seat, ready: room.guest !== null,
      match: room.match, settings: room.settings, serverTime: Date.now(), inviteCode: room.inviteCode, requestId,
      hint: room.hint?.seat === seat && !room.match.timedOut ? room.hint.suggestion : undefined,
    })
  }

  private send(socket: WebSocket, message: RoomMessage) {
    try {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    } catch {
      // Disconnected players receive the persisted state when they reconnect.
    }
  }
}
