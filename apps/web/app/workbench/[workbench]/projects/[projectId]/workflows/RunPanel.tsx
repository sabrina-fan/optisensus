'use client'

import { ActionButton } from '@optisensus/ui'
import type { WorkflowRun, WorkflowStep } from '../../../../../../lib/workflow-types.ts'
import styles from './workflows.module.css'
import { StepCard } from './StepCard.tsx'
import { progressItems, runStatusLabel, timeText } from './workflow-format.ts'

function recoveryHint(steps: WorkflowStep[]) {
  const codes = new Set(
    steps
      .filter((step) => step.status === 'failed')
      .map(({ error }) => (error && typeof error === 'object' && 'code' in error ? error.code : null)),
  )
  if (codes.has('BUDGET_ACCOUNT_MISSING'))
    return '请先由工作台管理员为运行人配置预算账户并核对任务定价，再点击「仅恢复未完成步骤」。'
  if (codes.has('PRICING_RULE_MISSING')) return '请先由工作台管理员配置任务定价，再点击「仅恢复未完成步骤」。'
  if (codes.has('BUDGET_EXCEEDED'))
    return '请由工作台管理员核对可用额度。预算充足后，点击「仅恢复未完成步骤」。'
  return '已完成步骤保持结果不动；点击「仅恢复未完成步骤」只重试失败步骤及其未完成下游。'
}

function RunBanners({ run }: { run: WorkflowRun }) {
  if (run.status === 'failed') {
    return (
      <div className={styles.failureBanner} data-testid="workflow-failure-banner" role="status">
        <strong>运行已失败</strong>
        <span>{recoveryHint(run.steps)}</span>
      </div>
    )
  }
  if (run.status === 'succeeded') {
    return (
      <div className={styles.successBanner} data-testid="workflow-success-banner" role="status">
        <strong>运行已完成</strong>
        <span>
          全部 {run.progress.total} 个步骤成功，{timeText(run.completedAt)} 收口。
        </span>
      </div>
    )
  }
  if (run.status === 'waiting_confirmation') {
    return (
      <div className={styles.gateBanner} data-testid="workflow-gate-banner" role="status">
        <strong>等待人工确认</strong>
        <span>批准后才会继续下游步骤；退回会让运行失败，恢复后回到该确认门重新等待审批。</span>
      </div>
    )
  }
  return (
    <div className={styles.waitingBanner} data-testid="workflow-waiting-banner" role="status">
      <strong>等待服务端任务</strong>
      <span>步骤已通过任务调度提交，完成任务后点击「刷新推进」结算并触发下游。</span>
    </div>
  )
}

function RunProgress({ run }: { run: WorkflowRun }) {
  return (
    <div className={styles.progress} data-testid="workflow-progress">
      {progressItems(run.progress).map((item) => (
        <span key={item.key} className={styles.progressChip} data-kind={item.key}>
          {item.label} <strong>{item.value}</strong>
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
  return (
    <div className={styles.toolbar}>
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
      {!canWrite ? <span className={styles.readonlyInline}>只读成员不可推进、恢复或审批运行</span> : null}
    </div>
  )
}

function RunHeader({ run }: { run: WorkflowRun }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>当前运行 · 定义 v{run.workflowVersion}</p>
        <h2>{run.name}</h2>
        <p className={styles.runIdLine}>
          <code>{run.runId}</code>
          <span>创建于 {timeText(run.createdAt)}</span>
        </p>
      </div>
      <span
        className={`${styles.statusPill} ${styles[`status_${run.status}`]}`}
        data-testid="workflow-run-status"
        data-status={run.status}
      >
        {runStatusLabel(run.status)}
      </span>
    </div>
  )
}

function RunSteps({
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
  return (
    <ol className={styles.steps} data-testid="workflow-steps">
      {steps.map((step) => (
        <StepCard
          key={step.stepId}
          step={step}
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

export function RunPanel({
  run,
  canWrite,
  busy,
  onRefresh,
  onResume,
  onDecide,
}: {
  run: WorkflowRun | null
  canWrite: boolean
  busy: string | null
  onRefresh: () => void
  onResume: () => void
  onDecide: (step: WorkflowStep, decision: 'approve' | 'reject') => void
}) {
  if (!run) {
    return (
      <section className={styles.panel} data-testid="workflow-run-empty">
        <h2>当前运行</h2>
        <p className={styles.panelNote}>
          还没有运行记录。点击「新建样例并运行」创建定义快照并启动第一个步骤。
        </p>
      </section>
    )
  }
  return (
    <section
      className={styles.panel}
      data-testid="workflow-run"
      data-run-id={run.runId}
      data-workflow-id={run.workflowId}
      data-status={run.status}
    >
      <RunHeader run={run} />
      <RunBanners run={run} />
      <RunProgress run={run} />
      <RunToolbar run={run} canWrite={canWrite} busy={busy} onRefresh={onRefresh} onResume={onResume} />
      <RunSteps steps={run.steps} canWrite={canWrite} busy={busy} onDecide={onDecide} />
    </section>
  )
}
