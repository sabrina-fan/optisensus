'use client'

import { useEffect, useState, useTransition } from 'react'
import { reviewReset } from './reset-review.ts'

function ResetLink({ link, expiresAt }: { link: string; expiresAt: string }) {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    const close = () => setHidden(true)
    const timer = setTimeout(close, Math.max(0, Date.parse(expiresAt) - Date.now()))
    window.addEventListener('pagehide', close)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', close)
    }
  }, [expiresAt])
  if (hidden) return <span role="status">已批准，链接已隐藏。</span>
  return (
    <div>
      <p role="status">已批准。仅将链接私下发给本人，刷新后无法再次查看。</p>
      <label>
        一次性重置链接
        <input readOnly value={link} onFocus={(event) => event.target.select()} />
      </label>
      <p>有效至 {new Date(expiresAt).toLocaleString('zh-CN')}</p>
      <button type="button" className="os-button os-button--secondary" onClick={() => setHidden(true)}>
        隐藏链接
      </button>
    </div>
  )
}

export function ResetDecision({ id, email }: { id: string; email: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof reviewReset>>>()
  const [busy, start] = useTransition()
  function review(decision: 'approve' | 'reject') {
    const label = decision === 'approve' ? '批准' : '拒绝'
    if (!window.confirm('确认' + label + ' ' + email + ' 的密码重置申请？')) return
    start(async () => {
      try {
        setResult(await reviewReset(id, decision))
      } catch {
        setResult({ error: '未能确认审核结果，请刷新列表核对。' })
      }
    })
  }
  if (result && 'error' in result) return <span role="alert">{result.error}</span>
  if (result?.rejected) return <span role="status">已拒绝</span>
  if (result?.link) return <ResetLink link={result.link} expiresAt={result.expiresAt} />
  return (
    <div role="group" aria-label={email + ' 的重置申请'}>
      <button
        type="button"
        className="os-button os-button--secondary"
        disabled={busy}
        onClick={() => review('reject')}
      >
        拒绝
      </button>{' '}
      <button type="button" className="os-button" disabled={busy} onClick={() => review('approve')}>
        批准
      </button>
    </div>
  )
}
