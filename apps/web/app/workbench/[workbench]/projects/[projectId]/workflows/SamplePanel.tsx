'use client'

import { ActionButton } from '@optisensus/ui'
import type { WorkflowSample } from '../../../../../../lib/workflow-types.ts'
import styles from './workflows.module.css'

type SampleStep = WorkflowSample['definition']['steps'][number]

function inputSummary(sample: WorkflowSample): string {
  return sample.definition.inputs
    .map((input) => `${input.name}（${input.type === 'media-source' ? '媒体版本' : '文本'}）`)
    .join('、')
}

function stepSummary(step: SampleStep): string {
  const kind = step.type === 'confirm' ? '确认门' : '执行任务'
  const dep = step.dependsOn.length > 0 ? ` · 依赖 ${step.dependsOn.join('、')}` : ' · 无上游依赖'
  return `${kind} · ${step.action}${dep}`
}

function DefinitionSteps({ steps }: { steps: SampleStep[] }) {
  return (
    <ol className={styles.definitionSteps} data-testid="workflow-definition-steps">
      {steps.map((step, index) => (
        <li
          key={step.id}
          className={styles.definitionStep}
          data-testid={`workflow-definition-step-${step.id}`}
          data-step-type={step.type}
        >
          <span className={styles.stepIndex}>{index + 1}</span>
          <div>
            <strong>{step.title}</strong>
            <small>{stepSummary(step)}</small>
          </div>
        </li>
      ))}
    </ol>
  )
}

function SampleActions({
  canWrite,
  busy,
  onStart,
  onCycleCheck,
  onMissingCheck,
}: {
  canWrite: boolean
  busy: string | null
  onStart: () => void
  onCycleCheck: () => void
  onMissingCheck: () => void
}) {
  const locked = !canWrite || busy !== null
  return (
    <div className={styles.toolbar}>
      <ActionButton
        label="新建样例并运行"
        testId="workflow-start-run"
        busy={busy === 'start'}
        disabled={locked}
        onClick={onStart}
      />
      <ActionButton
        label="验证循环定义被拒绝"
        testId="workflow-demo-cycle"
        variant="secondary"
        busy={busy === 'cycle'}
        disabled={locked}
        onClick={onCycleCheck}
      />
      <ActionButton
        label="验证缺少输入被拒绝"
        testId="workflow-demo-missing"
        variant="secondary"
        busy={busy === 'missing'}
        disabled={locked}
        onClick={onMissingCheck}
      />
    </div>
  )
}

export function SamplePanel({
  sample,
  canCreate,
  canWrite,
  busy,
  onStart,
  onCycleCheck,
  onMissingCheck,
}: {
  sample: WorkflowSample
  canCreate: boolean
  canWrite: boolean
  busy: string | null
  onStart: () => void
  onCycleCheck: () => void
  onMissingCheck: () => void
}) {
  return (
    <section className={styles.panel} data-testid="workflow-sample" data-kind={sample.kind}>
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>{sample.label} · 样例编排</p>
          <h2 data-testid="workflow-sample-title">{sample.title}</h2>
          <p className={styles.panelNote}>{sample.description}</p>
        </div>
        <span className={styles.kindBadge} data-testid="workflow-sample-kind">
          {sample.kind}
        </span>
      </div>
      <div className={styles.sampleMeta} data-testid="workflow-sample-meta">
        <span>输入：{inputSummary(sample)}</span>
        <span>步骤：{sample.definition.steps.length}</span>
        <span>运行固定当前定义版本快照</span>
      </div>
      <DefinitionSteps steps={sample.definition.steps} />
      <SampleActions
        canWrite={canWrite && canCreate}
        busy={busy}
        onStart={onStart}
        onCycleCheck={onCycleCheck}
        onMissingCheck={onMissingCheck}
      />
      {canWrite && !canCreate && <p>请选择上方已发布的版本运行。样例定义由管理员维护。</p>}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="workflow-readonly-note">
          当前为只读成员：可以查看样例与运行状态，不能创建、推进、审批或恢复运行。
        </p>
      ) : null}
    </section>
  )
}
