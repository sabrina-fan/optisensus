'use client'

import { ActionButton, FormMessage, TextField, usePendingActions } from '@optisensus/ui'
import { useState, type FormEvent } from 'react'
import { AuthShell } from '../../lib/auth-shell.tsx'
import { readJsonRecord, safeErrorMessage } from '../../lib/identity-client.ts'

export function ChangePasswordForm({
  email,
  mustChangePassword,
}: {
  email: string
  mustChangePassword: boolean
}) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const { pending, run } = usePendingActions()
  const busy = pending.size > 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await run('submit', async () => {
      setError('')
      try {
        const failure = await submitNewPassword(currentPassword, newPassword)
        if (failure !== null) {
          setError(failure)
          return
        }
        setCurrentPassword('')
        setNewPassword('')
        setSuccess(true)
      } catch {
        setError('业务服务暂不可用，请稍后重试')
      }
    })
  }

  return (
    <AuthShell
      eyebrow="IDENTITY · 首次改密"
      title="设置新密码"
      lede={<ChangePasswordLede email={email} mustChangePassword={mustChangePassword} />}
      testId="change-password-page"
    >
      {success ? (
        <PasswordUpdated />
      ) : (
        <ChangePasswordFields
          currentPassword={currentPassword}
          newPassword={newPassword}
          error={error}
          busy={busy}
          onCurrentChange={setCurrentPassword}
          onNewChange={setNewPassword}
          onSubmit={submit}
        />
      )}
    </AuthShell>
  )
}

async function submitNewPassword(currentPassword: string, newPassword: string): Promise<string | null> {
  const response = await fetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (response.ok) return null
  const payload = await readJsonRecord(response)
  return safeErrorMessage(payload, '修改密码失败，请检查输入')
}

function ChangePasswordLede({ email, mustChangePassword }: { email: string; mustChangePassword: boolean }) {
  return (
    <>
      当前账号：<strong data-testid="change-password-email">{email}</strong>
      {mustChangePassword ? '。首次登录必须修改初始密码后才能进入工作台。' : '。'}
    </>
  )
}

function PasswordUpdated() {
  return (
    <FormMessage kind="success" testId="change-password-success">
      <p>密码已更新，旧会话已失效，请使用新密码重新登录。</p>
      <a href="/login">重新登录</a>
    </FormMessage>
  )
}

function ChangePasswordFields({
  currentPassword,
  newPassword,
  error,
  busy,
  onCurrentChange,
  onNewChange,
  onSubmit,
}: {
  currentPassword: string
  newPassword: string
  error: string
  busy: boolean
  onCurrentChange: (value: string) => void
  onNewChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>
}) {
  return (
    <form
      className="os-form"
      onSubmit={(event) => {
        void onSubmit(event)
      }}
    >
      <TextField
        label="当前密码"
        testId="change-current-password"
        type="password"
        autoComplete="current-password"
        value={currentPassword}
        onChange={onCurrentChange}
        required
      />
      <TextField
        label="新密码"
        testId="change-new-password"
        type="password"
        autoComplete="new-password"
        value={newPassword}
        onChange={onNewChange}
        required
      />
      {error ? (
        <FormMessage kind="error" testId="change-password-error">
          {error}
        </FormMessage>
      ) : null}
      <ActionButton
        type="submit"
        variant="primary"
        fullWidth
        busy={busy}
        label="更新密码"
        busyLabel="正在更新…"
        testId="change-password-submit"
      />
    </form>
  )
}
