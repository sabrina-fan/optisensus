'use client'

import { CloseTask } from '../history/RecentTasks.tsx'
import { CyTaskRemoval } from '../CyTaskRemoval.tsx'
import type {
  CreationCatalog,
  CreationFreeMeta,
  CreationRun,
} from '../../../../../../lib/book-studio-creation-client.ts'
import type { JsonRecord } from '../../../../../../lib/identity-client.ts'
import { BillingCard, ModelSummary } from './StudioCreationBilling.tsx'
import { runModeSummary, sandboxEvidenceLines, statusLabelOf } from './studio-creation-model.ts'
import type { CreationBatchController, CreationFeedbackController } from './useStudioCreation.ts'
import type { CreationActionsController } from './useStudioCreationActions.ts'
import styles from './book-studio.module.css'
import statusStyles from './status.module.css'

type RunsProps = {
  runs: CreationRun[]
  catalog: CreationCatalog
  batch: CreationBatchController
  feedback: CreationFeedbackController
  canWrite: boolean
  actions: CreationActionsController
}

function recordOf(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined
}

function freeMetaOf(run: CreationRun): CreationFreeMeta {
  const render = recordOf(run.render) ?? {}
  const meta: CreationFreeMeta = {}
  if (run.model) meta.model = run.model
  if (run.billing) meta.billing = run.billing
  if (run.confirmation) meta.confirmation = run.confirmation
  if (recordOf(render.ast)) {
    meta.ast = recordOf(render.ast) as NonNullable<CreationFreeMeta['ast']>
  }
  if (recordOf(render.sandbox)) {
    meta.sandbox = recordOf(render.sandbox) as NonNullable<CreationFreeMeta['sandbox']>
  }
  return meta
}

function pendingConfirmationOf(run: CreationRun) {
  if (run.status !== 'awaiting-confirmation' || run.mode !== 'free') return null
  return run.confirmation
}

function PendingConfirmButton({
  checked,
  busy,
  canWrite,
  onConfirm,
}: {
  checked: boolean
  busy: boolean
  canWrite: boolean
  onConfirm: () => void
}) {
  const disabled = !canWrite || busy || !checked
  return (
    <button
      type="button"
      className="os-button os-button--primary"
      data-testid="creation-pending-confirm"
      disabled={disabled}
      onClick={onConfirm}
    >
      {busy ? '沙箱渲染中…' : '确认并执行渲染'}
    </button>
  )
}

function PendingConfirmation({
  run,
  checked,
  busy,
  canWrite,
  onCheck,
  onConfirm,
}: {
  run: CreationRun
  checked: boolean
  busy: boolean
  canWrite: boolean
  onCheck: (checked: boolean) => void
  onConfirm: () => void
}) {
  const confirmation = pendingConfirmationOf(run)
  if (confirmation === null) return null
  const modelName = run.model?.displayName ?? '未知模型'
  const confirmedAt = confirmation.confirmedAt ?? '未确认'
  return (
    <div
      className={styles.block}
      data-testid="creation-pending-confirmation"
      id={run.id}
      data-run-id={run.id}
    >
      <strong>待确认：{modelName} · 确认后才调用模型并渲染</strong>
      {run.model ? <ModelSummary model={run.model} testId="creation-pending-model" /> : null}
      <BillingCard billing={run.billing} testId="creation-pending-billing" />
      <p className={styles.hint} data-testid="creation-pending-meta">
        确认单 {confirmation.id} · 摘要 {confirmation.digest} · 确认时间 {confirmedAt}
      </p>
      <label className={styles.checkLine}>
        <input
          type="checkbox"
          data-testid="creation-pending-confirm-checkbox"
          checked={checked}
          disabled={busy || !canWrite}
          onChange={(event) => onCheck(event.target.checked)}
        />
        <span>我已核对所用模型与计费条件，确认执行本次自由创作</span>
      </label>
      <PendingConfirmButton checked={checked} busy={busy} canWrite={canWrite} onConfirm={onConfirm} />
    </div>
  )
}

function RunFailure({ run }: { run: CreationRun }) {
  if (run.status !== 'failed') return null
  const render = recordOf(run.render)
  const message = typeof render?.errorMessage === 'string' ? render.errorMessage : ''
  return (
    <p className={statusStyles.warning} data-testid="creation-run-failure">
      失败代码：{run.errorCode ?? '未知'}
      {message ? ` · ${message}` : ''}
    </p>
  )
}

