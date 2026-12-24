'use client'

import { useRouter } from 'next/navigation.js'
import { useState } from 'react'
import { asRecord, readJsonRecord, safeErrorMessage } from '../../lib/identity-client.ts'

type ProbeSubject = {
  issuer?: string
  audience?: string
  clientId?: string
  tenantId?: string
  ownerNamespace?: string
  scope?: string
}

type ProbeResult = {
  traceId?: string
  service?: string
  subject?: ProbeSubject
  jti?: string
}

type ProbeState = 'idle' | 'loading' | 'ok' | 'error'

const SUBJECT_KEYS = ['issuer', 'audience', 'clientId', 'tenantId', 'ownerNamespace', 'scope'] as const

function pickSubject(subject: Record<string, unknown> | undefined): ProbeSubject | undefined {
  if (!subject) return undefined
  const result: ProbeSubject = {}
  for (const key of SUBJECT_KEYS) {
    const value = subject[key]
    if (typeof value === 'string') result[key] = value
  }
  return result
}

function parseProbe(payload: Record<string, unknown> | undefined): ProbeResult | undefined {
  const probe = asRecord(payload?.probe)
  if (payload?.status !== 'ok' || probe?.service !== 'platform-api') return undefined
  const subject = pickSubject(asRecord(probe.subject))
  return {
    service: 'platform-api',
    ...(typeof payload.traceId === 'string' ? { traceId: payload.traceId } : {}),
    ...(typeof probe.jti === 'string' ? { jti: probe.jti } : {}),
    ...(subject ? { subject } : {}),
  }
}

type ProbeOutcome = { probe: ProbeResult; error?: never } | { probe?: never; error: string }

async function requestProbe(): Promise<ProbeOutcome> {
  try {
    const response = await fetch('/api/workbench/platform-probe', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
    })
    const payload = await readJsonRecord(response)
    if (!response.ok) {
      return { error: safeErrorMessage(payload, '服务身份探针失败') }
    }
    const probe = parseProbe(payload)
    return probe ? { probe } : { error: '服务身份探针响应异常' }
  } catch {
    return { error: '业务服务暂不可用，请稍后重试' }
  }
}

export function WorkbenchView({
  user,
  entry,
}: {
  user: { id: string; name: string; email: string }
  entry: { id: string; protected: boolean }
}) {
  const router = useRouter()
  const [probeState, setProbeState] = useState<ProbeState>('idle')
  const [probe, setProbe] = useState<ProbeResult | undefined>()
  const [probeError, setProbeError] = useState('')
  const [busy, setBusy] = useState(false)

  async function runProbe() {
    setProbeState('loading')
    setProbeError('')
    setProbe(undefined)
    const outcome = await requestProbe()
    if (outcome.probe) {
      setProbe(outcome.probe)
      setProbeState('ok')
      return
    }
    setProbeError(outcome.error)
    setProbeState('error')
  }

  async function signOut() {
    setBusy(true)
    try {
      await fetch('/api/auth/sign-out', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      })
    } finally {
      setBusy(false)
      router.replace('/login')
    }
  }

  return (
    <main className="shell">
      <section className="card workbench-card" data-testid="workbench-page">
        <WorkbenchHeader busy={busy} onSignOut={signOut} />
        <WorkbenchMeta user={user} entry={entry} />
        <ProbePanel state={probeState} probe={probe} error={probeError} onRun={runProbe} />
      </section>
    </main>
  )
}

function WorkbenchHeader({ busy, onSignOut }: { busy: boolean; onSignOut: () => Promise<void> }) {
  return (
    <div className="head">
      <div>
        <p className="eyebrow">WORKBENCH · 受保护入口</p>
        <h1>工作台</h1>
        <p className="lede">仅完成首次改密且持有有效会话的合成账号可进入。</p>
      </div>
      <button
        className="ghost"
        type="button"
        onClick={() => {
          void onSignOut()
        }}
        disabled={busy}
        data-testid="sign-out-button"
      >
        退出登录
      </button>
    </div>
  )
}

function WorkbenchMeta({
  user,
  entry,
}: {
  user: { id: string; name: string; email: string }
  entry: { id: string; protected: boolean }
}) {
  return (
    <dl className="meta">
      <div>
        <dt>当前用户</dt>
        <dd data-testid="workbench-user">
          {user.name}（{user.email}）
        </dd>
      </div>
      <div>
        <dt>受保护入口</dt>
        <dd data-testid="workbench-entry">
          {entry.id} · protected={String(entry.protected)}
        </dd>
      </div>
    </dl>
  )
}

function ProbeDetails({ probe }: { probe: ProbeResult }) {
  const rows: [string, string | undefined, string][] = [
    ['中台服务', probe.service, 'probe-service'],
    ['jti', probe.jti, 'probe-jti'],
    ['签发方', probe.subject?.issuer, 'probe-issuer'],
    ['受众', probe.subject?.audience, 'probe-audience'],
    ['客户端', probe.subject?.clientId, 'probe-client-id'],
    ['租户', probe.subject?.tenantId, 'probe-tenant-id'],
    ['命名空间', probe.subject?.ownerNamespace, 'probe-owner-namespace'],
    ['Scope', probe.subject?.scope, 'probe-scope'],
  ]
  return (
    <dl className="meta compact">
      {rows.map(([label, value, testId]) => (
        <div key={testId}>
          <dt>{label}</dt>
          <dd data-testid={testId}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ProbePanel({
  state,
  probe,
  error,
  onRun,
}: {
  state: ProbeState
  probe: ProbeResult | undefined
  error: string
  onRun: () => Promise<void>
}) {
  return (
    <div className="probe-panel">
      <div className="probe-head">
        <div>
          <h2>测试服务身份探针</h2>
          <p className="lede">业务后端使用仅存于后端的 EdDSA 私钥签发短时令牌，中台只验公钥。</p>
        </div>
        <button
          className="retry"
          type="button"
          onClick={() => {
            void onRun()
          }}
          disabled={state === 'loading'}
          data-testid="probe-button"
        >
          {state === 'loading' ? '正在探测…' : '运行服务身份探针'}
        </button>
      </div>
      <div className="probe-result" data-testid="probe-status" data-state={state}>
        {state === 'idle' ? <p>尚未运行探针。</p> : null}
        {state === 'loading' ? <p>正在请求中台受保护探针…</p> : null}
        {state === 'error' ? (
          <p className="form-error" role="alert" data-testid="probe-error">
            {error}
          </p>
        ) : null}
        {state === 'ok' && probe ? <ProbeDetails probe={probe} /> : null}
      </div>
    </div>
  )
}
