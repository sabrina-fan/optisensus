'use client'

import { ActionButton, FormMessage, TextField, usePendingActions } from '@optisensus/ui'
import { useState, type FormEvent } from 'react'
import { AuthShell } from '../../lib/auth-shell.tsx'
import { readJsonRecord, safeErrorMessage } from '../../lib/identity-client.ts'

export function ResetPasswordForm({ token }: { token: string }) {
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
        const response = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ token, newPassword }),
          cache: 'no-store',
          credentials: 'same-origin',
        })
        const payload = await readJsonRecord(response)
        if (!response.ok) {
          setError(safeErrorMessage(payload, '重置链接无效或已过期'))
          return
        }
        setNewPassword('')
        setSuccess(true)
      } catch {
        setError('业务服务暂不可用，请稍后重试')
      }
    })
  }

  return (
    <AuthShell
      eyebrow="IDENTITY · 一次性重置"
      title="重置密码"
      lede="重置链接仅在管理员审核通过后签发，短时有效且只能使用一次；重置后旧密码和旧会话立即失效。"
      testId="reset-password-page"
    >
      {success ? (
        <FormMessage kind="success" testId="reset-password-success">
          <p>密码已重置，请使用新密码重新登录。</p>
          <a href="/login">前往登录</a>
        </FormMessage>
      ) : (
        <ResetPasswordFields
          newPassword={newPassword}
          error={error}
          busy={busy}
          onNewChange={setNewPassword}
          onSubmit={submit}
        />
      )}
      {!success ? (
        <p className="os-auth-links">
          <a href="/login">返回登录</a>
        </p>
      ) : null}
    </AuthShell>
  )
}

function ResetPasswordFields({
  newPassword,
  error,
  busy,
  onNewChange,
  onSubmit,
}: {
  newPassword: string
  error: string
  busy: boolean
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
        label="新密码"
        testId="reset-new-password"
        type="password"
        autoComplete="new-password"
        value={newPassword}
        onChange={onNewChange}
        required
      />
      {error ? (
        <FormMessage kind="error" testId="reset-password-error">
          {error}
        </FormMessage>
      ) : null}
      <ActionButton
        type="submit"
        variant="primary"
        fullWidth
        busy={busy}
        label="重置密码"
        busyLabel="正在重置…"
        testId="reset-password-submit"
      />
    </form>
  )
}
