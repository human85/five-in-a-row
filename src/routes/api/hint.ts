import { createFileRoute } from '@tanstack/react-router'
import { createUIMessageStream, createUIMessageStreamResponse } from 'ai'
import { readGameRequest } from '../../game/request'
import { suggestMove } from '../../game/strategy'

export const Route = createFileRoute('/api/hint')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const moves = await readGameRequest(request)
          const hint = suggestMove(moves)
          const stream = createUIMessageStream({
            execute({ writer }) {
              const id = 'hint'
              writer.write({ type: 'start' })
              writer.write({ type: 'text-start', id })
              writer.write({ type: 'text-delta', id, delta: hint ? `建议落在 ${hint.label}。 ${hint.reason}` : '棋局已结束。' })
              writer.write({ type: 'text-end', id })
              writer.write({ type: 'finish' })
            },
          })
          return createUIMessageStreamResponse({ stream })
        } catch {
          return Response.json({ error: '无效棋谱' }, { status: 400 })
        }
      },
    },
  },
})
