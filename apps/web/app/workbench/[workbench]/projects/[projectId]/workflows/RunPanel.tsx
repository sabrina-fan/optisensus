'use client'

import { useEffect, useRef } from 'react'
import { ActionButton } from '@optisensus/ui'
import type { WorkflowRun, WorkflowStep } from '../../../../../../lib/workflow-types.ts'
import styles from './RunPanel.module.css'
import { StepCard } from './StepCard.tsx'
import stepStyles from './StepCard.module.css'
import { WorkflowStatusPill } from './WorkflowStatusPill.tsx'
import { progressItems, runStatusLabel, timeText } from './workflow-format.ts'
import sharedStyles from './workflows.module.css'

function recoveryHint(steps: WorkflowStep[], meterOnly: boolean) {
  const codes = new Set(
    steps
      .filter((step) => step.status === 'failed')
      .map(({ error }) => (error && typeof error === 'object' && 'code' in error ? error.code : null)),
  )
  if (
    meterOnly &&
    ['BUDGET_ACCOUNT_MISSING', 'PRICING_RULE_MISSING', 'BUDGET_EXCEEDED'].some((code) => codes.has(code))
  )
    return '费用待核。核对原任务后，可点击「仅恢复未完成步骤」。'
  if (codes.has('BUDGET_ACCOUNT_MISSING'))
    return '请先由工作台管理员为运行人配置预算账户并核对任务定价，再点击「仅恢复未完成步骤」。'
  if (codes.has('PRICING_RULE_MISSING')) return '请先由工作台管理员配置任务定价，再点击「仅恢复未完成步骤」。'
  if (codes.has('BUDGET_EXCEEDED'))
    return '请由工作台管理员核对可用额度。预算充足后，点击「仅恢复未完成步骤」。'
  if (codes.has('WORKFLOW_CONFIRM_REJECTED'))
    return '恢复后将重新等待审批。已完成的步骤会保留，下游任务暂不执行。'
  return '请先核对失败原因。恢复时只重试失败步骤及尚未完成的下游步骤。'
}

function isMeterOnlyRun(run: WorkflowRun) {
  return run.meterOnly === true && (run.workbench === 'ic' || run.workbench === 'cy')
}

function RunBanners({ run }: { run: WorkflowRun }) {
  const meterOnly = isMeterOnlyRun(run)
  const fee = meterOnly ? '费用待核，按实际用量记账。' : ''
  if (run.status === 'failed') {
    return (
      <div
        className={`${styles.failureBanner} ${sharedStyles.reveal}`}
        data-testid="workflow-failure-banner"
        role="status"
      >
        <strong>
          下一步 · 检查「{run.steps.find((step) => step.status === 'failed')?.title ?? '失败步骤'}」
        </strong>
        <span>{recoveryHint(run.steps, meterOnly)}</span>
      </div>
    )
  }
  if (run.status === 'succeeded') {
    return (
      <div
        className={`${styles.successBanner} ${sharedStyles.reveal}`}
        data-testid="workflow-success-banner"
        role="status"
      >
        <strong>运行已完成</strong>
        <span>
          全部 {run.progress.total} 个步骤成功，完成于 {timeText(run.completedAt)}。{fee}
        </span>
      </div>
    )
  }
  if (run.status === 'waiting_confirmation') {
    return (
      <div
        className={`${styles.gateBanner} ${sharedStyles.reveal}`}
        data-testid="workflow-gate-banner"
        role="status"
      >
        <strong>
          下一步 · {run.steps.find((step) => step.status === 'waiting_confirmation')?.title ?? '等待人工确认'}
        </strong>
        <span>{fee}批准后继续执行。退回将停止本次运行，恢复后可重新审批。</span>
      </div>
    )
  }
  return (
    <div
      className={`${styles.waitingBanner} ${sharedStyles.reveal}`}
      data-testid="workflow-waiting-banner"
      role="status"
    >
      <strong>下一步 · 等待任务完成</strong>
      <span>任务完成后，点击「刷新推进」查看结果并启动下一步。{fee}</span>
    </div>
  )
}

function RunProgress({ run }: { run: WorkflowRun }) {
  return (
    <div className={styles.progress} data-testid="workflow-progress">
      <progress aria-label="已完成步骤" max={run.progress.total} value={run.progress.succeeded} />
      {progressItems(run.progress)
        .filter((item) => item.value > 0 || item.key === 'succeeded')
        .map((item) => (
          <span key={item.key} className={styles.progressChip} data-kind={item.key}>
            {item.label}{' '}
            <strong>
              {item.value}
              {item.key === 'succeeded' ? ` / ${run.progress.total}` : ''}
            </strong>
          </span>
        ))}
    </div>
  )
}

