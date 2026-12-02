import { coordinate, turnAt } from '../game/position'
import type { Cell } from '../game/position'

export const sides = { black: '黑方', white: '白方' }

export function MoveHistory({ moves }: { moves: Cell[] }) {
  return (
    <section className="history-panel">
      <h2 className="section-title">落子记录</h2>
      <div className="history-surface">
        {moves.length > 0 ? (
          <ol className="move-list" reversed aria-label="落子记录，最新在前">
            {moves.map((cell, index) => {
              const stone = turnAt(index)
              const label = coordinate(cell)
              return (
                <li key={label}>
                  <span className="move-index">{index + 1}.</span>
                  <span className={`stone ${stone}`} aria-label={sides[stone]} />
                  <strong>{label}</strong>
                </li>
              )
            }).reverse()}
          </ol>
        ) : <p>暂无落子</p>}
      </div>
    </section>
  )
}
