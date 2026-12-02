import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import stylesheet from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: '落子 · 五子棋' },
      { name: 'description', content: '在 15 × 15 棋盘上与电脑或身边的朋友下五子棋。' },
      { name: 'theme-color', content: '#f7f4ee' },
    ],
    links: [{ rel: 'stylesheet', href: stylesheet }, { rel: 'icon', href: '/favicon.png' }],
  }),
  component: Outlet,
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <head><HeadContent /></head>
      <body>{children}<Scripts /></body>
    </html>
  )
}
