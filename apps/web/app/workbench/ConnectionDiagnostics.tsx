'use client'
import { useId, useRef, useState } from 'react'
import { requestProbe, type ProbeResult, type ProbeOutcome } from '../../lib/diagnostics-client.ts'
import styles from './home.module.css'
type ProbeState = 'idle' | 'loading' | 'ok' | 'error'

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
