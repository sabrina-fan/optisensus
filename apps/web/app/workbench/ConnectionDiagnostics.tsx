'use client'
import { useId, useRef, useState } from 'react'
import { asRecord, readJsonRecord, safeErrorMessage } from '../../lib/identity-client.ts'
import styles from './home.module.css'
type ProbeSubject = {
  issuer?: string
  audience?: string
  clientId?: string
  tenantId?: string
  ownerNamespace?: string
  scope?: string
}

type ProbeResult = {
  durationMs: number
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

function parseProbe(
  payload: Record<string, unknown> | undefined,
  durationMs: number,
): ProbeResult | undefined {
  const probe = asRecord(payload?.probe)
  if (payload?.status !== 'ok' || probe?.service !== 'platform-api') return undefined
  const subject = pickSubject(asRecord(probe.subject))
  return {
    durationMs,
    service: 'platform-api',
    ...(typeof payload.traceId === 'string' ? { traceId: payload.traceId } : {}),
    ...(typeof probe.jti === 'string' ? { jti: probe.jti } : {}),
    ...(subject ? { subject } : {}),
  }
}

type ProbeOutcome = { probe: ProbeResult; error?: never } | { probe?: never; error: string }

async function requestProbe(signal: AbortSignal): Promise<ProbeOutcome> {
  try {
    const start = performance.now()
    const response = await fetch('/api/workbench/admin/platform-probe', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
    })
    const payload = await readJsonRecord(response)
    if (response.status === 401) return { error: '登录已失效，请重新登录后再试。' }
    if (response.status === 403) return { error: '当前会话没有平台管理权限，请刷新页面核对账号。' }
    if (!response.ok) {
      return { error: safeErrorMessage(payload, '服务身份探针失败') }
    }
    const probe = parseProbe(payload, Math.round(performance.now() - start))
    return probe ? { probe } : { error: '服务身份探针响应异常' }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError')
      return { error: '诊断超时，请稍后重试。' }
    return { error: '业务服务暂不可用，请稍后重试' }
  }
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
    <>
      <p>
        <strong>中台连接正常，服务身份验证通过</strong> · 诊断耗时 {probe.durationMs} 毫秒
      </p>
      <dl className="meta compact">
        {rows.map(([label, value, testId]) => (
          <div key={testId}>
            <dt>{label}</dt>
            <dd data-testid={testId}>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

function useDiagnosis() {
  const active = useRef<AbortController | null>(null)
  const [result, setResult] = useState<ProbeOutcome | 'idle' | 'loading'>('idle')
  async function toggle(open: boolean) {
    active.current?.abort()
    if (!open) {
      setResult('idle')
      return
    }
    const request = new AbortController()
    active.current = request
    setResult('loading')
    const outcome = await requestProbe(request.signal)
    if (!request.signal.aborted) setResult(outcome)
  }
  const probeState: ProbeState = typeof result === 'string' ? result : result.probe ? 'ok' : 'error'
  return {
    toggle,
    probeState,
    probe: typeof result === 'object' ? result.probe : undefined,
    probeError: typeof result === 'object' ? result.error : undefined,
  }
}

export function ConnectionDiagnostics({ entry }: { entry: { id: string; protected: boolean } }) {
  const id = useId()
  const { toggle, probeState, probe, probeError } = useDiagnosis()
  return (
    <>
      <button
        type="button"
        data-testid="probe-button"
        className="os-button os-button--ghost"
        popoverTarget={id}
      >
        连接诊断
      </button>
      <div
        id={id}
        popover="auto"
        onBeforeToggle={(event) => {
          void toggle(event.newState === 'open')
        }}
        role="dialog"
        aria-label="连接诊断"
        className={styles.dialog}
      >
        <header>
          <h2>连接诊断</h2>
          <button
            type="button"
            className="os-button os-button--ghost"
            popoverTarget={id}
            popoverTargetAction="hide"
          >
            关闭
          </button>
        </header>
        <p hidden={probeState !== 'ok'} data-testid="workbench-entry">
          受保护入口 · {entry.id}
        </p>
        <div data-testid="probe-status" data-state={probeState} aria-live="polite">
          {probeState === 'loading' && '正在检查连接…'}
          {probeState === 'error' && (
            <p role="alert" data-testid="probe-error">
              {probeError}
            </p>
          )}
          {probe && <ProbeDetails probe={probe} />}
        </div>
      </div>
    </>
  )
}
