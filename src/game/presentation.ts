import { useEffect, useRef, useState } from 'react'
import { moveSounds, playMoveSound } from './moveSound'
import type { MoveSound } from './moveSound'
import type { Cell, Stone } from './position'

export const boards = { maple: '枫木', harbor: '海雾', garden: '苔庭', dusk: '暮色' }
export const stones = { classic: '墨玉', porcelain: '青瓷', copper: '星铜', glass: '琉璃' }

type Preferences = { board: keyof typeof boards; stones: keyof typeof stones; sound: MoveSound }
const defaults: Preferences = { board: 'maple', stones: 'classic', sound: 'wood' }
const preferencesKey = 'luozi:appearance:v1'

export function useGamePreferences() {
  const [value, setValue] = useState(defaults)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null')
      if (!saved) return
      setValue({
        board: Object.hasOwn(boards, saved.board) ? saved.board : defaults.board,
        stones: Object.hasOwn(stones, saved.stones) ? saved.stones : defaults.stones,
        sound: saved.sound === false ? 'off'
          : typeof saved.sound === 'string' && Object.hasOwn(moveSounds, saved.sound) ? saved.sound : defaults.sound,
      })
    } catch {
      // The default appearance also works when browser storage is unavailable.
    } finally {
      setReady(true)
    }
  }, [])
  function change(next: Partial<Preferences>) {
    const updated = { ...value, ...next }
    setValue(updated)
    try {
      localStorage.setItem(preferencesKey, JSON.stringify(updated))
    } catch {
      // Keep using the selected settings for this visit.
    }
  }
  return { value, change, ready }
}

export function useGameFeedback(moves: Cell[], winner: Stone | null, ready: boolean, sound: MoveSound, celebrate: boolean) {
  const previous = useRef<{ moves: Cell[]; winner: Stone | null } | null>(null)
  const [victory, setVictory] = useState(false)
  useEffect(() => {
    const before = previous.current
    previous.current = ready ? { moves, winner } : null
    if (!winner || !ready) setVictory(false)
    if (!before || !ready) return
    if (moves.length > before.moves.length) playMoveSound(sound)
    if (winner && winner !== before.winner && celebrate) setVictory(true)
  }, [moves, winner, ready, sound, celebrate])
  return victory
}
