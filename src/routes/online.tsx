import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Masthead } from '../components/Masthead'
import { defaultRoomSettings, hintLimits, normalizeInviteCode, turnLimits, undoLimits } from '../game/online'
import type { RoomSettings } from '../game/online'
import { enableSound } from '../game/moveSound'
import { joinRoom, requestRoom, saveRoomToken } from '../game/roomClient'

export const Route = createFileRoute('/online')({ component: Lobby })

function Lobby() {
  const navigate = useNavigate()
  const [settings, setSettings] = useState(defaultRoomSettings)
  const [invite, setInvite] = useState('')
  const [loaded, setLoaded] = useState(false)
  useEffect(() => setLoaded(true), [])
  const create = useMutation({
    mutationFn: (options: RoomSettings) => requestRoom<{ roomId: string; token: string }>('/api/rooms', { body: options }),
    onSuccess: ({ roomId, token }) => {
      saveRoomToken(roomId, token)
      void navigate({ to: '/online/$roomId', params: { roomId } })
    },
  })
  const join = useMutation({
    mutationFn: async (code: string) => {
      const { roomId } = await requestRoom<{ roomId: string }>('/api/rooms/by-code', { body: { code } })
      await joinRoom(roomId)
      return roomId
    },
    onSuccess: (roomId) => { void navigate({ to: '/online/$roomId', params: { roomId } }) },
  })
  const busy = !loaded || create.isPending || join.isPending

  return (
    <>
      <Masthead><Link className="outline" to="/">返回棋盘</Link></Masthead>
      <main>
        <div className="introduction"><h1>好友联机</h1></div>
        <section className="online-lobby" aria-labelledby="online-lobby-title">
          <h2 className="section-title" id="online-lobby-title">开一局五子棋</h2>
          <p>把邀请链接或邀请码发给好友。进房后可以观战，或邀请一位好友对弈。</p>
          <form onSubmit={(event) => {
            event.preventDefault()
            if (busy) return
            enableSound()
            create.mutate(settings)
          }}>
            <fieldset className="room-settings" aria-label="房间设置" disabled={busy}>
                <label>每步思考时间
                  <select value={settings.turnSeconds} onChange={(event) => {
                    const turnSeconds = turnLimits.find((value) => String(value) === event.target.value)
                    if (turnSeconds !== undefined) setSettings({ ...settings, turnSeconds })
                  }}>
                    {turnLimits.map((limit) => <option key={limit} value={limit}>{limit ? `${limit} 秒` : '不限时'}</option>)}
                  </select>
                </label>
                <label>每方每局悔棋次数
                  <select value={settings.undoLimit} onChange={(event) => {
                    const undoLimit = undoLimits.find((value) => String(value) === event.target.value)
                    if (undoLimit !== undefined) setSettings({ ...settings, undoLimit })
                  }}>
                    {undoLimits.map((limit) => <option key={limit} value={limit}>{limit < 0 ? '不限次' : limit === 0 ? '禁止悔棋' : `${limit} 次`}</option>)}
                  </select>
                </label>
                <label>每方每局电脑提示
                  <select value={settings.hintLimit} onChange={(event) => {
                    const hintLimit = hintLimits.find((value) => String(value) === event.target.value)
                    if (hintLimit !== undefined) setSettings({ ...settings, hintLimit })
                  }}>
                    {hintLimits.map((limit) => <option key={limit} value={limit}>{limit ? `${limit} 次` : '关闭'}</option>)}
                  </select>
                </label>
                <label>房主首局执棋
                  <select value={settings.hostFirst} onChange={(event) => {
                    setSettings({ ...settings, hostFirst: event.target.value === 'white' ? 'white' : 'black' })
                  }}>
                    <option value="black">黑棋 · 先手</option>
                    <option value="white">白棋 · 后手</option>
                  </select>
                </label>
                <button className="solid" type="submit" disabled={create.isPending}>
                  {create.isPending ? '正在创建…' : '创建房间'}
                </button>
            </fieldset>
          </form>
          {create.error ? <p className="online-error" role="alert">{create.error.message}</p> : null}
        </section>
        <section className="online-lobby" aria-labelledby="join-code-title">
          <h2 className="section-title" id="join-code-title">用邀请码加入</h2>
          <form className="code-form" onSubmit={(event) => {
            event.preventDefault()
            if (busy) return
            enableSound()
            join.mutate(normalizeInviteCode(invite))
          }}>
            <label htmlFor="join-code">8 位邀请码</label>
            <div className="invite-row">
              <input id="join-code" value={invite} onChange={(event) => setInvite(event.target.value.toUpperCase())}
                placeholder="ABCD-2345" maxLength={18} required disabled={busy}
                autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              <button className="outline" type="submit" disabled={busy}>
                {join.isPending ? '正在加入…' : '加入房间'}
              </button>
            </div>
          </form>
          {join.error ? <p className="online-error" role="alert">{join.error.message}</p> : null}
        </section>
      </main>
    </>
  )
}
