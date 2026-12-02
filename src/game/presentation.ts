import { useEffect, useRef, useState } from 'react'
import type { Cell, Stone } from './position'

export const boards = { maple: '枫木', harbor: '海雾', garden: '苔庭', dusk: '暮色' }
export const stones = { classic: '墨玉', porcelain: '青瓷', copper: '星铜', glass: '琉璃' }

type Preferences = { board: keyof typeof boards; stones: keyof typeof stones; sound: boolean }
const defaults: Preferences = { board: 'maple', stones: 'classic', sound: true }
const preferencesKey = 'luozi:appearance:v1'

export function useGamePreferences() {
  const [value, setValue] = useState(defaults)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null')
      if (!saved) return
      setValue({
        board: Object.hasOwn(boards, saved.board) ? saved.board : defaults.board,
        stones: Object.hasOwn(stones, saved.stones) ? saved.stones : defaults.stones,
        sound: typeof saved.sound === 'boolean' ? saved.sound : defaults.sound,
      })
    } catch {
      // The default appearance also works when browser storage is unavailable.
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
  return { value, change }
}

let audio: AudioContext | undefined
let audioStarting: Promise<void> | undefined

export function enableSound() {
  try {
    const context = audio ??= new AudioContext()
    if (context.state === 'suspended') audioStarting = context.resume().catch(() => {})
  } catch {
    // Some browsers require a user gesture before audio becomes available.
  }
}

function tap() {
  const context = audio
  if (!context) return
  if (context.state === 'running') playTap(context)
  else if (audioStarting) void audioStarting.then(() => {
    if (context.state === 'running') playTap(context)
  })
}

function playTap(context: AudioContext) {
  const time = context.currentTime
  for (const [frequency, volume, decay] of [[570, 0.16, 0.066], [1830, 0.04, 0.028]]) {
    const note = context.createOscillator()
    const gain = context.createGain()
    note.type = 'triangle'
    note.frequency.setValueAtTime(frequency, time)
    note.frequency.exponentialRampToValueAtTime(frequency * 0.7, time + decay)
    gain.gain.setValueAtTime(0.001, time)
    gain.gain.exponentialRampToValueAtTime(volume, time + 0.003)
    gain.gain.exponentialRampToValueAtTime(0.001, time + decay)
    note.connect(gain).connect(context.destination)
    note.start(time)
    note.stop(time + decay)
  }
}

export function useGameFeedback(moves: Cell[], winner: Stone | null, ready: boolean, sound: boolean, celebrate: boolean) {
  const previous = useRef<{ moves: Cell[]; winner: Stone | null } | null>(null)
  const [victory, setVictory] = useState(false)
  useEffect(() => {
    const before = previous.current
    previous.current = ready ? { moves, winner } : null
    if (!winner || !ready) setVictory(false)
    if (!before || !ready) return
    if (sound && moves.length > before.moves.length) tap()
    if (winner && winner !== before.winner && celebrate) setVictory(true)
  }, [moves, winner, ready, sound, celebrate])
  return victory
}