function FreeEvidence({ run }: { run: CreationRun }) {
  if (run.mode !== 'free' || run.status === 'awaiting-confirmation') return null
  const lines = sandboxEvidenceLines(freeMetaOf(run))
  if (lines.length === 0) return null
  return (
    <div
      className={statusStyles.evidence}
      data-testid="creation-run-evidence"
      id={run.id}
      data-run-id={run.id}
    >
      {lines.map((line, index) => (
        <span key={index}>{line}</span>
      ))}
    </div>
  )
}

function RunLinks({ run }: { run: CreationRun }) {
  return (
    <p className={styles.hint} data-testid="creation-run-links">
      {run.sourceExportId ? `延续源 ${run.sourceExportId} · ` : ''}
      {run.draftExportId
        ? `成片 ${run.draftExportId}`
        : run.status === 'completed'
          ? '未记录成片'
          : '暂无成片'}
    </p>
  )
}

function runCardMetaOf(run: CreationRun) {
  const plan = recordOf(run.plan) ?? {}
  const reason = typeof plan.reason === 'string' ? plan.reason : ''
  const styleId = run.styleId ?? (typeof plan.styleId === 'string' ? plan.styleId : '')
  const layout = run.layoutOption ?? (typeof plan.layout === 'number' ? plan.layout : null)
  const seed = typeof plan.seed === 'string' ? plan.seed : ''
  return { reason, styleId, layout, seed }
}

function RunSummaryHint({ run }: { run: CreationRun }) {
  const meta = runCardMetaOf(run)
  return (
    <>
      <p className={styles.hint}>
        草稿 {run.draftId} · 风格 {meta.styleId || '-'} · 版式 {meta.layout ?? '-'} · 种子 {meta.seed || '-'}
        {run.batchId ? ` · 批次 ${run.batchId}` : ''}
      </p>
      {meta.reason ? <p className={styles.hint}>匹配原因：{meta.reason}</p> : null}
    </>
  )
}

type RunCardProps = {
  onRemove: () => Promise<void>
  run: CreationRun
  catalog: CreationCatalog
  checked: boolean
  busy: boolean
  canWrite: boolean
  onCheck: (checked: boolean) => void
  onConfirm: () => void
}
function RunCard({ onRemove, run, catalog, checked, busy, canWrite, onCheck, onConfirm }: RunCardProps) {
  return (
    <article
      className={`${styles.record} ${styles.runCard}`}
      data-testid="creation-run"
      id={run.id}
      data-run-id={run.id}
      data-mode={run.mode}
      data-status={run.status}
      data-kind={run.kind}
      data-batch-id={run.batchId ?? ''}
      data-batch-index={run.batchIndex ?? ''}
    >
      <div className={`${styles.cardHead} ${statusStyles.runHead}`}>
        <strong>
          {runModeSummary(run, catalog)} · {statusLabelOf(run.status)}
        </strong>
        <code>{run.id}</code>
      </div>
      <RunSummaryHint run={run} />
      <RunLinks run={run} />
      <RunFailure run={run} />
      <PendingConfirmation
        run={run}
        checked={checked}
        busy={busy}
        canWrite={canWrite}
        onCheck={onCheck}
        onConfirm={onConfirm}
      />
      <FreeEvidence run={run} />
      {canWrite && (
        <CloseTask
          disabled={busy}
          task={{ id: run.id, kind: 'book', updatedAt: run.updatedAt, version: run.version }}
        />
      )}
      {canWrite && (
        <CyTaskRemoval
          key={run.version}
          label={runModeSummary(run, catalog) + ' · #' + run.id.slice(-8)}
          disabled={busy}
          onRemove={onRemove}
        />
      )}
    </article>
  )
}

export function StudioCreationRuns(props: RunsProps) {
  const { runs, catalog, batch, feedback, canWrite, actions } = props
  const ordered = [...runs].reverse()
  return (
    <div className={`${statusStyles.creationRunList} ${styles.outputCard}`} data-testid="creation-runs">
      <div className={styles.blockHead}>
        <strong>创作记录</strong>
        <span data-testid="creation-runs-count">共 {ordered.length} 条</span>
      </div>
      {ordered.length === 0 ? (
        <p className={styles.note} data-testid="creation-no-runs">
          还没有创作记录。这里会显示单条与批量制作任务。
        </p>
      ) : (
        <div className={statusStyles.creationRunList}>
          {ordered.map((run) => (
            <RunCard
              key={run.id}
              run={run}
              catalog={catalog}
              checked={batch.checks[run.id] === true}
              busy={feedback.busy !== null}
              onRemove={() => actions.removeRun(run)}
              canWrite={canWrite}
              onCheck={(checked) => batch.setCheck(run.id, checked)}
              onConfirm={() => actions.confirmRun(run)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
