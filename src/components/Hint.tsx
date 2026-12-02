import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, isTextUIPart } from 'ai'
import type { Cell } from '../game/position'

const transport = new DefaultChatTransport({
  api: '/api/hint',
  prepareSendMessagesRequest: ({ body }) => ({ body: { moves: body?.moves } }),
})

export function Hint({ moves, disabled }: { moves: Cell[]; disabled: boolean }) {
  const { messages, sendMessage, setMessages, status, error } = useChat({ transport })
  const pending = status === 'submitted' || status === 'streaming'
  const message = messages.findLast((item) => item.role === 'assistant')
  const suggestion = message?.parts.filter(isTextUIPart).map((part) => part.text).join('')

  function ask() {
    setMessages([])
    void sendMessage({ text: '分析当前棋局' }, { body: { moves } })
  }

  return (
    <div className="hint">
      <button className="outline hint-button" type="button" disabled={disabled || pending} onClick={ask}>
        {pending ? '分析中…' : '棋局提示'}
      </button>
      {error ? <p className="hint-result" role="alert">暂时无法获取提示，请再试一次。</p> : null}
      {suggestion ? <p className="hint-result" role="status">{suggestion}</p> : null}
    </div>
  )
}
