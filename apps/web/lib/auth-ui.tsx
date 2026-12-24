'use client'

import type { ReactNode } from 'react'

export function AuthShell({
  eyebrow,
  title,
  lede,
  testId,
  children,
}: {
  eyebrow: string
  title: string
  lede: ReactNode
  testId: string
  children: ReactNode
}) {
  return (
    <main className="shell">
      <section className="card auth-card" data-testid={testId}>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="lede">{lede}</p>
        {children}
      </section>
    </main>
  )
}

export function AuthField({
  label,
  testId,
  type,
  value,
  onChange,
  autoComplete,
}: {
  label: string
  testId: string
  type: 'email' | 'password' | 'text'
  value: string
  onChange: (value: string) => void
  autoComplete: string
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        data-testid={testId}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
      />
    </label>
  )
}

export function FormMessage({
  kind,
  testId,
  children,
}: {
  kind: 'error' | 'success'
  testId: string
  children: ReactNode
}) {
  return (
    <p
      className={kind === 'error' ? 'form-error' : 'form-success'}
      role={kind === 'error' ? 'alert' : 'status'}
      data-testid={testId}
    >
      {children}
    </p>
  )
}

export function AuthSubmit({
  busy,
  label,
  busyLabel,
  testId,
}: {
  busy: boolean
  label: string
  busyLabel: string
  testId: string
}) {
  return (
    <button className="retry auth-submit" type="submit" disabled={busy} data-testid={testId}>
      {busy ? busyLabel : label}
    </button>
  )
}
