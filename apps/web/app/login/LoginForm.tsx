'use client'

import { StateView } from '@optisensus/ui'
import { useRouter } from 'next/navigation.js'
import { useState, type FormEvent } from 'react'
import { AuthField, AuthShell, AuthSubmit, FormMessage } from '../../lib/auth-ui.tsx'
import { asRecord, readJsonRecord, safeErrorMessage } from '../../lib/identity-client.ts'

function SessionExpiredNotice() {
  return (
    <StateView
      kind="session-expired"
      compact
      headingLevel={2}
      eyebrow="IDENTITY · 会话"
      title="会话已过期"
      description="请重新登录后再继续操作。"
      testId="session-expired-notice"
    />
  )
}

export function LoginForm({ sessionExpired = false }: { sessionExpired?: boolean }) {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, password }),
        cache: 'no-store',
        credentials: 'same-origin',
      })
      const payload = await readJsonRecord(response)
      if (!response.ok) {
        setError(safeErrorMessage(payload, '邮箱或密码错误'))
        return
      }
      const user = asRecord(payload?.user)
      router.replace(user?.mustChangePassword === true ? '/change-password' : '/workbench')
    } catch {
      setError('业务服务暂不可用，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      eyebrow="IDENTITY · 登录"
      title="登录工作台"
      lede="公开注册已关闭，仅管理员分配的合成账号可登录；首次登录须先修改初始密码。"
      testId="login-page"
    >
      {sessionExpired ? <SessionExpiredNotice /> : null}
      <LoginFields
        email={email}
        password={password}
        error={error}
        busy={busy}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onSubmit={submit}
      />
      <p className="auth-links">
        <a href="/forgot-password" data-testid="forgot-password-link">
          忘记密码？申请重置
        </a>
      </p>
    </AuthShell>
  )
}

function LoginFields({
  email,
  password,
  error,
  busy,
  onEmailChange,
  onPasswordChange,
  onSubmit,
}: {
  email: string
  password: string
  error: string
  busy: boolean
  onEmailChange: (value: string) => void
  onPasswordChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>
}) {
  return (
    <form
      className="auth-form"
      onSubmit={(event) => {
        void onSubmit(event)
      }}
    >
      <AuthField
        label="邮箱"
        testId="login-email"
        type="email"
        autoComplete="username"
        value={email}
        onChange={onEmailChange}
      />
      <AuthField
        label="密码"
        testId="login-password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={onPasswordChange}
      />
      {error ? (
        <FormMessage kind="error" testId="login-error">
          {error}
        </FormMessage>
      ) : null}
      <AuthSubmit busy={busy} label="登录" busyLabel="正在登录…" testId="login-submit" />
    </form>
  )
}
