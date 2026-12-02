import { useEffect, useId, useRef, useState } from 'react'
import { musicTracks } from '../game/music'
import type { MusicTrack } from '../game/music'

export function MusicSettings({ track, onChange }: { track: MusicTrack; onChange: (track: MusicTrack) => void }) {
  const id = useId()
  const player = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    const element = player.current
    return () => { element?.pause() }
  }, [])

  function play(choice: MusicTrack) {
    const element = player.current
    if (!element || choice === 'off') return
    const source = `/music/${choice}.mp3`
    setError(false)
    element.volume = 0.24
    if (element.getAttribute('src') !== source) element.setAttribute('src', source)
    void element.play().catch((failure) => {
      if (failure?.name !== 'AbortError' && element.getAttribute('src') === source) setError(true)
    })
  }

  function choose(choice: MusicTrack) {
    onChange(choice)
    if (choice === 'off') {
      player.current?.pause()
      setError(false)
    } else {
      play(choice)
    }
  }

  return (
    <div className="sound-setting preference-field">
      <label htmlFor={id}>背景音乐</label>
      <div className="sound-controls">
        <select id={id} value={track} onChange={(event) => choose(event.target.value as MusicTrack)}>
          {Object.entries(musicTracks).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        <button className="outline" type="button" disabled={track === 'off'} onClick={() => {
          if (playing) player.current?.pause()
          else play(track)
        }}>{playing ? '暂停' : '播放'}</button>
      </div>
      {error ? <p className="quiet-note" role="status">音乐暂时无法播放，请再点一次「播放」。</p> : null}
      <audio ref={player} loop preload="none" onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onError={() => setPlaying(false)} />
    </div>
  )
}
