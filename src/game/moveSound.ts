export const moveSounds = {
  wood: '暖木',
  stone: '石叩',
  porcelain: '青瓷',
  soft: '轻点',
  off: '关闭',
} as const

export type MoveSound = keyof typeof moveSounds
type AudibleSound = Exclude<MoveSound, 'off'>
type Profile = {
  duration: number
  noise: number
  brightness: number
  modes: readonly (readonly [frequency: number, strength: number, damping: number])[]
}

const profiles: Record<AudibleSound, Profile> = {
  wood: { duration: 0.085, noise: 0.09, brightness: 0.24, modes: [[282, 0.21, 74], [614, 0.11, 115], [1260, 0.04, 165]] },
  stone: { duration: 0.075, noise: 0.16, brightness: 0.58, modes: [[423, 0.16, 104], [894, 0.08, 142], [1740, 0.035, 185]] },
  porcelain: { duration: 0.15, noise: 0.06, brightness: 0.5, modes: [[656, 0.10, 41], [1024, 0.09, 52], [1843, 0.055, 87]] },
  soft: { duration: 0.043, noise: 0.055, brightness: 0.28, modes: [[350, 0.105, 105], [712, 0.06, 145]] },
}

let audio: AudioContext | undefined
let audioStarting: Promise<void> | undefined
const buffers = new Map<AudibleSound, AudioBuffer>()

export function enableSound() {
  try {
    const context = audio ??= new AudioContext()
    if (context.state === 'suspended') audioStarting = context.resume().catch(() => {})
  } catch {
    // Browser audio support and autoplay policy vary.
  }
}

function soundBuffer(context: AudioContext, sound: AudibleSound) {
  const existing = buffers.get(sound)
  if (existing) return existing

  const profile = profiles[sound]
  const rate = context.sampleRate
  const buffer = context.createBuffer(1, Math.ceil(rate * profile.duration), rate)
  const samples = buffer.getChannelData(0)
  let filteredNoise = 0
  for (let index = 0; index < samples.length; index++) {
    const time = index / rate
    const noise = Math.random() * 2 - 1
    filteredNoise += (noise - filteredNoise) * profile.brightness
    let level = filteredNoise * profile.noise * Math.exp(-time * 220)
    for (const [frequency, strength, damping] of profile.modes) {
      level += Math.sin(2 * Math.PI * frequency * time) * strength * Math.exp(-time * damping)
    }
    const attack = Math.min(1, time / 0.0015)
    const release = Math.min(1, (profile.duration - time) / 0.009)
    samples[index] = level * attack * release
  }
  buffers.set(sound, buffer)
  return buffer
}

export function playMoveSound(sound: MoveSound) {
  const context = audio
  if (!context || sound === 'off') return

  const play = () => {
    if (context.state !== 'running') return
    const source = context.createBufferSource()
    source.buffer = soundBuffer(context, sound)
    source.connect(context.destination)
    source.start()
  }

  if (context.state === 'running') play()
  else if (audioStarting) void audioStarting.then(play)
}
