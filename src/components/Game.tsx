import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import { Hint } from './Hint'
import { coordinate, position, readMoves, turnAt } from '../game/position'
import type { Cell, Stone } from '../game/position'

const SAVE_KEY = 'luozi:game:v1'
const MODES = { computer: '人机对弈', local: '双人对弈' } as const
const sides: Record<Stone, string> = { black: '黑方', white: '白方' }

type Mode = keyof typeof MODES
type Session = { mode: Mode; moves: Cell[] }
const initialSession: Session = { mode: 'computer', moves: [] }

function readSession(): Session {
  const value = localStorage.getItem(SAVE_KEY)
  if (!value) return initialSession
  const saved: unknown = JSON.parse(value)
  if (typeof saved !== 'object' || saved === null || !('mode' in saved) || !('moves' in saved) ||
      (saved.mode !== 'computer' && saved.mode !== 'local')) return initialSession
  const moves = readMoves(saved.moves)
  position(moves)
  return { mode: saved.mode, moves }
}

async function fetchOpponent(moves: Cell[], signal: AbortSignal) {
  const response = await fetch('/api/move', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ moves }),
  })
  if (!response.ok) throw new Error('电脑落子失败')
  const { cell } = await response.json()
  const [move] = readMoves([cell])
  if (position(moves.concat(move)).board[move.row][move.col] !== 'white') {
    throw new Error('电脑返回了无效落点')
  }
  return move
}

export function Game() {
  const [session, setSession] = useState(initialSession)
  const [loaded, setLoaded] = useState(false)
  const [confirmMode, setConfirmMode] = useState<Mode | null>(null)
  const rules = useRef<HTMLDialogElement>(null)
  const confirmation = useRef<HTMLDialogElement>(null)
  const { moves, mode } = session
  const { board, line, winner, draw, turn } = useMemo(() => position(moves), [moves])
  const over = winner !== null || draw
  const computerTurn = loaded && !over && mode === 'computer' && turn === 'white'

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
    setSession((current) => current.moves === moves
      ? { ...current, moves: [...moves, cell] }
      : current)
  }

  function undo() {
    setSession((current) => {
      const undoCount = current.mode === 'computer' && current.moves.length % 2 === 0 ? 2 : 1
      return { ...current, moves: current.moves.slice(0, -undoCount) }
    })
  }

  function changeGame(nextMode: Mode) {
    if (moves.length === 0) {
      setSession({ mode: nextMode, moves: [] })
      return
    }
    setConfirmMode(nextMode)
    confirmation.current?.showModal()
  }

  const indicator = winner ?? (draw ? null : turn)
  const heading = winner ? `${sides[winner]}获胜` : draw ? '平局' : `${sides[turn]}落子`
  const caption = winner ? '五子连成一线' : draw ? '棋盘已满' : computerTurn
    ? (opponent.isError ? '电脑暂时无法落子' : '电脑正在思考')
    : mode === 'computer' ? (moves.length ? '轮到你了' : '你执黑先行') : (moves.length ? '请在空位落子' : '黑方先行')

  return (
    <>
      <header className="masthead">
        <a className="brand" href="/" aria-label="落子首页">
          <span className="seal" aria-hidden="true"><span className="stone black" /><span className="stone white" /></span>
          <span className="wordmark">落子<small>GOMOKU</small></span>
        </a>
        <button type="button" className="outline rules-button" onClick={() => rules.current?.showModal()}>规则</button>
      </header>
      <main>
        <div className="introduction">
          <h1>五子棋</h1>
          <p>五子连线，先成者胜。</p>
        </div>
        <div className="game-layout">
          <Board board={board} lastMove={moves.at(-1)} winningLine={line} locked={!loaded || over || computerTurn} onPlace={place} />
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
              <button type="button" disabled={!loaded || moves.length === 0} onClick={undo}>悔棋</button>
              <button type="button" disabled={!loaded} onClick={() => changeGame(mode)}>新棋局</button>
            </div>
            <section className="history-panel">
              <h2 className="section-title">落子记录</h2>
              <div className="history-surface">
                {moves.length > 0 ? (
                  <ol className="move-list" reversed aria-label="落子记录，最新在前">
                    {moves.map((cell, index) => {
                      const stone = turnAt(index)
                      return <li key={coordinate(cell)}><span className="move-index">{index + 1}.</span><span className={`stone ${stone}`} aria-label={sides[stone]} /><strong>{coordinate(cell)}</strong></li>
                    }).reverse()}
                  </ol>
                ) : <p>暂无落子</p>}
              </div>
            </section>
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
            <li>人机模式中你执黑，悔棋会撤回上一轮。双人模式每次撤回一步。</li>
          </ul>
          <button type="submit" className="solid">知道了</button>
        </form>
      </dialog>
      <dialog ref={confirmation} aria-labelledby="confirmation-title">
        <form method="dialog">
          <h2 id="confirmation-title">开始新棋局？</h2>
          <p>当前棋谱将被清空。</p>
          <div className="dialog-actions">
            <button type="submit" className="outline">取消</button>
            <button type="submit" className="solid" onClick={() => {
              if (confirmMode) setSession({ mode: confirmMode, moves: [] })
            }}>开始</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
