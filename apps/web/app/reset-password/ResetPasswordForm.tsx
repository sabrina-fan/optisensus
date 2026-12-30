'use client'

import { ActionButton, FormMessage, usePasswordPair, usePendingActions } from '@optisensus/ui'
import { useState, type FormEvent } from 'react'
import { AuthShell } from '../../lib/auth-shell.tsx'
import { readJsonRecord, safeErrorMessage } from '../../lib/identity-client.ts'

export function ResetPasswordForm({ token }: { token: string }) {
  const pair = usePasswordPair('reset-new-password')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const { pending, run } = usePendingActions()
  const busy = pending.size > 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!pair.matches) return
    const newPassword = pair.password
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
        pair.clear()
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
        <ResetPasswordFields pair={pair} error={error} busy={busy} onSubmit={submit} />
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
  pair,
  error,
  busy,
  onSubmit,
}: {
  pair: ReturnType<typeof usePasswordPair>
  error: string
  busy: boolean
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
      {pair.fields}
      {error ? (
        <FormMessage kind="error" testId="reset-password-error">
          {error}
        </FormMessage>
      ) : null}
      <ActionButton
        type="submit"
        disabled={!pair.matches}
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
