'use client'

import { ActionButton } from '@optisensus/ui'
import type { StepAttempt, WorkflowStep } from '../../../../../../lib/workflow-types.ts'
import styles from './workflows.module.css'
import { errorText, outputSummary, stepStatusLabel, timeText } from './workflow-format.ts'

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

function StepOutcome({ step }: { step: WorkflowStep }) {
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
          审批结果：{step.decision.decision === 'approve' ? '已批准' : '已退回'} · {step.decision.decidedBy} ·{' '}
          {timeText(step.decision.decidedAt)}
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

export function StepCard({
  step,
  canWrite,
  busy,
  onDecide,
}: {
  step: WorkflowStep
  canWrite: boolean
  busy: string | null
  onDecide: DecideHandler
}) {
  return (
    <li
      className={styles.stepCard}
      data-testid={`workflow-step-${step.stepId}`}
      data-status={step.status}
      data-type={step.type}
      data-action={step.action}
    >
      <div className={styles.stepHead}>
        <div>
          <strong>{step.title}</strong>
          <small>
            {step.type === 'confirm' ? '确认门' : '执行任务'} · 依赖{' '}
            {step.dependsOn.length > 0 ? step.dependsOn.join('、') : '无'}
          </small>
        </div>
        <span
          className={`${styles.statusPill} ${styles[`status_${step.status}`]}`}
          data-testid={`workflow-step-status-${step.stepId}`}
          data-status={step.status}
        >
          {stepStatusLabel(step.status)}
        </span>
      </div>
      <StepFacts step={step} />
      <StepOutcome step={step} />
      <StepAttempts stepId={step.stepId} attempts={step.attempts} />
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
