import { readMoves } from './position.ts'

export async function readGameRequest(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    throw new Error('请求必须是 JSON')
  }
  const payload: unknown = await request.json()
  if (typeof payload !== 'object' || payload === null || !('moves' in payload)) {
    throw new Error('请求缺少棋谱')
  }
  return readMoves(payload.moves)
}
