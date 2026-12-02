import { useEffect, useState } from 'react'

export function TurnTimer({ deadline, serverTime, receivedAt }: {
  deadline: number; serverTime: number; receivedAt: number
}) {
  const timeLeft = () => Math.max(0, Math.ceil((deadline - serverTime - (performance.now() - receivedAt)) / 1000))
  const [seconds, setSeconds] = useState(timeLeft)
  useEffect(() => {
    const update = () => setSeconds(Math.max(0, Math.ceil((deadline - serverTime - (performance.now() - receivedAt)) / 1000)))
    update()
    const timer = window.setInterval(update, 200)
    return () => window.clearInterval(timer)
  }, [deadline, serverTime, receivedAt])
  const display = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return <time className="turn-clock" data-urgent={seconds <= 5} role="timer" aria-label="剩余思考时间">{display}</time>
}
