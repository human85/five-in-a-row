import { useEffect, useRef, useState } from 'react'
import { enableSound, moveSounds, playMoveSound } from './moveSound'
import type { MoveSound } from './moveSound'
import type { Cell, Stone } from './position'
import { musicTracks } from './music'
import type { MusicTrack } from './music'

export const boards = { maple: '枫木', harbor: '海雾', garden: '苔庭', dusk: '暮色' }
export const stones = { classic: '墨玉', porcelain: '青瓷', copper: '星铜', glass: '琉璃' }

type Preferences = { board: keyof typeof boards; stones: keyof typeof stones; sound: MoveSound; music: MusicTrack }
const defaults: Preferences = { board: 'maple', stones: 'classic', sound: 'wood', music: 'off' }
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
        music: typeof saved.music === 'string' && Object.hasOwn(musicTracks, saved.music) ? saved.music : defaults.music,
      })
    } catch {
      // The default appearance also works when browser storage is unavailable.
    } finally {
      setReady(true)
    }
  }, [])
  useEffect(() => {
    if (!ready || value.sound === 'off') return
    const unlock = (event: Event) => { if (event.isTrusted) void enableSound() }
    document.addEventListener('click', unlock, true)
    document.addEventListener('keydown', unlock, true)
    return () => {
      document.removeEventListener('click', unlock, true)
      document.removeEventListener('keydown', unlock, true)
    }
  }, [ready, value.sound])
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
    if (moves.length > before.moves.length) void playMoveSound(sound)
    if (winner && winner !== before.winner && celebrate) setVictory(true)
  }, [moves, winner, ready, sound, celebrate])
  return victory
}
