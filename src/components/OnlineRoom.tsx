import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import { GamePreferences } from './GamePreferences'
import { Masthead } from './Masthead'
import { MoveHistory, sides } from './MoveHistory'
import { RoomAvatar, RoomRoster } from './RoomRoster'
import { TurnTimer } from './TurnTimer'
import { formatInviteCode, initialMatch, otherSide, undoFrom } from '../game/online'
import type { LobbyCommand, RoomMember } from '../game/online'
import { coordinate, position } from '../game/position'
import type { Cell } from '../game/position'
import { enableSound } from '../game/moveSound'
import { useGameFeedback, useGamePreferences } from '../game/presentation'
import { clearRoomToken, joinRoom, requestRoom, savedRoomToken, useRoomSocket } from '../game/roomClient'

type Confirmation = { type: 'leave' | 'release'; round: number } | { type: 'kick'; member: RoomMember; round: number }

export function OnlineRoom({ roomId }: { roomId: string }) {
  const [membership, setMembership] = useState<{ token: string } | null>(null)
  const [inviteUrl, setInviteUrl] = useState('')
  const [copyStatus, setCopyStatus] = useState<{ item: 'link' | 'code'; copied: boolean } | null>(null)
  const [pointing, setPointing] = useState(false)
  const [sentPoint, setSentPoint] = useState<{ cell: Cell; roomId: string; round: number } | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const confirmDialog = useRef<HTMLDialogElement>(null)
  const navigate = useNavigate()
  const preferences = useGamePreferences()
  const room = useRoomSocket(roomId, membership)
  const { snapshot } = room
  const code = snapshot?.inviteCode ? formatInviteCode(snapshot.inviteCode) : null
  const match = snapshot?.match ?? initialMatch
  const side = snapshot?.side
  const ready = Boolean(snapshot?.table)
  const confirmed = useMemo(() => position(match.moves), [match.moves])
  const moves = useMemo(() => room.optimistic ? [...match.moves, room.optimistic] : match.moves, [match.moves, room.optimistic])
  const board = useMemo(() => moves === match.moves ? confirmed.board : position(moves).board, [moves, match.moves, confirmed])
  const winner = match.timedOut ? otherSide(match.timedOut) : confirmed.winner
  const { draw, line, turn } = confirmed
  const over = winner !== null || draw
  const victory = useGameFeedback(moves, winner, room.connection === 'ready', preferences.value.sound, winner === side)
  const connected = room.connection === 'ready'
  const available = connected && !room.pending
  const canPlay = available && ready && !over && turn === side
  const canPoint = connected && ready && Boolean(side)
  const voted = side ? match.rematch.includes(side) : false
  const rule = snapshot?.settings
  const hintLimit = rule?.hintLimit ?? 0
  const hintsLeft = side ? hintLimit - (match.hintsUsed?.[side] ?? 0) : 0
  const hint = snapshot?.hint
  const localPoint = canPoint && sentPoint?.roomId === roomId && sentPoint.round === match.round ? sentPoint.cell : undefined
  const remotePoint = canPoint && room.point?.round === match.round ? room.point.cell : undefined
  const undoLeft = side && rule && rule.undoLimit >= 0 ? rule.undoLimit - match.undoUsed[side] : null
  const canUndo = side && undoFrom(match, side) >= 0 && (undoLeft === null || undoLeft > 0)
  const outgoingUndo = match.undo?.side === side
  const revision = { round: match.round, revision: match.revision }
  const challenge = snapshot?.challenge
  const incoming = challenge?.to === snapshot?.memberId
  const challenger = snapshot?.members.find((member) => member.id === (incoming ? challenge?.from : challenge?.to))
  const onlineCount = snapshot?.members.filter((member) => member.online).length
  const tablePlayers = (['black', 'white'] as const).map((color) => ({
    color, member: snapshot?.members.find((member) => member.id === snapshot.table?.[color]),
  }))
  const join = useMutation({
    mutationFn: () => joinRoom(roomId),
    onSuccess: (token) => setMembership({ token }),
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
    if (token) setMembership({ token })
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

  function sendLobby(command: LobbyCommand) {
    room.send({ ...command, ...revision })
  }

  function confirm(action: Confirmation) {
    setConfirmation(action)
    confirmDialog.current?.showModal()
  }

  function kick(member: RoomMember) {
    if (member.id === snapshot?.table?.black || member.id === snapshot?.table?.white) {
      confirm({ type: 'kick', member, round: match.round })
    } else sendLobby({ type: 'kick', target: member.id })
  }

  function applyConfirmation() {
    if (confirmation?.type === 'kick') sendLobby({ type: 'kick', target: confirmation.member.id, abortRound: confirmation.round })
    if (confirmation?.type === 'release') room.send({ type: 'leave-table', round: confirmation.round })
    if (confirmation?.type === 'leave' && membership) leave.mutate(membership.token)
  }

  const canJoin = !membership || room.connection === 'closed'
  const heading = canJoin ? '加入房间'
    : room.connection === 'removed' ? '已退出房间'
    : room.connection === 'expired' ? '房间已失效'
    : room.connection === 'retrying' ? '正在重新连接'
    : room.connection === 'connecting' ? '正在连接房间'
    : snapshot?.aborted ? '本局已中止'
    : winner ? `${sides[winner]}获胜`
    : draw ? '平局'
    : !ready ? '等待两位玩家开始'
    : !side ? `观战 · 轮到${sides[turn]}`
    : turn === side ? '轮到你落子' : '等待对方落子'
  const indicator = winner ?? turn
  const error = leave.error?.message || (join.error?.message ?? room.error)

  return (
    <>
      <Masthead><Link className="outline" to="/online">联机大厅</Link></Masthead>
      <main>
        <div className="introduction room-introduction">
          <h1>好友联机</h1>
          {snapshot ? <a className="room-members-link room-members-mobile" href="#room-roster">房间成员 · {onlineCount} 在线</a> : null}
        </div>
        <div className="game-layout" data-stones={preferences.value.stones}>
          <div className="room-board" data-in-match={ready}>
            {canJoin && inviteUrl ? (
              <div className="room-entry">
                <p>加入后可以观战，也可以和房间成员约一局。</p>
                <button className="solid" type="button" disabled={join.isPending} onClick={() => {
                  if (preferences.value.sound !== 'off') enableSound()
                  join.mutate()
                }}>{join.isPending ? '正在加入…' : '加入房间'}</button>
              </div>
            ) : null}
            {error ? <p className="online-error" role="alert">{error}</p> : null}
            {snapshot ? (
              <div className="room-overview">
                {ready ? (
                  <ul className="table-players" aria-label="本局玩家">
                    {tablePlayers.map(({ color, member }) => member ? (
                      <li key={color}>
                        <RoomAvatar avatar={member.avatar} />
                        <span className="table-player-name"><small>{sides[color]}</small> <strong>{member.name}</strong></span>
                      </li>
                    ) : null)}
                  </ul>
                ) : <span>棋桌空闲</span>}
                <a className="room-members-link" href="#room-roster">房间成员 · {onlineCount} 在线</a>
              </div>
            ) : null}
            {match.deadline !== null && snapshot ? (
              <div className="board-clock">
                <span>{!side ? `${sides[turn]}思考时间` : turn === side ? '你的思考时间' : '对方思考时间'}</span>
                <TurnTimer deadline={match.deadline} serverTime={snapshot.serverTime} receivedAt={snapshot.receivedAt} />
              </div>
            ) : null}
            {challenge && challenger ? (
              <div className="room-challenge">
                <p role="status">{incoming ? `${challenger.name} 想和你对弈` : `等待 ${challenger.name} 接受挑战`}</p>
                <div>
                  {incoming ? (
                    <>
                      <button className="outline" type="button" disabled={!available}
                        onClick={() => sendLobby({ type: 'challenge-reply', challengeId: challenge.id, accept: false })}>婉拒</button>
                      <button className="solid" type="button" disabled={!available}
                        onClick={() => sendLobby({ type: 'challenge-reply', challengeId: challenge.id, accept: true })}>接受挑战</button>
                    </>
                  ) : (
                    <button className="outline" type="button" disabled={!available}
                      onClick={() => sendLobby({ type: 'challenge-cancel', challengeId: challenge.id })}>取消挑战</button>
                  )}
                </div>
              </div>
            ) : null}
            {side ? (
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

            {snapshot ? (
              <RoomRoster room={snapshot} available={available} kick={kick}
                challenge={(target) => sendLobby({ type: 'challenge', target })}
                toggleLock={() => sendLobby({ type: 'lock', locked: !snapshot.locked })} />
            ) : null}

            {side && !match.timedOut && (rule?.undoLimit !== 0 || match.undo) ? (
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

            {snapshot ? (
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

            {side && over && !match.undo ? (
              <button className="solid" type="button" disabled={voted || !connected || !!room.pending}
                onClick={() => room.send({ type: 'rematch', ...revision })}>
                {voted ? '等待好友同意' : match.rematch.length ? '同意再来一局' : '再来一局'}
              </button>
            ) : null}
            {side ? (
              <button className="outline room-leave" type="button" disabled={!available} onClick={() => {
                if (over) sendLobby({ type: 'leave-table' })
                else confirm({ type: 'release', round: match.round })
              }}>让出棋位</button>
            ) : null}
            <GamePreferences preferences={preferences} />
            <MoveHistory moves={moves} />
            {snapshot ? (
              <button className="outline room-leave" type="button" disabled={leave.isPending}
                onClick={() => confirm({ type: 'leave', round: match.round })}>
                {leave.isPending ? '正在退出…' : '退出房间'}
              </button>
            ) : null}
          </aside>
        </div>
      </main>
      <footer>自由五子棋 · 15 × 15</footer>
      <dialog ref={confirmDialog} aria-labelledby="room-confirm-title">
        <form method="dialog">
          <h2 id="room-confirm-title">{confirmation?.type === 'kick' ? `移出 ${confirmation.member.name}？`
            : confirmation?.type === 'release' ? '让出棋位？' : '退出房间？'}</h2>
          <p>{confirmation?.type === 'kick' ? '如果本局仍在进行，移出后会中止本局并释放两个棋位。'
            : confirmation?.type === 'release' ? '本局会中止。你会留在房间里继续观战。'
              : [side && !over && '本局会中止并释放棋位。', snapshot?.ownerId === snapshot?.memberId &&
                (snapshot?.members.length === 1 ? '房间会关闭。' : '房主权限会交给另一位成员。'),
              snapshot && snapshot.members.length > 1 && '你可以通过原邀请重新加入。'].filter(Boolean).join(' ') || '你将离开这间房。'}</p>
          <div className="dialog-actions">
            <button type="submit" className="outline">取消</button>
            <button type="submit" className="solid" onClick={applyConfirmation}>{confirmation?.type === 'kick' ? '确认移出'
              : confirmation?.type === 'release' ? '确认让位' : '确认退出'}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
