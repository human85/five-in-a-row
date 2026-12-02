import { DurableObject } from 'cloudflare:workers'
import { timingSafeEqual } from 'node:crypto'
import { checkRoomRevision, consumeHint, initialMatch, playOnline, roomCapacity, roomProtocol, roomTokenPattern } from '../src/game/online.ts'
import type { LobbyCommand, RoomCommand, RoomMessage, RoomSettings, RoomSnapshot } from '../src/game/online.ts'
import { readMoves } from '../src/game/position.ts'
import type { Cell, Stone } from '../src/game/position.ts'
import { suggestMove } from '../src/game/strategy.ts'
import { canChallenge, clearTable, createChallenge, isPlaying, makeSpace, newMember, nextRoomAlarm, removeMember, resolveChallenge, settleRoom, tableSides } from './groupRoom.ts'
import type { Room } from './groupRoom.ts'

type Invite = { roomId: string; expiresAt: number }
type RoomCloseCode = Extract<RoomMessage, { type: 'closed' }>['code']
const tokenEncoder = new TextEncoder()

function memberFor(room: Room, token: string) {
  const encoded = tokenEncoder.encode(token)
  return room.members.find((member) => timingSafeEqual(tokenEncoder.encode(member.token), encoded))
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
  if (data.type === 'rematch' || data.type === 'undo-request' || data.type === 'undo-cancel' ||
      data.type === 'hint' || data.type === 'leave-table') return { ...base, type: data.type }
  if ((data.type === 'undo-reply' || data.type === 'challenge-reply') && 'accept' in data && typeof data.accept === 'boolean') {
    if (data.type === 'undo-reply') return { ...base, type: data.type, accept: data.accept }
    if ('challengeId' in data && typeof data.challengeId === 'string' && roomTokenPattern.test(data.challengeId)) {
      return { ...base, type: data.type, challengeId: data.challengeId, accept: data.accept }
    }
  }
  if (data.type === 'challenge-cancel' && 'challengeId' in data && typeof data.challengeId === 'string' &&
      roomTokenPattern.test(data.challengeId)) return { ...base, type: data.type, challengeId: data.challengeId }
  if ((data.type === 'challenge' || data.type === 'kick') && 'target' in data && typeof data.target === 'string' &&
      roomTokenPattern.test(data.target)) {
    if (data.type === 'challenge') return { ...base, type: data.type, target: data.target }
    const abortRound = 'abortRound' in data ? data.abortRound : undefined
    if (abortRound === undefined || (typeof abortRound === 'number' && Number.isSafeInteger(abortRound))) {
      return { ...base, type: data.type, target: data.target, abortRound }
    }
  }
  if (data.type === 'lock' && 'locked' in data && typeof data.locked === 'boolean') {
    return { ...base, type: data.type, locked: data.locked }
  }
  if ((data.type === 'point' || data.type === 'move') && 'cell' in data) {
    const [cell] = readMoves([data.cell])
    if (data.type === 'point') return { ...base, type: data.type, cell }
    if ('turn' in data && typeof data.turn === 'number' && Number.isSafeInteger(data.turn)) {
      return { ...base, type: data.type, turn: data.turn, cell }
    }
  }
  throw new Error('请求格式无效。')
}

function isLobbyCommand(command: RoomCommand): command is RoomCommand & LobbyCommand {
  return command.type === 'challenge' || command.type === 'challenge-reply' || command.type === 'challenge-cancel' ||
    command.type === 'leave-table' || command.type === 'kick' || command.type === 'lock'
}

export class GomokuRoom extends DurableObject<unknown> {
  private lastPoint = new Map<string, number>()

  private room() {
    const room = this.ctx.storage.kv.get<Room>('room')
    return room?.version === 2 ? room : undefined
  }

  private save(room: Room) {
    this.ctx.storage.kv.put('room', room)
    return this.ctx.storage.setAlarm(nextRoomAlarm(room))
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
    if (this.ctx.storage.kv.get<Invite>('invite')?.roomId === roomId) await this.ctx.storage.deleteAll()
  }

  async create(token: string, settings: RoomSettings, inviteCode: string, expiresAt: number) {
    if (this.ctx.storage.kv.get('room')) return false
    const owner = newMember([], token, Date.now())
    await this.save({
      version: 2, ownerId: owner.id, members: [owner], locked: false, challenges: [], table: null,
      aborted: false, match: initialMatch, settings, inviteCode, expiresAt,
    })
    return true
  }

  async join(token: string) {
    const room = this.room()
    const now = Date.now()
    if (!room || now >= room.expiresAt) return 'missing'
    if (memberFor(room, token)) return 'joined'
    if (this.ctx.storage.kv.get(`ban:${token}`)) return 'kicked'
    if (room.locked) return 'locked'

    const available = makeSpace(settleRoom(room, now), now)
    if (available.members.length >= roomCapacity) return 'full'
    const joined = { ...available, members: [...available.members, newMember(available.members, token, now)] }
    await this.publish(joined)
    return 'joined'
  }

