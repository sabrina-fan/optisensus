'use client'

import type { DepthJob } from '../../lib/depth-types.ts'
import type {
  CanvasDepthTarget,
  DepthFormDraft,
  DepthStatusLine,
  ResolvedDepthTarget,
} from './depth-job-model.ts'
import { jobLabelOf, missingTargetReason } from './depth-panel-state.ts'
import { DepthJobDetail } from './DepthJobDetail.tsx'
import { useState } from 'react'
import { DepthCalibration } from './DepthCalibration.tsx'
import kit from './DepthCalibration.module.css'
import { DepthJobForm } from './depth-job-form.tsx'
import styles from './DepthJobPanel.module.css'

type SourceTarget = Extract<CanvasDepthTarget, { trigger: 'canvas' }>
type RemakeTarget = Extract<CanvasDepthTarget, { trigger: 'remake' }>

function RemakeSourceSummary(props: { target: RemakeTarget; resolved: ResolvedDepthTarget | null }) {
  const { target, resolved } = props
  const assetId = resolved?.assetId ?? ''
  const versionId = resolved?.versionId ?? ''
  return (
    <dl className={styles.targetGrid}>
      <div>
        <dt>参考片</dt>
        <dd data-testid="depth-target-reference">{target.referenceId}</dd>
      </div>
      <div>
        <dt>素材</dt>
        <dd className={styles.mono} data-testid="depth-target-asset">
          {assetId}
        </dd>
      </div>
      <div>
        <dt>版本</dt>
        <dd className={styles.mono} data-testid="depth-target-version">
          {versionId}
        </dd>
      </div>
    </dl>
  )
}

function CanvasSourceSummary(props: { target: SourceTarget; resolved: ResolvedDepthTarget | null }) {
  const { target, resolved } = props
  const assetId = resolved?.assetId ?? ''
  const versionId = resolved?.versionId ?? ''
  const sourceNodeId = resolved?.trigger === 'canvas' ? resolved.sourceNodeId : undefined
  const source = target.sources.find((item) => item.nodeId === sourceNodeId)
  return (
    <dl className={styles.targetGrid}>
      <div>
        <dt>画布</dt>
        <dd className={styles.mono} data-testid="depth-target-canvas">
          {target.canvasId} · 基线版本 v{target.expectedVersion}
        </dd>
      </div>
      <div>
        <dt>来源节点</dt>
        <dd className={styles.mono} data-testid="depth-target-source-node">
          {source ? `${source.nodeId} · ${source.title}` : '—'}
        </dd>
      </div>
      <div>
        <dt>素材</dt>
        <dd className={styles.mono} data-testid="depth-target-asset">
          {assetId}
        </dd>
      </div>
      <div>
        <dt>版本</dt>
        <dd className={styles.mono} data-testid="depth-target-version">
          {versionId}
        </dd>
      </div>
    </dl>
  )
}

function SourceSummary(props: { target: CanvasDepthTarget; resolved: ResolvedDepthTarget | null }) {
  if (props.target.trigger === 'remake') {
    return <RemakeSourceSummary target={props.target} resolved={props.resolved} />
  }
  return <CanvasSourceSummary target={props.target} resolved={props.resolved} />
}

