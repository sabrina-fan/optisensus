'use client'

import { useState, type FormEvent } from 'react'
import { AuthField, AuthShell, AuthSubmit, FormMessage, useAuthBusy } from '../../lib/auth-ui.tsx'

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<'idle' | 'accepted' | 'error'>('idle')
  const { busy, start, stop } = useAuthBusy()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!start()) return
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email }),
        cache: 'no-store',
        credentials: 'same-origin',
      })
      setStatus(response.status === 202 ? 'accepted' : 'error')
    } catch {
      setStatus('error')
    } finally {
      stop()
    }
  }

  return (
    <AuthShell
      eyebrow="IDENTITY · 密码重置"
      title="申请重置密码"
      lede="提交申请后需管理员审核；审核通过才会生成一次性短时重置链接，且不会在页面或日志中显示。"
      testId="forgot-password-page"
    >
      <form
        className="auth-form"
        onSubmit={(event) => {
          void submit(event)
        }}
      >
        <AuthField
          label="邮箱"
          testId="forgot-email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={setEmail}
        />
        <ForgotStatus status={status} />
        <AuthSubmit busy={busy} label="提交重置申请" busyLabel="正在提交…" testId="forgot-submit" />
      </form>
      <p className="auth-links">
        <a href="/login">返回登录</a>
      </p>
    </AuthShell>
  )
}

function ForgotStatus({ status }: { status: 'idle' | 'accepted' | 'error' }) {
  if (status === 'accepted') {
    return (
      <FormMessage kind="success" testId="forgot-status">
        如果该邮箱存在，申请已提交，请等待管理员审核。
      </FormMessage>
    )
  }
  if (status === 'error') {
    return (
      <FormMessage kind="error" testId="forgot-error">
        申请暂时无法提交，请稍后重试。
      </FormMessage>
    )
  }
  return null
}
