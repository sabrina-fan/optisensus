'use client'

import { ActionButton, AuthScreen, FormMessage as SharedFormMessage, TextField } from '@optisensus/ui'
import { useRef, useState, type ReactNode } from 'react'
import { AUTH_BRAND } from './shell-config.ts'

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
    <AuthScreen brand={AUTH_BRAND} eyebrow={eyebrow} title={title} lede={lede} testId={testId}>
      {children}
    </AuthScreen>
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
    <TextField
      label={label}
      testId={testId}
      type={type}
      value={value}
      onChange={onChange}
      autoComplete={autoComplete}
    />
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
    <SharedFormMessage kind={kind} testId={testId}>
      {children}
    </SharedFormMessage>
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
    <ActionButton
      type="submit"
      variant="primary"
      fullWidth
      className="auth-submit"
      busy={busy}
      label={label}
      busyLabel={busyLabel}
      testId={testId}
    />
  )
}

export function useAuthBusy() {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  function start(): boolean {
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(true)
    return true
  }
  function stop(): void {
    inFlight.current = false
    setBusy(false)
  }
  return { busy, start, stop }
}
