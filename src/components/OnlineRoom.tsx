import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import { GamePreferences } from './GamePreferences'
import { Masthead } from './Masthead'
import { MoveHistory, sides } from './MoveHistory'
import { TurnTimer } from './TurnTimer'
import { formatInviteCode, initialMatch, otherSide, undoFrom } from '../game/online'
import { coordinate, position } from '../game/position'
import type { Cell } from '../game/position'
import { enableSound } from '../game/moveSound'
import { useGameFeedback, useGamePreferences } from '../game/presentation'
import { claimRoomSeat, clearRoomToken, requestRoom, savedRoomToken, useRoomSocket } from '../game/roomClient'

export function OnlineRoom({ roomId }: { roomId: string }) {
  const [seat, setSeat] = useState<{ token: string } | null>(null)
  const [inviteUrl, setInviteUrl] = useState('')
  const [copyStatus, setCopyStatus] = useState<{ item: 'link' | 'code'; copied: boolean } | null>(null)
  const [pointing, setPointing] = useState(false)
  const [sentPoint, setSentPoint] = useState<{ cell: Cell; roomId: string; round: number } | null>(null)
  const leaveDialog = useRef<HTMLDialogElement>(null)
  const navigate = useNavigate()
  const preferences = useGamePreferences()
  const room = useRoomSocket(roomId, seat)
  const { snapshot } = room
  const code = snapshot?.inviteCode ? formatInviteCode(snapshot.inviteCode) : null
  const match = snapshot?.match ?? initialMatch
  const side = snapshot?.side
  const ready = snapshot?.ready
  const confirmed = useMemo(() => position(match.moves), [match.moves])
  const moves = useMemo(() => room.optimistic ? [...match.moves, room.optimistic] : match.moves, [match.moves, room.optimistic])
  const board = useMemo(() => moves === match.moves ? confirmed.board : position(moves).board, [moves, match.moves, confirmed])
  const winner = match.timedOut ? otherSide(match.timedOut) : confirmed.winner
  const { draw, line, turn } = confirmed
  const over = winner !== null || draw
  const victory = useGameFeedback(moves, winner, room.connection === 'ready', preferences.value.sound, winner === side)
  const connected = room.connection === 'ready'
  const canPlay = connected && ready && !over && turn === side && !room.pending
  const canPoint = connected && ready
  const voted = side ? match.rematch.includes(side) : false
  const rule = snapshot?.settings
  const hintLimit = rule?.hintLimit ?? 0
  const hintsLeft = side ? hintLimit - (match.hintsUsed?.[side] ?? 0) : 0
  const hint = snapshot?.hint
  const localPoint = canPoint && sentPoint?.roomId === roomId && sentPoint.round === match.round ? sentPoint.cell : undefined
  const remotePoint = room.point?.round === match.round ? room.point.cell : undefined
  const undoLeft = side && rule && rule.undoLimit >= 0 ? rule.undoLimit - match.undoUsed[side] : null
  const canUndo = side && undoFrom(match, side) >= 0 && (undoLeft === null || undoLeft > 0)
  const outgoingUndo = match.undo?.side === side
  const revision = { round: match.round, revision: match.revision }
  const join = useMutation({
    mutationFn: () => claimRoomSeat(roomId),
    onSuccess: (token) => setSeat({ token }),
  })
  const leave = useMutation({
    mutationFn: (token: string) => requestRoom(`/api/rooms/${roomId}/leave`, { token }),
    onSuccess: () => {
      clearRoomToken(roomId)
      void navigate({ to: '/online' })
    },
  })

  useEffect(() => {
    const token = savedRoomToken(roomId)
    if (token) setSeat({ token })
    setInviteUrl(new URL(`/online/${roomId}`, window.location.origin).href)
  }, [roomId])

  useEffect(() => {
    if (!sentPoint) return
    const timer = window.setTimeout(() => setSentPoint(null), 2400)
    return () => window.clearTimeout(timer)
  }, [sentPoint])

  async function copyInvite(item: 'link' | 'code', value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopyStatus({ item, copied: true })
    } catch {
      setCopyStatus({ item, copied: false })
    }
  }

  function place(cell: Cell) {
    if (!canPlay) return
    if (preferences.value.sound !== 'off') enableSound()
    room.send({ type: 'move', ...revision, turn: match.moves.length, cell })
  }

  function sendPoint(cell: Cell) {
    if (room.sendPoint(cell, match.round)) setSentPoint({ cell, roomId, round: match.round })
    setPointing(false)
  }

  const heading = !seat ? '加入房间'
    : room.connection === 'closed' ? '连接已关闭'
    : room.connection === 'retrying' ? '正在重新连接'
    : room.connection === 'connecting' ? '正在连接房间'
    : winner ? `${sides[winner]}获胜`
    : draw ? '平局'
    : !ready ? '等待好友加入'
    : turn === side ? '轮到你落子' : '等待对方落子'
  const indicator = winner ?? turn
  const error = leave.error?.message || join.error?.message || room.error

  return (
    <>
      <Masthead><Link className="outline" to="/online">联机大厅</Link></Masthead>
      <main>
        <div className="introduction"><h1>好友联机</h1></div>
        <div className="game-layout" data-stones={preferences.value.stones}>
          <div className="room-board">
            {match.deadline !== null && snapshot ? (
              <div className="board-clock">
                <span>{turn === side ? '你的思考时间' : '对方思考时间'}</span>
                <TurnTimer deadline={match.deadline} serverTime={snapshot.serverTime} receivedAt={snapshot.receivedAt} />
              </div>
            ) : null}
            {ready ? (
              <div className="board-tools">
                {hintLimit ? (
                  <button className="outline" type="button" disabled={!canPlay || hintsLeft <= 0 || !!hint}
                    onClick={() => room.send({ type: 'hint', ...revision })}>电脑提示 · 剩 {hintsLeft} 次</button>
                ) : null}
                <button className="outline point-toggle" type="button" disabled={!canPoint} data-pointing={pointing && canPoint}
                  onClick={() => setPointing(!pointing)}>
                  <span>指给好友看</span>
                  <span>选点 · 取消</span>
                </button>
              </div>
            ) : null}
            <Board board={board} lastMove={moves.at(-1)} winningLine={line} locked={!canPlay}
              turn={turn} theme={preferences.value.board} optimistic={room.optimistic} victory={victory}
              hint={hint?.cell} localPoint={localPoint} remotePoint={remotePoint} onPoint={pointing && canPoint ? sendPoint : undefined}
              onCancelPoint={pointing ? () => setPointing(false) : undefined} onPlace={place} />
            {hint ? <p className="quiet-note" role="status">建议落在 {hint.label}。{hint.reason}</p> : null}
            <span className="visually-hidden" aria-live="polite">
              {pointing && canPoint ? '选择一个交叉点给好友看' : localPoint ? `你指向 ${coordinate(localPoint)}` : ''}
            </span>
            <span className="visually-hidden" aria-live="polite">{remotePoint ? `好友指向 ${coordinate(remotePoint)}` : ''}</span>
          </div>
          <aside className="sidebar" aria-label="房间与棋谱">
            <div className="turn-panel">
              <span className="turn-icon" aria-hidden="true"><span className={`stone ${indicator}`} /></span>
              <div className="turn-label" role="status" aria-atomic="true">
                <strong>{heading}</strong>
                {side ? <p>你执{sides[side][0]} · 第 {match.round} 局</p> : null}
                {match.timedOut ? <p>{sides[match.timedOut]}超时</p> : null}
                {room.optimistic ? <span className="visually-hidden">正在同步落子</span> : null}
              </div>
            </div>

            {(!seat || room.connection === 'closed') && inviteUrl ? (
              <button className="solid" type="button" disabled={join.isPending} onClick={() => {
                if (preferences.value.sound !== 'off') enableSound()
                join.mutate()
              }}>
                {join.isPending ? '正在加入…' : '加入房间'}
              </button>
            ) : null}
            {error ? <p className="online-error" role="alert">{error}</p> : null}

            {ready && !match.timedOut && (rule?.undoLimit !== 0 || match.undo) ? (
              <section className="undo-panel" aria-label="悔棋">
                {match.undo ? (
                  <>
                    <p role="status">{outgoingUndo ? '等待对方同意悔棋' : `对方申请撤回 ${coordinate(match.moves[match.undo.from])} 及之后的落子。`}</p>
                    {outgoingUndo ? (
                      <button className="outline" type="button" disabled={!connected || !!room.pending}
                        onClick={() => room.send({ type: 'undo-cancel', ...revision })}>取消申请</button>
                    ) : (
                      <div className="response-actions">
                        <button className="outline" type="button" disabled={!connected || !!room.pending}
                          onClick={() => room.send({ type: 'undo-reply', ...revision, accept: false })}>拒绝</button>
                        <button className="solid" type="button" disabled={!connected || !!room.pending}
                          onClick={() => room.send({ type: 'undo-reply', ...revision, accept: true })}>同意悔棋</button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <button className="outline" type="button" disabled={!canUndo || !connected || !!room.pending}
                      onClick={() => room.send({ type: 'undo-request', ...revision })}>申请悔棋</button>
                    {undoLeft !== null ? <p className="quiet-note">本局剩余 {undoLeft} 次</p> : null}
                    {match.undoReply?.side === side ? (
                      <p className="quiet-note" role="status">{match.undoReply?.accepted ? '对方已同意悔棋。' : '对方拒绝了悔棋申请。'}</p>
                    ) : null}
                  </>
                )}
              </section>
            ) : null}

            {side ? (
              <section>
                <h2 className="section-title">邀请好友</h2>
                <div className="invite-row">
                  <input aria-label="邀请链接" readOnly value={inviteUrl} onFocus={(event) => event.currentTarget.select()} />
                  <button className="outline" type="button" onClick={() => void copyInvite('link', inviteUrl)}>
                    {copyStatus?.item === 'link' ? copyStatus.copied ? '已复制' : '请手动复制' : '复制链接'}
                  </button>
                </div>
                {code ? (
                  <div className="invite-row invite-code-row">
                    <input aria-label="邀请码" readOnly value={code}
                      onFocus={(event) => event.currentTarget.select()} />
                    <button className="outline" type="button"
                      onClick={() => void copyInvite('code', code)}>
                      {copyStatus?.item === 'code' ? copyStatus.copied ? '已复制' : '请手动复制' : '复制邀请码'}
                    </button>
                  </div>
                ) : null}
                {rule ? <p className="quiet-note">{rule.turnSeconds ? `每步 ${rule.turnSeconds} 秒` : '不限时'}
                  {' · '}{rule.undoLimit < 0 ? '悔棋不限次' : rule.undoLimit === 0 ? '禁止悔棋' : `每方每局 ${rule.undoLimit} 次悔棋`}
                  {' · '}{hintLimit ? `每方 ${hintLimit} 次提示` : '电脑提示关闭'}</p> : null}
              </section>
            ) : null}

            {over && ready && !match.undo ? (
              <button className="solid" type="button" disabled={voted || !connected || !!room.pending}
                onClick={() => room.send({ type: 'rematch', ...revision })}>
                {voted ? '等待好友同意' : match.rematch.length ? '同意再来一局' : '再来一局'}
              </button>
            ) : null}
            <GamePreferences preferences={preferences} />
            <MoveHistory moves={moves} />
            {snapshot?.seat === 'guest' ? (
              <button className="outline room-leave" type="button" disabled={leave.isPending}
                onClick={() => leaveDialog.current?.showModal()}>
                {leave.isPending ? '正在退出…' : '退出并释放座位'}
              </button>
            ) : null}
          </aside>
        </div>
      </main>
      <footer>自由五子棋 · 15 × 15</footer>
      <dialog ref={leaveDialog} aria-labelledby="leave-title">
        <form method="dialog">
          <h2 id="leave-title">退出并释放座位？</h2>
          <p>棋谱会保留，思考计时会暂停。可以用同一邀请链接重新加入。</p>
          <div className="dialog-actions">
            <button type="submit" className="outline">取消</button>
            <button type="submit" className="solid" onClick={() => { if (seat) leave.mutate(seat.token) }}>释放座位</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
