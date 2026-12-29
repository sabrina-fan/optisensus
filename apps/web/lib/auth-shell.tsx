'use client'

import { AuthScreen } from '@optisensus/ui'
import type { ReactNode } from 'react'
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
