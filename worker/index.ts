import app from '@tanstack/react-start/server-entry'
import {
  defaultRoomSettings, hintLimits, inviteAlphabet, inviteCodeLength, normalizeInviteCode,
  roomIdPattern, roomLifetime, roomTokenPattern, turnLimits, undoLimits, validInviteCode,
} from '../src/game/online.ts'
import type { RoomSettings } from '../src/game/online.ts'
import type { GomokuRoom } from './room.ts'

export { GomokuRoom } from './room.ts'

type Env = { ROOMS: DurableObjectNamespace<GomokuRoom> }

function roomResponse(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function readBody(request: Request): Promise<unknown> {
  if (!request.body) return undefined
  const reader = request.body.getReader()
  const bytes = new Uint8Array(512)
  let length = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    if (length + value.byteLength > bytes.length) {
      await reader.cancel()
      throw new Error('请求内容过长。')
    }
    bytes.set(value, length)
    length += value.byteLength
  }
  return length ? JSON.parse(new TextDecoder().decode(bytes.subarray(0, length))) : undefined
}

async function readSettings(request: Request): Promise<RoomSettings> {
  const value = await readBody(request)
  if (value === undefined) return defaultRoomSettings
  if (!value || typeof value !== 'object' || !('turnSeconds' in value) || !('undoLimit' in value) ||
      !('hostFirst' in value)) throw new Error('房间设置无效。')
  const turnSeconds = turnLimits.find((limit) => limit === value.turnSeconds)
  const undoLimit = undoLimits.find((limit) => limit === value.undoLimit)
  const hintLimit = 'hintLimit' in value ? hintLimits.find((limit) => limit === value.hintLimit) : 0
  const { hostFirst } = value
  if (turnSeconds === undefined || undoLimit === undefined || hintLimit === undefined ||
      (hostFirst !== 'black' && hostFirst !== 'white')) {
    throw new Error('房间设置无效。')
  }
  return { turnSeconds, undoLimit, hostFirst, hintLimit }
}

function inviteDirectory(env: Env, code: string) {
  return env.ROOMS.getByName(`invite:${code}`)
}

async function createRoom(env: Env, settings: RoomSettings) {
  const roomId = crypto.randomUUID().replaceAll('-', '')
  const token = crypto.randomUUID()
  const expiresAt = Date.now() + roomLifetime
  for (let attempt = 0; attempt < 4; attempt++) {
    const bytes = crypto.getRandomValues(new Uint8Array(inviteCodeLength))
    const code = Array.from(bytes, (byte) => inviteAlphabet[byte % inviteAlphabet.length]).join('')
    const directory = inviteDirectory(env, code)
    if (!await directory.reserveInvite({ roomId, expiresAt })) continue
    if (await env.ROOMS.getByName(roomId).create(token, settings, code, expiresAt)) {
      return roomResponse({ roomId, token }, 201)
    }
    await directory.releaseInvite(roomId)
    return roomResponse({ error: '创建房间失败，请重试。' }, 409)
  }
  return roomResponse({ error: '邀请码暂时无法生成，请重试。' }, 503)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const path = url.pathname.split('/')
    if (path[1] !== 'api' || path[2] !== 'rooms') return app.fetch(request)
    if (request.headers.get('Origin') !== url.origin) {
      return roomResponse({ error: '请从游戏页面访问房间。' }, 403)
    }

    if (path.length === 3 && request.method === 'POST') {
      let settings: RoomSettings
      try {
        settings = await readSettings(request)
      } catch {
        return roomResponse({ error: '房间设置无效。' }, 400)
      }
      return createRoom(env, settings)
    }

    if (path.length === 4 && path[3] === 'by-code' && request.method === 'POST') {
      const body = await readBody(request).catch(() => null)
      const code = body && typeof body === 'object' && 'code' in body && typeof body.code === 'string'
        ? normalizeInviteCode(body.code) : ''
      if (!validInviteCode(code)) return roomResponse({ error: '请输入 8 位邀请码。' }, 400)
      const roomId = await inviteDirectory(env, code).lookupInvite()
      return roomId ? roomResponse({ roomId }) : roomResponse({ error: '邀请码不存在或已过期。' }, 404)
    }

    const [, , , roomId, action] = path
    if (path.length === 5 && roomIdPattern.test(roomId)) {
      const room = env.ROOMS.getByName(roomId)
      if (action === 'socket' && request.method === 'GET') return room.fetch(request)
      if ((action === 'join' || action === 'leave') && request.method === 'POST') {
        const authorization = request.headers.get('Authorization')
        const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null
        if (!token || !roomTokenPattern.test(token)) {
          return roomResponse({ error: '成员凭证无效。' }, 401)
        }
        if (action === 'leave') {
          const result = await room.leave(token)
          if (result === 'left') return roomResponse({ left: true })
          if (result === 'forbidden') return roomResponse({ error: '你已离开这个房间。' }, 403)
          return roomResponse({ error: '房间不存在或已过期。' }, 404)
        }
        const result = await room.join(token)
        if (result === 'joined') return roomResponse({ joined: true })
        if (result === 'full') return roomResponse({ error: '房间已满。' }, 409)
        if (result === 'kicked') return roomResponse({ error: '你已被房主移出房间。' }, 403)
        if (result === 'locked') return roomResponse({ error: '房主已锁定房间，暂时无法加入。' }, 403)
      }
    }
    return roomResponse({ error: '房间不存在或已过期。' }, 404)
  },
} satisfies ExportedHandler<Env>
