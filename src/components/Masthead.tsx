import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

export function Masthead({ children }: { children: ReactNode }) {
  return (
    <header className="masthead">
      <Link className="brand" to="/" aria-label="落子首页">
        <span className="seal" aria-hidden="true"><span className="stone black" /><span className="stone white" /></span>
        <span className="wordmark">落子<small>GOMOKU</small></span>
      </Link>
      <nav className="masthead-actions" aria-label="对弈导航">{children}</nav>
    </header>
  )
}
