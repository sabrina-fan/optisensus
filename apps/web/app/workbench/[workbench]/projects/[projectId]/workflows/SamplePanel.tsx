'use client'

import { ActionButton } from '@optisensus/ui'
import type { WorkflowSample } from '../../../../../../lib/workflow-types.ts'
import styles from './SamplePanel.module.css'
import sharedStyles from './workflows.module.css'

type SampleStep = WorkflowSample['definition']['steps'][number]

function inputSummary(sample: WorkflowSample): string {
  return sample.definition.inputs
    .map((input) => `${input.name}（${input.type === 'media-source' ? '媒体版本' : '文本'}）`)
    .join('、')
}

function stepSummary(step: SampleStep, steps: SampleStep[]): string {
  const kind = step.type === 'confirm' ? '确认门' : '执行任务'
  const dep =
    step.dependsOn.length > 0
      ? ` · 依赖 ${step.dependsOn.map((id) => steps.find((item) => item.id === id)?.title ?? id).join('、')}`
      : ' · 无上游依赖'
  return `${kind}${dep}`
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
            <small>{stepSummary(step, steps)}</small>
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
    <div className={styles.sampleActions}>
      <ActionButton
        label="新建样例并运行"
        variant={canWrite ? 'primary' : 'ghost'}
        testId="workflow-start-run"
        busy={busy === 'start'}
        disabled={locked}
        onClick={onStart}
      />
      <details className={styles.advanced}>
        <summary>高级验证</summary>
        <div>
          <ActionButton
            label="验证循环依赖"
            testId="workflow-demo-cycle"
            variant="ghost"
            busy={busy === 'cycle'}
            disabled={locked}
            onClick={onCycleCheck}
          />
          <ActionButton
            label="验证缺少输入"
            testId="workflow-demo-missing"
            variant="ghost"
            busy={busy === 'missing'}
            disabled={locked}
            onClick={onMissingCheck}
          />
        </div>
      </details>
    </div>
  )
}

function SampleAccess({ canWrite, canCreate }: { canWrite: boolean; canCreate: boolean }) {
  return (
    <>
      {canWrite && !canCreate && (
        <p>
          请从<a href="#workflow-published">已发布工作流</a>选择版本运行。样例由管理员维护。
        </p>
      )}
      {!canWrite ? (
        <p className={sharedStyles.readonlyNote} data-testid="workflow-readonly-note">
          当前为只读成员：可以查看样例与运行状态，不能创建、推进、审批或恢复运行。
        </p>
      ) : null}
    </>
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
    <section
      id="workflow-sample"
      tabIndex={-1}
      className={sharedStyles.panel}
      data-testid="workflow-sample"
      data-kind={sample.kind}
    >
      <div className={sharedStyles.panelHead}>
        <div>
          <h2 data-testid="workflow-sample-title">{sample.title}</h2>
        </div>
        <span className={sharedStyles.kindBadge} data-testid="workflow-sample-kind">
          {sample.definition.steps.length} 步
        </span>
      </div>
      <div className={styles.sampleMeta} data-testid="workflow-sample-meta">
        <span>
          输入 ·{' '}
          {sample.definition.inputs
            .map((input) => (input.type === 'media-source' ? '媒体版本' : '文本'))
            .join('、') || '无'}
        </span>
      </div>
      <SampleDefinition sample={sample} />
      <SampleActions
        canWrite={canWrite && canCreate}
        busy={busy}
        onStart={onStart}
        onCycleCheck={onCycleCheck}
        onMissingCheck={onMissingCheck}
      />
      <SampleAccess canWrite={canWrite} canCreate={canCreate} />
    </section>
  )
}

function SampleDefinition({ sample }: { sample: WorkflowSample }) {
  return (
    <details className={sharedStyles.definition}>
      <summary>编排与依赖</summary>

      <p className={sharedStyles.panelNote}>{sample.description}</p>
      <DefinitionSteps steps={sample.definition.steps} />
      <details>
        <summary>字段与动作标识</summary>
        <p className={sharedStyles.panelNote}>{sample.label} · 样例编排</p>
        <p className={sharedStyles.panelNote}>输入字段 · {inputSummary(sample) || '无'}</p>
        {sample.definition.steps.map((step) => (
          <p key={step.id} className={sharedStyles.panelNote}>
            {step.title} · {step.id} · {step.action}
          </p>
        ))}
      </details>
    </details>
  )
}
