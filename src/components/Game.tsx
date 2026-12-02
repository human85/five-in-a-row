import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import { GamePreferences } from './GamePreferences'
import { Hint } from './Hint'
import { Masthead } from './Masthead'
import { MoveHistory, sides } from './MoveHistory'
import { coordinate, position, readMoves, turnAt } from '../game/position'
import type { Cell, Stone } from '../game/position'
import { enableSound } from '../game/moveSound'
import { useGameFeedback, useGamePreferences } from '../game/presentation'

const SAVE_KEY = 'luozi:game:v1'
const MODES = { computer: '人机对弈', local: '双人对弈' } as const

type Mode = keyof typeof MODES
type GameSettings = { mode: Mode; playerSide: Stone }
type Session = GameSettings & { moves: Cell[] }
const initialSession: Session = { mode: 'computer', playerSide: 'black', moves: [] }

function readSession(): Session {
  const value = localStorage.getItem(SAVE_KEY)
  if (!value) return initialSession
  const saved: unknown = JSON.parse(value)
  if (typeof saved !== 'object' || saved === null || !('mode' in saved) || !('moves' in saved) ||
      (saved.mode !== 'computer' && saved.mode !== 'local')) return initialSession
  const moves = readMoves(saved.moves)
  position(moves)
  const playerSide = 'playerSide' in saved && saved.playerSide === 'white' ? 'white' : 'black'
  return { mode: saved.mode, playerSide, moves }
}

async function fetchOpponent(moves: Cell[], signal: AbortSignal) {
  const response = await fetch('/api/move', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ moves }),
  })
  if (!response.ok) throw new Error('电脑落子失败')
  const result = await response.json()
  if (!result || typeof result !== 'object' || !('cell' in result)) {
    throw new Error('电脑返回了无效落点')
  }
  const [move] = readMoves([result.cell])
  if (position(moves.concat(move)).board[move.row][move.col] !== turnAt(moves.length)) {
    throw new Error('电脑返回了无效落点')
  }
  return move
}

