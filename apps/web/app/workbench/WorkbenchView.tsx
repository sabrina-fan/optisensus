'use client'

import { ActionButton, StateView } from '@optisensus/ui'
import { useState } from 'react'
import { asRecord, readJsonRecord, safeErrorMessage } from '../../lib/identity-client.ts'
import { buildShellNavigation, overviewNavigationKey } from '../../lib/shell-navigation.ts'
import {
  isManagerRole,
  permissionLabel,
  ROLE_LABELS,
  type WorkbenchEntry,
  type WorkspaceEntry,
} from '../../lib/workbench-model.ts'
import { WorkbenchShell } from './WorkbenchShell.tsx'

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
  workspaces,
}: {
  user: { id: string; name: string; email: string; platformAdmin: boolean }
  entry: { id: string; protected: boolean }
  workspaces: WorkspaceEntry[]
}) {
  const [probeState, setProbeState] = useState<ProbeState>('idle')
  const [probe, setProbe] = useState<ProbeResult | undefined>()
  const [probeError, setProbeError] = useState('')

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

  const navigation = buildShellNavigation(workspaces)

  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={overviewNavigationKey()}
      user={{ name: user.name, email: user.email }}
    >
      <section className="os-card workbench-card" data-testid="workbench-page">
        <div className="head">
          <div>
            <p className="eyebrow">WORKBENCH · 受保护入口</p>
            <h1>工作台</h1>
            <p className="lede">仅完成首次改密且持有有效会话的合成账号可进入。</p>
          </div>
          {user.platformAdmin ? (
            <a className="os-button os-button--ghost" href="/admin/bundles">
              资料发布
            </a>
          ) : null}
        </div>
        <WorkbenchMeta user={user} entry={entry} />
        <WorkspaceDirectory workspaces={workspaces} />
        <ProbePanel state={probeState} probe={probe} error={probeError} onRun={runProbe} />
      </section>
    </WorkbenchShell>
  )
}

function WorkbenchMeta({
  user,
  entry,
}: {
  user: { id: string; name: string; email: string; platformAdmin: boolean }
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
        <ActionButton
          variant="primary"
          label="运行服务身份探针"
          busyLabel="正在探测…"
          busy={state === 'loading'}
          testId="probe-button"
          onClick={() => {
            void onRun()
          }}
        />
      </div>
      <div className="probe-result" data-testid="probe-status" data-state={state}>
        {state === 'idle' ? <p>尚未运行探针。</p> : null}
        {state === 'loading' ? <p>正在请求中台受保护探针…</p> : null}
        {state === 'error' ? (
          <p
            className="os-form-message os-form-message--error form-error"
            role="alert"
            data-testid="probe-error"
          >
            {error}
          </p>
        ) : null}
        {state === 'ok' && probe ? <ProbeDetails probe={probe} /> : null}
      </div>
    </div>
  )
}

function WorkspaceDirectory({ workspaces }: { workspaces: WorkspaceEntry[] }) {
  return (
    <section className="workspace-section" data-testid="workspace-list">
      <div className="section-head">
        <div>
          <h2>我的工作空间</h2>
          <p className="lede">仅展示当前账号已加入的空间、已开通的工作台及所属项目。</p>
        </div>
        <span className="count-badge" data-testid="workspace-count">
          {workspaces.length} 个空间
        </span>
      </div>
      {workspaces.length === 0 ? (
        <StateView
          kind="empty"
          compact
          headingLevel={2}
          testId="workspace-empty"
          title="尚未加入任何工作空间"
          description="请联系空间所有者邀请你加入。"
          className="workspace-empty-state"
        />
      ) : (
        <div className="workspace-grid">
          {workspaces.map((workspace) => (
            <WorkspaceCard key={workspace.id} workspace={workspace} />
          ))}
        </div>
      )}
    </section>
  )
}

function WorkspaceCard({ workspace }: { workspace: WorkspaceEntry }) {
  return (
    <article
      className="workspace-card"
      data-testid="workspace-item"
      data-workspace-id={workspace.id}
      data-role={workspace.role}
    >
      <header className="workspace-head">
        <div>
          <p className="eyebrow">WORKSPACE</p>
          <h3 data-testid="workspace-name">{workspace.name}</h3>
        </div>
        <div className="workspace-head-actions">
          {isManagerRole(workspace.role) ? (
            <a
              className="os-button os-button--ghost os-button--small"
              href={`/workbench/admin?workspaceId=${encodeURIComponent(workspace.id)}`}
              data-testid="workspace-admin-link"
            >
              管理后台
            </a>
          ) : null}
          <span className="role-badge" data-testid="workspace-role" data-role={workspace.role}>
            {ROLE_LABELS[workspace.role]}
          </span>
        </div>
      </header>
      {workspace.workbenches.length === 0 ? (
        <StateView
          kind="empty"
          compact
          headingLevel={3}
          testId="workbench-empty"
          title="尚未开通任何工作台"
          description="空间所有者开通后，入口会出现在这里。"
          className="workspace-empty-state"
        />
      ) : (
        <div className="workbench-links">
          {workspace.workbenches.map((entry) => (
            <WorkbenchLinkCard key={entry.workbench} workspaceId={workspace.id} entry={entry} />
          ))}
        </div>
      )}
    </article>
  )
}

function WorkbenchLinkCard({ workspaceId, entry }: { workspaceId: string; entry: WorkbenchEntry }) {
  return (
    <a
      className="workbench-link"
      data-testid="workbench-link"
      data-workbench={entry.workbench}
      data-workspace-id={workspaceId}
      href={`/workbench/${entry.workbench}?workspaceId=${encodeURIComponent(workspaceId)}`}
    >
      <div className="workbench-link-head">
        <strong data-testid="workbench-link-label">{entry.label}</strong>
        <span
          className="permission-badge"
          data-testid="workbench-permission"
          data-can-write={String(entry.canWrite)}
        >
          {permissionLabel(entry.canWrite)}
        </span>
      </div>
      <span className="workbench-code">{entry.workbench}</span>
      <ul className="project-list" data-testid="project-list">
        {entry.projects.length === 0 ? (
          <li className="project-empty" data-testid="project-empty">
            暂无项目
          </li>
        ) : (
          entry.projects.map((project) => (
            <li
              key={project.id}
              data-testid="project-item"
              data-project-id={project.id}
              data-can-write={String(project.canWrite)}
            >
              {project.name}
            </li>
          ))
        )}
      </ul>
    </a>
  )
}