  async leave(token: string) {
    const room = this.room()
    const now = Date.now()
    if (!room || now >= room.expiresAt) return 'missing'
    const member = memberFor(room, token)
    if (!member) return 'forbidden'
    const updated = removeMember(settleRoom(room, now), member.id)
    this.disconnectMember(member.id, 4405, '你已退出房间。')
    if (updated.members.length) await this.publish(updated)
    else {
      await this.ctx.storage.deleteAll()
      await this.ctx.storage.deleteAlarm()
    }
    return 'left'
  }

  async fetch(request: Request) {
    const [protocol, token] = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map((value) => value.trim()) ?? []
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        protocol !== roomProtocol || !token || !roomTokenPattern.test(token)) {
      return new Response(null, { status: 400 })
    }

    const room = this.room()
    const now = Date.now()
    const validRoom = room && now < room.expiresAt ? room : undefined
    const member = validRoom && memberFor(validRoom, token)
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server, member ? [member.id] : [])
    if (validRoom && member) {
      server.serializeAttachment(member.id)
      const current = settleRoom(validRoom, now)
      if (member.offlineSince !== null) {
        await this.publish({
          ...current, members: current.members.map((entry) => entry.id === member.id ? { ...entry, offlineSince: null } : entry),
        })
      } else if (current !== validRoom) await this.publish(current)
      else this.sendState(server, member.id, current, this.publicState(current))
    } else if (validRoom && this.ctx.storage.kv.get(`ban:${token}`)) {
      this.endSocket(server, 4406, '你已被房主移出房间。')
    } else {
      this.endSocket(server, validRoom ? 4403 : 4404, validRoom ? '成员凭证已失效，请重新加入。' : '房间不存在或已过期。')
    }

    return new Response(null, {
      status: 101, webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': roomProtocol },
    })
  }

  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer) {
    const room = this.room()
    const memberId = this.socketMember(socket)
    if (!room) {
      this.endSocket(socket, 4404, '房间不存在或已过期。')
      return
    }
    if (!memberId || !room.members.some((member) => member.id === memberId)) return
    const now = Date.now()
    if (now >= room.expiresAt) {
      this.endSocket(socket, 4404, '房间已过期。')
      return
    }

    const current = settleRoom(room, now)
    let command: RoomCommand | undefined
    let updated: Room
    try {
      command = readCommand(raw)
      if (isLobbyCommand(command)) updated = this.applyLobby(current, memberId, command, now)
      else {
        const table = tableSides(current)
        const side = table?.black === memberId ? 'black' : table?.white === memberId ? 'white' : null
        if (command.type === 'point') {
          const persisted = current !== room ? this.publish(current) : undefined
          const opponent = side && table ? table[side === 'black' ? 'white' : 'black'] : null
          if (opponent && command.round === current.match.round) this.point(memberId, opponent, command.cell, command.round, now)
          await persisted
          return
        }
        if (!side) throw new Error('只有本局的两位玩家可以操作棋局。')
        updated = this.applyMatch(current, memberId, side, command, now)
      }
    } catch (error) {
      if (current !== room) await this.publish(current)
      const detail = error instanceof SyntaxError || !(error instanceof Error) ? '请求格式无效。' : error.message
      this.send(socket, { type: 'error', requestId: command?.requestId, message: detail })
      return
    }

    if (updated !== room) await this.publish(updated, socket, command.requestId)
    else this.sendState(socket, memberId, updated, this.publicState(updated), command.requestId)
  }

  private applyLobby(room: Room, memberId: string, command: RoomCommand & LobbyCommand, now: number): Room {
    switch (command.type) {
      case 'challenge': return createChallenge(room, memberId, command.target, now)
      case 'challenge-reply': return resolveChallenge(room, memberId, command.challengeId, command.accept ? 'accept' : 'decline', now)
      case 'challenge-cancel': return resolveChallenge(room, memberId, command.challengeId, 'cancel', now)
      case 'leave-table':
        if (!isPlaying(room, memberId) || command.round !== room.match.round) throw new Error('棋桌已更新。')
        return clearTable(room)
      case 'lock':
      case 'kick':
        if (memberId !== room.ownerId) throw new Error('只有房主可以管理房间。')
        if (command.type === 'lock') return { ...room, locked: command.locked }
        if (command.target === memberId) throw new Error('房主可以通过退出房间离开。')
        const target = room.members.find((member) => member.id === command.target)
        if (!target) throw new Error('这位成员已经离开。')
        if (isPlaying(room, target.id) && command.abortRound !== room.match.round) {
          throw new Error('这位成员在棋桌上，请确认后移出。')
        }
        this.ctx.storage.kv.put(`ban:${target.token}`, true)
        this.disconnectMember(target.id, 4406, '你已被房主移出房间。')
        return removeMember(room, target.id)
    }
  }

  private applyMatch(
    room: Room, memberId: string, side: Stone,
    command: Exclude<RoomCommand, LobbyCommand | { type: 'point' }>, now: number,
  ): Room {
    if (command.type === 'hint') {
      checkRoomRevision(room.match, command)
      if (room.hint?.memberId === memberId) return room
      const match = consumeHint(room.match, side, room.settings, now)
      const suggestion = suggestMove(match.moves)
      if (!suggestion) throw new Error('当前没有可以提示的落点。')
      return { ...room, match, hint: { memberId, suggestion } }
    }

    const match = playOnline(room.match, side, command, room.settings, now)
    if (match === room.match) return room
    const changedBoard = match.moves !== room.match.moves || match.round !== room.match.round
    const updated = { ...room, match, hint: changedBoard ? undefined : room.hint }
    return canChallenge(updated) ? updated : { ...updated, challenges: [] }
  }

  async webSocketClose(socket: WebSocket) {
    const room = this.room()
    const memberId = this.socketMember(socket)
    if (!room || !memberId || this.ctx.getWebSockets(memberId).some((other) =>
      other !== socket && other.readyState === WebSocket.OPEN)) return
    const now = Date.now()
    if (now >= room.expiresAt || !room.members.some((member) => member.id === memberId && member.offlineSince === null)) return
    const current = settleRoom(room, now)
    await this.publish({
      ...current, members: current.members.map((member) => member.id === memberId ? { ...member, offlineSince: now } : member),
    }, undefined, undefined, socket)
  }

  async webSocketError(socket: WebSocket) {
    await this.webSocketClose(socket)
  }

  async alarm() {
    const room = this.room()
    const now = Date.now()
    if (!room || now >= room.expiresAt) {
      if (!this.lookupInvite()) {
        for (const socket of this.ctx.getWebSockets()) this.endSocket(socket, 4404, '房间已过期。')
        await this.ctx.storage.deleteAll()
      }
      return
    }
    const settled = settleRoom(room, now)
    if (settled === room) await this.save(room)
    else await this.publish(settled)
  }

  private socketMember(socket: WebSocket) {
    const id: unknown = socket.deserializeAttachment()
    return typeof id === 'string' && roomTokenPattern.test(id) ? id : null
  }

  private disconnectMember(id: string, code: RoomCloseCode, reason: string) {
    this.lastPoint.delete(id)
    for (const socket of this.ctx.getWebSockets(id)) {
      socket.serializeAttachment(null)
      this.endSocket(socket, code, reason)
    }
  }

  private publish(room: Room, sender?: WebSocket, requestId?: number, except?: WebSocket) {
    const persisted = this.save(room)
    const state = this.publicState(room)
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === sender || socket === except) continue
      const id = this.socketMember(socket)
      if (id) this.sendState(socket, id, room, state)
    }
    const senderId = sender && this.socketMember(sender)
    if (sender && senderId) this.sendState(sender, senderId, room, state, requestId)
    return persisted
  }

  private point(sender: string, opponent: string, cell: Cell, round: number, now: number) {
    if (now - (this.lastPoint.get(sender) ?? -Infinity) < 450) return
    this.lastPoint.set(sender, now)
    for (const socket of this.ctx.getWebSockets(opponent)) this.send(socket, { type: 'point', cell, round })
  }

  private publicState(room: Room) {
    return {
      type: 'state' as const, ownerId: room.ownerId, locked: room.locked, table: tableSides(room),
      members: room.members.map(({ id, name, avatar, offlineSince }) => ({ id, name, avatar, online: offlineSince === null })),
      canChallenge: canChallenge(room), aborted: room.aborted, match: room.match,
      settings: room.settings, serverTime: Date.now(), inviteCode: room.inviteCode,
    }
  }

  private sendState(
    socket: WebSocket, memberId: string, room: Room,
    state: Omit<RoomSnapshot, 'memberId' | 'side' | 'hint' | 'challenge' | 'requestId'>, requestId?: number,
  ) {
    if (!room.members.some((member) => member.id === memberId)) return
    const side = state.table?.black === memberId ? 'black' : state.table?.white === memberId ? 'white' : null
    this.send(socket, {
      ...state, memberId, side, requestId,
      challenge: room.challenges.find(({ from, to }) => from === memberId || to === memberId),
      hint: room.hint?.memberId === memberId ? room.hint.suggestion : undefined,
    })
  }

  private send(socket: WebSocket, message: RoomMessage) {
    try {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    } catch {
      // Reconnecting members receive the persisted room state.
    }
  }

  private endSocket(socket: WebSocket, code: RoomCloseCode, message: string) {
    if (socket.readyState !== WebSocket.OPEN) return
    this.send(socket, { type: 'closed', code, message })
    socket.close(code, message)
  }
}
