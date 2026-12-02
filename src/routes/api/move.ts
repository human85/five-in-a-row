import { createFileRoute } from '@tanstack/react-router'
import { readGameRequest } from '../../game/request'
import { suggestMove } from '../../game/strategy'

export const Route = createFileRoute('/api/move')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const moves = await readGameRequest(request)
          return Response.json({ cell: suggestMove(moves)?.cell ?? null })
        } catch {
          return Response.json({ error: '无效棋谱' }, { status: 400 })
        }
      },
    },
  },
})