export function Game() {
  const [session, setSession] = useState(initialSession)
  const [loaded, setLoaded] = useState(false)
  const [nextGame, setNextGame] = useState<GameSettings | null>(null)
  const rules = useRef<HTMLDialogElement>(null)
  const confirmation = useRef<HTMLDialogElement>(null)
  const sideId = useId()
  const preferences = useGamePreferences()
  const { moves, mode, playerSide } = session
  const { board, line, winner, draw, turn } = useMemo(() => position(moves), [moves])
  const victory = useGameFeedback(moves, winner, loaded, preferences.value.sound, mode === 'local' || winner === playerSide)
  const over = winner !== null || draw
  const computerTurn = loaded && !over && mode === 'computer' && turn !== playerSide
  const canUndo = moves.length > (mode === 'computer' && playerSide === 'white' ? 1 : 0)

  const opponent = useQuery({
    queryKey: ['opponent', moves],
    queryFn: ({ signal }) => fetchOpponent(moves, signal),
    enabled: computerTurn,
    staleTime: Infinity,
    retry: 1,
  })

  useEffect(() => {
    try {
      setSession(readSession())
    } catch {
      // A damaged save or disabled storage should never stop a new game.
    }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(session))
    } catch {
      // The game remains playable when storage is unavailable.
    }
  }, [loaded, session])

  useEffect(() => {
    const cell = opponent.data
    if (!computerTurn || !cell) return
    setSession((current) => current.moves === moves
      ? { ...current, moves: [...moves, cell] }
      : current)
  }, [computerTurn, opponent.data, moves])

  function place(cell: Cell) {
    if (!loaded || over || computerTurn || board[cell.row][cell.col] !== null) return
    if (preferences.value.sound !== 'off') enableSound()
    setSession((current) => current.moves === moves
      ? { ...current, moves: [...moves, cell] }
      : current)
  }

  function undo() {
    setSession((current) => {
      const undoCount = current.mode === 'computer' && turnAt(current.moves.length) === current.playerSide ? 2 : 1
      return { ...current, moves: current.moves.slice(0, -undoCount) }
    })
  }

  function changeGame(nextMode: Mode, nextSide = playerSide) {
    const settings = { mode: nextMode, playerSide: nextSide }
    if (nextMode === 'computer' && nextSide === 'white' && preferences.value.sound !== 'off') enableSound()
    if (moves.length === 0) {
      setSession({ ...settings, moves: [] })
      return
    }
    setNextGame(settings)
    confirmation.current?.showModal()
  }

  const indicator = winner ?? (draw ? null : turn)
  const heading = winner ? `${sides[winner]}获胜` : draw ? '平局' : `${sides[turn]}落子`
  const caption = winner ? '五子连成一线' : draw ? '棋盘已满' : computerTurn
    ? (opponent.isError ? '电脑暂时无法落子' : '电脑正在思考')
    : mode === 'computer' ? (moves.length ? '轮到你了' : '你执黑先行') : (moves.length ? '请在空位落子' : '黑方先行')

  return (
    <>
      <Masthead>
        <Link className="outline" to="/online">好友联机</Link>
        <button type="button" className="outline rules-button" onClick={() => rules.current?.showModal()}>规则</button>
      </Masthead>
      <main>
        <div className="introduction">
          <h1>五子棋</h1>
          <p>五子连线，先成者胜。</p>
        </div>
        <div className="game-layout" data-stones={preferences.value.stones}>
          <Board board={board} lastMove={moves.at(-1)} winningLine={line} locked={!loaded || over || computerTurn}
            turn={turn} theme={preferences.value.board} victory={victory} onPlace={place} />
          <aside className="sidebar" aria-label="对弈设置与棋谱">
            <section className="mode-panel">
              <h2 className="section-title">对弈方式</h2>
              <div className="mode-switch" role="group" aria-label="对弈方式">
                {(Object.keys(MODES) as Mode[]).map((item) => (
                  <button key={item} type="button" aria-pressed={mode === item} disabled={!loaded}
                    onClick={() => { if (item !== mode) changeGame(item) }}>
                    {MODES[item]}
                  </button>
                ))}
              </div>
              {mode === 'computer' ? (
                <div className="computer-side">
                  <label htmlFor={sideId}>我执</label>
                  <select id={sideId} value={playerSide} disabled={!loaded}
                    onChange={(event) => changeGame(mode, event.target.value === 'white' ? 'white' : 'black')}>
                    <option value="black">黑棋 · 先手</option>
                    <option value="white">白棋 · 后手</option>
                  </select>
                </div>
              ) : null}
            </section>
            <div className="turn-panel" role="status" aria-atomic="true">
              <span className="turn-icon" aria-hidden="true">
                {indicator ? <span className={`stone ${indicator}`} /> : <><span className="stone black" /><span className="stone white" /></>}
              </span>
              <div className="turn-label"><strong>{heading}</strong><p>{caption}</p></div>
            </div>
            {computerTurn && opponent.isError
              ? <button type="button" className="outline" onClick={() => void opponent.refetch()}>重试电脑落子</button>
              : null}
            <div className="game-actions">
              <button type="button" disabled={!loaded || !canUndo} onClick={undo}>悔棋</button>
              <button type="button" disabled={!loaded} onClick={() => changeGame(mode)}>新棋局</button>
            </div>
            <GamePreferences preferences={preferences} />
            <MoveHistory moves={moves} />
            <Hint key={moves.map(coordinate).join(',')} moves={moves} disabled={!loaded || computerTurn || over} />
          </aside>
        </div>
      </main>
      <footer>自由五子棋 · 15 × 15</footer>
      <dialog ref={rules} aria-labelledby="rules-title">
        <form method="dialog">
          <h2 id="rules-title">对弈规则</h2>
          <ul>
            <li>黑方先行，双方轮流在 15 × 15 棋盘的空交叉点落子。</li>
            <li>横、竖或斜线率先连成五枚及以上同色棋子的一方获胜。棋盘填满仍无人获胜，则为平局。</li>
            <li>人机模式可以选择执黑或执白，悔棋会撤回自己最近的一手和电脑的应手。双人模式每次撤回一步。</li>
          </ul>
          <button type="submit" className="solid">知道了</button>
        </form>
      </dialog>
      <dialog ref={confirmation} aria-labelledby="confirmation-title" onClose={() => setNextGame(null)}>
        <form method="dialog">
          <h2 id="confirmation-title">开始新棋局？</h2>
          <p>当前棋谱将被清空。</p>
          <div className="dialog-actions">
            <button type="submit" className="outline">取消</button>
            <button type="submit" className="solid" onClick={() => {
              if (nextGame) setSession({ ...nextGame, moves: [] })
            }}>开始</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
