'use client'

import {
  ActionButton,
  FormMessage,
  StateView,
  PasswordField,
  TextField,
  usePendingActions,
} from '@optisensus/ui'
import { useState, type FormEvent } from 'react'
import { AuthShell } from '../../lib/auth-shell.tsx'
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
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const { pending, run } = usePendingActions()
  const busy = pending.size > 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await run('submit', async () => {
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
        window.location.replace(user?.mustChangePassword === true ? '/change-password' : '/login/complete')
      } catch {
        setError('业务服务暂不可用，请稍后重试')
      }
    })
  }

  return (
    <AuthShell
      eyebrow="OPTISENSUS　/　创作空间"
      title="登录工作台"
      lede="请使用管理员分配的账号。首次登录后，请设置新密码。"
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
      <p className="os-auth-links">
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
      method="post"
      className="os-form"
      onSubmit={(event) => {
        void onSubmit(event)
      }}
    >
      <TextField
        label="邮箱"
        name="email"
        testId="login-email"
        type="email"
        autoComplete="username"
        value={email}
        onChange={onEmailChange}
        required
      />
      <PasswordField
        name="password"
        label="密码"
        testId="login-password"
        autoComplete="current-password"
        value={password}
        onChange={onPasswordChange}
      />
      {error ? (
        <FormMessage kind="error" testId="login-error">
          {error}
        </FormMessage>
      ) : null}
      <ActionButton
        type="submit"
        variant="primary"
        fullWidth
        busy={busy}
        label="登录"
        busyLabel="正在登录…"
        testId="login-submit"
      />
    </form>
  )
}
