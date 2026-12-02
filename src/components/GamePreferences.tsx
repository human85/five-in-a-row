import { useId } from 'react'
import { enableSound, moveSounds, playMoveSound } from '../game/moveSound'
import type { MoveSound } from '../game/moveSound'
import { boards, stones } from '../game/presentation'
import type { useGamePreferences } from '../game/presentation'

export function GamePreferences({ preferences }: { preferences: ReturnType<typeof useGamePreferences> }) {
  const { value, change, ready } = preferences
  const boardId = useId()
  const stonesId = useId()
  const soundId = useId()
  return (
    <details className="game-preferences" inert={!ready}>
      <summary>外观与声音</summary>
      <div className="preferences-fields">
        <div className="preference-field">
          <label htmlFor={boardId}>棋盘</label>
          <select id={boardId} value={value.board} onChange={(event) => change({ board: event.target.value as keyof typeof boards })}>
            {Object.entries(boards).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <div className="preference-field">
          <label htmlFor={stonesId}>棋子</label>
          <select id={stonesId} value={value.stones} onChange={(event) => change({ stones: event.target.value as keyof typeof stones })}>
            {Object.entries(stones).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <div className="sound-setting preference-field">
          <label htmlFor={soundId}>落子音效</label>
          <div className="sound-controls">
            <select id={soundId} value={value.sound} onChange={(event) => {
              const sound = event.target.value as MoveSound
              if (sound !== 'off') enableSound()
              change({ sound })
            }}>
              {Object.entries(moveSounds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button className="outline" type="button" disabled={value.sound === 'off'} onClick={() => {
              enableSound()
              playMoveSound(value.sound)
            }}>试听</button>
          </div>
        </div>
      </div>
    </details>
  )
}
