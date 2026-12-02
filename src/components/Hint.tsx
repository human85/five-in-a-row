import { useMutation } from '@tanstack/react-query'
import type { Cell } from '../game/position'

export function Hint({ moves, disabled }: { moves: Cell[]; disabled: boolean }) {
  const { data: suggestion, isError, isPending, mutate } = useMutation({
    mutationFn: async (requestedMoves: Cell[]) => {
      const response = await fetch('/api/hint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moves: requestedMoves }),
      })
      if (!response.ok) throw new Error('棋局提示请求失败')
      const { suggestion }: { suggestion: string } = await response.json()
      return suggestion
    },
  })

  return (
    <div className="hint">
      <button className="outline hint-button" type="button" disabled={disabled || isPending} onClick={() => mutate(moves)}>
        {isPending ? '分析中…' : '棋局提示'}
      </button>
      {isError ? <p className="hint-result" role="alert">暂时无法获取提示，请再试一次。</p> : null}
      {suggestion ? <p className="hint-result" role="status">{suggestion}</p> : null}
    </div>
  )
}
