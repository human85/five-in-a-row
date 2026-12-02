import { useEffect, useRef, useState } from 'react'
import { roomProtocol } from './online'
import type { RoomCommand, RoomMessage } from './online'
import type { Cell } from './position'

const volatileTokens = new Map<string, string>()

export function savedRoomToken(roomId: string) {
  try {
    return localStorage.getItem(`luozi:room:${roomId}`) ?? volatileTokens.get(roomId) ?? null
  } catch {
    return volatileTokens.get(roomId) ?? null
  }
}

export function saveRoomToken(roomId: string, token: string) {
  try {
    localStorage.setItem(`luozi:room:${roomId}`, token)
  } catch {
    volatileTokens.set(roomId, token)
  }
}

export function clearRoomToken(roomId: string) {
  volatileTokens.delete(roomId)
  try {
    localStorage.removeItem(`luozi:room:${roomId}`)
  } catch {
    // The in-memory credential has already been cleared.
  }
}

export async function requestRoom<T>(path: string, options?: { token?: string; body?: object }): Promise<T> {
  const headers = new Headers()
  if (options?.token) headers.set('Authorization', `Bearer ${options.token}`)
  if (options?.body) headers.set('Content-Type', 'application/json')
  const response = await fetch(path, {
    method: 'POST', headers,
    body: options?.body ? JSON.stringify(options.body) : undefined,
  })
  if (response.ok) return response.json()
  const result = await response.json().catch(() => null)
  const message = result && typeof result === 'object' && 'error' in result && typeof result.error === 'string'
    ? result.error : '暂时无法连接房间，请重试。'
  throw new Error(message)
}

export async function joinRoom(roomId: string) {
  const token = savedRoomToken(roomId) ?? crypto.randomUUID()
  saveRoomToken(roomId, token)
  await requestRoom(`/api/rooms/${roomId}/join`, { token })
  return token
}

type RoomSnapshot = Extract<RoomMessage, { type: 'state' }> & { receivedAt: number }
type Connection = 'connecting' | 'ready' | 'retrying' | 'closed' | 'removed' | 'expired'
type Membership = { token: string }

export function useRoomSocket(roomId: string, membership: Membership | null) {
  const socket = useRef<WebSocket | null>(null)
  const nextId = useRef(0)
  const waiting = useRef<{ id: number; timer: number } | null>(null)
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [error, setError] = useState('')
  const [pending, setPending] = useState<RoomCommand | null>(null)
  const [point, setPoint] = useState<Extract<RoomMessage, { type: 'point' }> | null>(null)

  function clearPending() {
    window.clearTimeout(waiting.current?.timer)
    waiting.current = null
    setPending(null)
  }

  useEffect(() => {
    if (!membership) return
    const { token } = membership
    setConnection('connecting')
    setError('')
    let active = true
    let retries = 0
    let reconnect: number | undefined
    let pointTimer: number | undefined
    const url = new URL(`/api/rooms/${roomId}/socket`, window.location.origin)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

    function disconnected(code: number, reason: string) {
      clearPending()
      window.clearTimeout(pointTimer)
      setPoint(null)
      if (code === 4403 || code === 4405) clearRoomToken(roomId)
      setSnapshot(null)
      setConnection(code === 4406 ? 'removed' : code === 4404 ? 'expired' : 'closed')
      setError(reason)
    }

    function connect() {
      const current = new WebSocket(url, [roomProtocol, token])
      socket.current = current
      current.onmessage = (event) => {
        if (!active) return
        const message = JSON.parse(event.data) as RoomMessage
        if (message.type === 'closed') {
          current.onclose = null
          current.close()
          disconnected(message.code, message.message)
          return
        }
        if (message.type === 'point') {
          window.clearTimeout(pointTimer)
          setPoint(message)
          pointTimer = window.setTimeout(() => setPoint(null), 2400)
          return
        }
        if (waiting.current && (message.requestId === waiting.current.id ||
            (message.type === 'error' && message.requestId === undefined))) clearPending()
        if (message.type === 'error') {
          setError(message.message)
          return
        }
        const receivedAt = performance.now()
        if (retries) setError('')
        retries = 0
        setSnapshot((previous) => {
          if (!previous) return { ...message, receivedAt }
          if (previous.match.revision > message.match.revision) return previous
          const { moves } = previous.match
          const sameMoves = previous.match.round === message.match.round && moves.length === message.match.moves.length && moves.every((cell, index) =>
            cell.row === message.match.moves[index].row && cell.col === message.match.moves[index].col)
          return { ...message, receivedAt, match: sameMoves ? { ...message.match, moves } : message.match }
        })
        setConnection('ready')
      }
      current.onclose = ({ code, reason }) => {
        if (!active) return
        if ([4403, 4404, 4405, 4406].includes(code)) {
          disconnected(code, reason)
        } else {
          clearPending()
          window.clearTimeout(pointTimer)
          setPoint(null)
          setConnection('retrying')
          reconnect = window.setTimeout(connect, Math.min(500 * 2 ** retries++, 5000))
        }
      }
    }

    connect()
    return () => {
      active = false
      window.clearTimeout(reconnect)
      window.clearTimeout(pointTimer)
      window.clearTimeout(waiting.current?.timer)
      waiting.current = null
      socket.current?.close()
      socket.current = null
    }
  }, [roomId, membership])

  function send(command: RoomCommand) {
    const current = socket.current
    if (current?.readyState !== WebSocket.OPEN || waiting.current) return false
    const requestId = ++nextId.current
    current.send(JSON.stringify({ ...command, requestId }))
    const timer = window.setTimeout(() => current.close(), 6000)
    waiting.current = { id: requestId, timer }
    setPending(command)
    setError('')
    return true
  }

  function sendPoint(cell: Cell, round: number) {
    const current = socket.current
    if (current?.readyState !== WebSocket.OPEN) return false
    current.send(JSON.stringify({ type: 'point', cell, round }))
    return true
  }

  const optimistic = pending?.type === 'move' && pending.round === snapshot?.match.round &&
    pending.revision === snapshot.match.revision ? pending.cell : null

  return { snapshot, connection, error, pending, optimistic, send, sendPoint, point }
}
