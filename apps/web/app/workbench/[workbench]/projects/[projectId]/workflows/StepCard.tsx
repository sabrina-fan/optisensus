'use client'

import { useId, useRef } from 'react'
import { ActionButton } from '@optisensus/ui'
import type { StepAttempt, WorkflowStep } from '../../../../../../lib/workflow-types.ts'
import styles from './StepCard.module.css'
import { WorkflowStatusPill, workflowStatusClass } from './WorkflowStatusPill.tsx'
import { errorText, outputSummary, stepStatusLabel, timeText } from './workflow-format.ts'
import sharedStyles from './workflows.module.css'

type DecideHandler = (decision: 'approve' | 'reject') => void

function StepAttempts({ stepId, attempts }: { stepId: string; attempts: StepAttempt[] }) {
  if (attempts.length === 0) return null
  return (
    <div className={styles.attempts} data-testid={`workflow-step-attempts-${stepId}`}>
      <span className={styles.factLabel}>尝试记录</span>
      <ul className={styles.attemptList}>
        {attempts.map((entry) => (
          <li
            key={entry.attempt}
            data-testid={`workflow-step-attempt-${stepId}-${entry.attempt}`}
            data-status={entry.status}
            data-task-id={entry.taskId ?? ''}
          >
            <span className={styles.attemptNumber}>第 {entry.attempt} 次</span>
            <span>{stepStatusLabel(entry.status)}</span>
            <code>{entry.taskId ?? '无任务'}</code>
            <small>{timeText(entry.startedAt)}</small>
            {entry.error ? <span className={styles.stepError}>{errorText(entry.error)}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function StepFacts({ step }: { step: WorkflowStep }) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>尝试次数</dt>
        <dd data-testid={`workflow-step-attempt-${step.stepId}`}>{step.attempt}</dd>
      </div>
      <div>
        <dt>任务</dt>
        <dd className={styles.mono} data-testid={`workflow-step-task-${step.stepId}`}>
          {step.taskId ?? '—'}
        </dd>
      </div>
      <div>
        <dt>步骤编号</dt>
        <dd className={styles.mono}>{step.stepId}</dd>
      </div>
      <div>
        <dt>依赖编号</dt>
        <dd className={styles.mono}>{step.dependsOn.join('、') || '无'}</dd>
      </div>
      <div>
        <dt>动作</dt>
        <dd className={styles.mono}>{step.action}</dd>
      </div>
      <div>
        <dt>完成时间</dt>
        <dd>{timeText(step.completedAt)}</dd>
      </div>
    </dl>
  )
}

function StepDiagnostics({ step }: { step: WorkflowStep }) {
  return (
    <>
      {step.error ? (
        <p className={styles.stepError} data-testid={`workflow-step-error-${step.stepId}`}>
          失败原因：{errorText(step.error)}
        </p>
      ) : null}
      {step.decision ? (
        <p
          className={styles.stepDecision}
          data-testid={`workflow-step-decision-${step.stepId}`}
          data-decision={step.decision.decision}
        >
          审批结果：{step.decision.decision === 'approve' ? '已批准' : '已退回'} · 审核人{' '}
          <code>{step.decision.decidedBy}</code> · {timeText(step.decision.decidedAt)}
        </p>
      ) : null}
    </>
  )
}
function StepOutcome({ step }: { step: WorkflowStep }) {
  return (
    <>
      {step.decision ? (
        <p className={step.decision.decision === 'approve' ? styles.stepOutput : styles.stepDecision}>
          {step.decision.decision === 'approve' ? '已批准' : '已退回'} · {timeText(step.decision.decidedAt)}
        </p>
      ) : null}
      {step.output && step.status === 'succeeded' ? (
        <p className={styles.stepOutput} data-testid={`workflow-step-output-${step.stepId}`}>
          输出：{outputSummary(step.output)}
        </p>
      ) : null}
    </>
  )
}

function StepDetails({ step }: { step: WorkflowStep }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  return (
    <>
      <button
        className={styles.detailButton}
        type="button"
        aria-haspopup="dialog"
        aria-label={`查看${step.title}的步骤详情`}
        onClick={() => dialog.current?.showModal()}
      >
        步骤详情{step.attempt > 0 ? ` · ${step.attempt} 次尝试` : ''}
      </button>
      <dialog ref={dialog} aria-labelledby={title} className={`${styles.dialog} ${sharedStyles.reveal}`}>
        <div className={sharedStyles.panelHead}>
          <h2 id={title}>{step.title}</h2>
          <button
            type="button"
            className="os-button os-button--ghost"
            onClick={() => dialog.current?.close()}
          >
            关闭
          </button>
        </div>
        <StepDiagnostics step={step} />
        <StepFacts step={step} />
        <StepAttempts stepId={step.stepId} attempts={step.attempts} />
      </dialog>
    </>
  )
}

function StepHeader({ step, dependencies }: { step: WorkflowStep; dependencies: string }) {
  return (
    <div className={styles.stepHead}>
      <div>
        <strong>{step.title}</strong>
        <small>
          {step.type === 'confirm' ? '人工确认' : '执行任务'} · 依赖 {dependencies || '无'}
        </small>
      </div>
      <WorkflowStatusPill
        status={step.status}
        label={stepStatusLabel(step.status)}
        testId={`workflow-step-status-${step.stepId}`}
      />
    </div>
  )
}

export function StepCard({
  dependencies,
  step,
  canWrite,
  busy,
  onDecide,
}: {
  dependencies: string
  step: WorkflowStep
  canWrite: boolean
  busy: string | null
  onDecide: DecideHandler
}) {
  const statusClass = workflowStatusClass(step.status)
  return (
    <li
      className={statusClass ? `${styles.stepCard} ${statusClass}` : styles.stepCard}
      id={'workflow-step-' + step.stepId}
      tabIndex={-1}
      data-testid={`workflow-step-${step.stepId}`}
      data-status={step.status}
      data-type={step.type}
      data-action={step.action}
    >
      <StepHeader step={step} dependencies={dependencies} />
      <StepOutcome step={step} />
      <StepDetails step={step} />
      {step.type === 'confirm' && step.status === 'waiting_confirmation' ? (
        <div className={styles.stepActions}>
          <ActionButton
            label="批准并继续"
            testId={`workflow-approve-${step.stepId}`}
            busy={busy === `decide-${step.stepId}-approve`}
            disabled={!canWrite || busy !== null}
            onClick={() => onDecide('approve')}
          />
          <ActionButton
            label="退回"
            variant="secondary"
            testId={`workflow-reject-${step.stepId}`}
            busy={busy === `decide-${step.stepId}-reject`}
            disabled={!canWrite || busy !== null}
            onClick={() => onDecide('reject')}
          />
        </div>
      ) : null}
    </li>
  )
}
