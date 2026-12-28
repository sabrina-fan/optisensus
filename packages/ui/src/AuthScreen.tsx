import type { ReactNode } from 'react'
import type { ShellBrand } from './shell-types.ts'
import { ThemeToggle } from './ThemeToggle.tsx'

export type AuthScreenProps = {
  brand: ShellBrand
  eyebrow: string
  title: string
  lede: ReactNode
  testId: string
  children: ReactNode
}

export function AuthScreen({ brand, eyebrow, title, lede, testId, children }: AuthScreenProps) {
  return (
    <div className="os-auth-shell">
      <a className="os-skip-link" href="#os-auth-main">
        跳到主要内容
      </a>
      <header className="os-auth-topbar">
        <a
          className="os-brand"
          href={brand.href}
          aria-label={['O', brand.name, brand.tagline, '首页'].filter(Boolean).join(' ')}
        >
          <span className="os-brand-mark" aria-hidden="true">
            O
          </span>{' '}
          <span className="os-brand-text">
            <strong>{brand.name}</strong> {brand.tagline ? <span>{brand.tagline}</span> : null}
          </span>
        </a>
        <ThemeToggle />
      </header>
      <main id="os-auth-main" className="os-auth-main">
        <section className="os-card os-auth-card" data-testid={testId} aria-labelledby="os-auth-title">
          <p className="os-eyebrow">{eyebrow}</p>
          <h1 id="os-auth-title">{title}</h1>
          <div className="os-lede">{lede}</div>
          {children}
        </section>
      </main>
    </div>
  )
}
