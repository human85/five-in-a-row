import type { CSSProperties } from 'react'

const colors = ['#dba64e', '#b7573d', '#a9c6ab', '#f2ce85', '#efdbb5']

const pieces = Array.from({ length: 26 }, (_, index) => {
  const angle = index * Math.PI * (3 - Math.sqrt(5))
  const length = 82 + index % 6 * 23
  return {
    '--burst-x': `${Math.round(Math.cos(angle) * length)}px`,
    '--burst-y': `${Math.round(Math.sin(angle) * length - 22)}px`,
    '--burst-spin': `${(index - 13) * 55}deg`,
    '--burst-delay': `${index % 4 * 25}ms`,
    backgroundColor: colors[index % colors.length],
  } as CSSProperties
})

export function VictoryBurst() {
  return (
    <div className="victory-burst" aria-hidden="true">
      {pieces.map((style, index) => <i key={index} style={style} />)}
    </div>
  )
}