function SourceSelect(props: {
  target: SourceTarget
  value: string
  disabled: boolean
  onChange: (nodeId: string) => void
}) {
  const { target, value, disabled, onChange } = props
  if (target.sources.length === 0) return null
  return (
    <label className={styles.sourceField} htmlFor="depth-source-select">
      来源视频节点
      <select
        id="depth-source-select"
        className={styles.select}
        data-testid="depth-source-select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      >
        {target.sources.map((source) => (
          <option key={source.nodeId} value={source.nodeId}>
            {source.title}
            {target.sources.some((item) => item.title === source.title && item.nodeId !== source.nodeId)
              ? ' · ' + source.nodeId.slice(-8)
              : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

function JobListItem(props: { job: DepthJob; selected: boolean; onSelect: (jobId: string) => void }) {
  const { job, selected } = props
  const className = selected ? `${styles.jobItem} ${styles.jobItemActive}` : styles.jobItem
  return (
    <li>
      <button
        type="button"
        className={className}
        data-testid="depth-job-item"
        data-job-id={job.id}
        data-status={job.status}
        data-trigger={job.trigger}
        data-profile-key={job.profileKey}
        data-selected={String(selected)}
        aria-pressed={selected}
        onClick={() => props.onSelect(job.id)}
      >
        <span className={styles.jobTitle}>
          {job.profileKey} · {jobLabelOf(job)}
        </span>
        <span className={styles.jobMeta}>
          {job.trigger === 'canvas' ? '画布' : '复刻'} · {job.frameCount} 帧 · {job.frameIntervalMs} 毫秒 ·{' '}
          {new Date(job.createdAt).toLocaleString('zh-CN')}
        </span>
      </button>
    </li>
  )
}

export function JobList(props: {
  jobs: readonly DepthJob[]
  selectedJobId: string | null
  loading: boolean
  error: string | null
  busy: boolean
  onSelect: (jobId: string) => void
  onRefresh: () => void
}) {
  return (
    <section className={styles.listBox} data-testid="depth-job-list">
      <div className={styles.listHeader}>
        <h4>深度任务记录</h4>
        <button
          type="button"
          className={styles.button}
          data-testid="depth-refresh-button"
          onClick={props.onRefresh}
          disabled={props.busy}
        >
          {props.busy ? '正在刷新…' : '刷新列表'}
        </button>
      </div>
      {props.loading ? (
        <p className={styles.muted} data-testid="depth-list-loading">
          正在加载深度任务…
        </p>
      ) : null}
      {props.error ? (
        <p className={styles.errorText} role="alert" data-testid="depth-list-error">
          {props.error}
        </p>
      ) : null}
      {!props.loading && !props.error && props.jobs.length === 0 ? (
        <p className={styles.empty} data-testid="depth-no-jobs">
          当前项目暂无深度任务。
        </p>
      ) : null}
      {props.jobs.length > 0 ? (
        <ul className={styles.jobList}>
          {props.jobs.map((job) => (
            <JobListItem
              key={job.id}
              job={job}
              selected={job.id === props.selectedJobId}
              onSelect={props.onSelect}
            />
          ))}
        </ul>
      ) : null}
    </section>
  )
}

export function ActionRow(props: {
  canWrite: boolean
  busy: boolean
  selectedJob: DepthJob | null
  onReconcile: () => void
  onCancel: () => void
}) {
  const { canWrite, busy, selectedJob } = props
  if (!selectedJob && canWrite) return null
  const pending = selectedJob?.status === 'pending'
  return (
    <div className={styles.actionRow}>
      <button
        type="button"
        className={styles.button}
        data-testid="depth-reconcile-button"
        onClick={props.onReconcile}
        disabled={!canWrite || busy || !pending}
      >
        刷新任务状态
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="depth-cancel-button"
        onClick={props.onCancel}
        disabled={!canWrite || busy || !pending}
      >
        取消任务
      </button>
      {!canWrite ? (
        <span className={styles.warning} data-testid="depth-readonly-hint">
          当前角色只读，不能提交、取消或对账。
        </span>
      ) : null}
    </div>
  )
}

export function PanelHeader(props: { heading: string; hint: string }) {
  return (
    <>
      <div className={styles.panelHeader}>
        <h3>{props.heading}</h3>
      </div>
      <p className={styles.hint}>{props.hint}</p>
    </>
  )
}

type TargetProps = {
  scope: string
  workspaceId: string
  workbench: string
  target: CanvasDepthTarget
  resolved: ResolvedDepthTarget | null
  draft: DepthFormDraft
  selectedSourceNodeId: string
  canWrite: boolean
  busy: boolean
  submitting: boolean
  projectId: string
  onPatch: (patch: Partial<DepthFormDraft>) => void
  onSourceChange: (nodeId: string) => void
  onSubmit: (draft?: DepthFormDraft) => void
}
export function TargetInputs(props: TargetProps) {
  const { target, resolved, canWrite, busy, projectId } = props
  const formDisabled = !canWrite || busy || projectId.length === 0
  return (
    <>
      {target.trigger === 'canvas' ? (
        <SourceSelect
          target={target}
          value={props.selectedSourceNodeId}
          disabled={!canWrite || busy}
          onChange={props.onSourceChange}
        />
      ) : (
        <p className={styles.sourceField}>
          参考片 <strong data-testid="depth-target-source-label">{target.sourceLabel}</strong>
        </p>
      )}
      <details className={styles.diagnostics} data-testid="depth-target-summary">
        <summary>来源与版本详情</summary>
        <p>项目 {projectId || '未选择'} · 统一轨迹实现 · MP-005-D</p>
        <SourceSummary target={target} resolved={resolved} />
      </details>
      <DepthMode key={props.scope} {...props} formDisabled={formDisabled} />
    </>
  )
}

export function StatusLine(props: { status: DepthStatusLine }) {
  const { status } = props
  return (
    <p
      className={styles.status}
      data-testid="depth-action-status"
      data-state={status.state}
      data-code={status.code ?? ''}
      data-job-id={status.jobId ?? ''}
      role={status.state === 'error' ? 'alert' : undefined}
      aria-live="polite"
    >
      {status.state === 'success' ? '深度处理完成，可查看视频和轨迹。' : status.message}
    </p>
  )
}

export function DetailSlot(props: {
  workspaceId: string
  workbench: string
  projectId: string
  job: DepthJob | null
  children?: React.ReactNode
}) {
  if (!props.job) {
    return (
      <p className={styles.muted} data-testid="depth-no-selected">
        提交或选择任务后可查看结果。
      </p>
    )
  }
  return (
    <DepthJobDetail
      workspaceId={props.workspaceId}
      workbench={props.workbench}
      projectId={props.projectId}
      job={props.job}
    >
      {props.children}
    </DepthJobDetail>
  )
}

function DepthMode(props: TargetProps & { formDisabled: boolean }) {
  const { target, resolved, draft, formDisabled, projectId, workspaceId } = props
  const [guided, setGuided] = useState(false)
  return (
    <>
      <div className={kit.switches}>
        <button type="button" disabled={props.busy} aria-pressed={!guided} onClick={() => setGuided(false)}>
          原参数 · 高级
        </button>
        <button
          type="button"
          disabled={formDisabled || !resolved || props.workbench !== 'ic'}
          aria-pressed={guided}
          onClick={() => setGuided(true)}
        >
          MediaKit 逐帧校准
        </button>
      </div>
      {guided && resolved ? (
        <DepthCalibration
          source={{ workspaceId, projectId, assetId: resolved.assetId, versionId: resolved.versionId }}
          trigger={target.trigger}
          disabled={formDisabled}
          onSubmit={props.onSubmit}
        />
      ) : (
        <DepthJobForm
          trigger={target.trigger}
          draft={draft}
          onPatch={props.onPatch}
          onSubmit={props.onSubmit}
          disabled={formDisabled}
          submitting={props.submitting}
          targetReady={resolved !== null && projectId.length > 0}
          targetReason={projectId.length === 0 ? '请先选择项目' : missingTargetReason(target)}
        />
      )}
    </>
  )
}
