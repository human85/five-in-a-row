import { createFileRoute } from '@tanstack/react-router'
import { readGameRequest } from '../../game/request'
import { suggestMove } from '../../game/strategy'

export const Route = createFileRoute('/api/hint')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const moves = await readGameRequest(request)
          const hint = suggestMove(moves)
          const suggestion = hint ? `建议落在 ${hint.label}。 ${hint.reason}` : '棋局已结束。'
          return Response.json({ suggestion })
        } catch {
          return Response.json({ error: '无效棋谱' }, { status: 400 })
        }
      },
    },
  },
})