function RunToolbar({
  run,
  canWrite,
  busy,
  onRefresh,
  onResume,
}: {
  run: WorkflowRun
  canWrite: boolean
  busy: string | null
  onRefresh: () => void
  onResume: () => void
}) {
  const locked = !canWrite || busy !== null
  const gate = run.steps.find((step) => step.status === 'waiting_confirmation')
  return (
    <div className={styles.toolbar}>
      {gate && (
        <a
          className="os-button os-button--secondary"
          href={'#workflow-step-' + encodeURIComponent(gate.stepId)}
        >
          查看待确认步骤
        </a>
      )}
      <ActionButton
        label="刷新推进"
        testId="workflow-refresh-run"
        variant="secondary"
        busy={busy === 'refresh'}
        disabled={locked || run.status === 'succeeded'}
        onClick={onRefresh}
      />
      {run.status === 'failed' ? (
        <ActionButton
          label="仅恢复未完成步骤"
          testId="workflow-resume-run"
          busy={busy === 'resume'}
          disabled={locked}
          onClick={onResume}
        />
      ) : null}
      {!canWrite ? (
        <span className={sharedStyles.readonlyInline}>只读成员不可推进、恢复或审批运行</span>
      ) : null}
    </div>
  )
}

function RunHeader({ run }: { run: WorkflowRun }) {
  return (
    <div className={sharedStyles.panelHead}>
      <div>
        <h2>{run.name}</h2>
        <div className={styles.runIdLine}>
          <span>当前运行 · 定义 v{run.workflowVersion}</span>
          <span>创建于 {timeText(run.createdAt)}</span>
          <details key={run.runId}>
            <summary>运行编号 · #{run.runId.slice(-8)}</summary>
            <input
              aria-label="完整运行编号"
              readOnly
              value={run.runId}
              onFocus={(e) => e.currentTarget.select()}
            />
          </details>
        </div>
      </div>
      <WorkflowStatusPill
        status={run.status}
        label={runStatusLabel(run.status)}
        testId="workflow-run-status"
      />
    </div>
  )
}

export function RunSteps({
  steps,
  canWrite,
  busy,
  onDecide,
}: {
  steps: WorkflowStep[]
  canWrite: boolean
  busy: string | null
  onDecide: (step: WorkflowStep, decision: 'approve' | 'reject') => void
}) {
  const names = new Map(steps.map((step) => [step.stepId, step.title]))
  return (
    <ol className={stepStyles.steps} data-testid="workflow-steps">
      {steps.map((step) => (
        <StepCard
          key={step.stepId}
          step={step}
          dependencies={step.dependsOn.map((id) => names.get(id) ?? id).join('、')}
          canWrite={canWrite}
          busy={busy}
          onDecide={(decision) => {
            onDecide(step, decision)
          }}
        />
      ))}
    </ol>
  )
}

function EmptyRun({ canCreate, canWrite }: { canCreate: boolean; canWrite: boolean }) {
  return (
    <section id="workflow-current" tabIndex={-1} className={styles.empty} data-testid="workflow-run-empty">
      <h2>当前运行</h2>
      <p className={sharedStyles.panelNote}>
        还没有运行记录。
        {!canWrite
          ? '工作流启动后，可在这里查看进度。'
          : canCreate
            ? '选择「新建样例并运行」开始第一步。'
            : '选择已发布的工作流，填写本次运行参数。'}
      </p>
    </section>
  )
}

export function RunPanel({
  canCreate,
  run,
  canWrite,
  busy,
  onRefresh,
  onResume,
}: {
  canCreate: boolean
  run: WorkflowRun | null
  canWrite: boolean
  busy: string | null
  onRefresh: () => void
  onResume: () => void
}) {
  const panel = useRef<HTMLElement>(null)
  const previous = useRef(run)
  useEffect(() => {
    if (run && previous.current !== run) {
      panel.current?.focus({ preventScroll: true })
      panel.current?.scrollIntoView({ block: 'start' })
    }
    previous.current = run
  }, [run])
  if (!run) return <EmptyRun canCreate={canCreate} canWrite={canWrite} />
  return (
    <section
      className={sharedStyles.panel}
      id="workflow-current"
      ref={panel}
      tabIndex={-1}
      aria-label="当前运行"
      data-testid="workflow-run"
      data-run-id={run.runId}
      data-workflow-id={run.workflowId}
      data-status={run.status}
    >
      <RunHeader run={run} />
      <RunBanners run={run} />
      <RunProgress run={run} />
      <RunToolbar run={run} canWrite={canWrite} busy={busy} onRefresh={onRefresh} onResume={onResume} />
    </section>
  )
}
