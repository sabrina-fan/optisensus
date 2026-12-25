'use client'

import { useState } from 'react'
import { RemakeReplicaAnalysis } from './RemakeReplicaAnalysis.tsx'
import { RemakeReplicaRuns } from './RemakeReplicaRuns.tsx'
import { RemakeReplicaShots } from './RemakeReplicaShots.tsx'
import { useRemakeReplica, type ReplicaProps } from './use-remake-replica.ts'
import type { ReplicaCreateForm } from './remake-replica-actions.ts'
import styles from './Remake.module.css'

function FormInput({
  label,
  testId,
  value,
  placeholder,
  disabled,
  onChange,
}: {
  label: string
  testId: string
  value: string
  placeholder: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <input
        className={styles.input}
        data-testid={testId}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function CreatePlanForm({
  defaultName,
  disabled,
  onSubmit,
}: {
  defaultName: string
  disabled: boolean
  onSubmit: (form: ReplicaCreateForm) => void
}) {
  const [name, setName] = useState('')
  const [cutsText, setCutsText] = useState('')
  const [speechProfileKey, setSpeechProfileKey] = useState('')
  const [ocrProfileKey, setOcrProfileKey] = useState('')
  return (
    <div className={styles.extractForm}>
      <FormInput
        label="计划名称"
        testId="replica-name-input"
        value={name}
        placeholder={defaultName}
        disabled={disabled}
        onChange={setName}
      />
      <FormInput
        label="自定义切点帧（可选，逗号分隔）"
        testId="replica-cuts-input"
        value={cutsText}
        placeholder="留空自动识别"
        disabled={disabled}
        onChange={setCutsText}
      />
      <FormInput
        label="语音分析配置键（可选）"
        testId="replica-speech-profile-input"
        value={speechProfileKey}
        placeholder="如 speech-analysis-default"
        disabled={disabled}
        onChange={setSpeechProfileKey}
      />
      <FormInput
        label="OCR 配置键（可选）"
        testId="replica-ocr-profile-input"
        value={ocrProfileKey}
        placeholder="留空跳过 OCR"
        disabled={disabled}
        onChange={setOcrProfileKey}
      />
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="replica-create-button"
        disabled={disabled}
        onClick={() => onSubmit({ name, cutsText, speechProfileKey, ocrProfileKey })}
      >
        生成复刻分镜
      </button>
    </div>
  )
}

function ReplicaDetailBody({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useRemakeReplica>
  canWrite: boolean
}) {
  if (!state.detail) return null
  return (
    <>
      <RemakeReplicaAnalysis
        detail={state.detail}
        canWrite={canWrite}
        busy={state.busy}
        onReconcile={() => void state.runAnalysisAction('reconcile')}
        onCancel={() => void state.runAnalysisAction('cancel')}
      />
      <RemakeReplicaShots
        shots={state.draftShots}
        canWrite={canWrite}
        busy={state.busy}
        onChange={state.updateShotDraft}
        onSave={(index) => void state.saveShotChanges(index)}
        onReplaceFile={(index, file) => void state.replaceShotFile(index, file)}
        onReview={(index, status, note) => void state.reviewShot(index, status, note)}
      />
      <RemakeReplicaRuns
        engines={state.engines}
        selectedEngine={state.selectedEngine}
        onSelectEngine={state.setSelectedEngine}
        detail={state.detail}
        selectedRunId={state.selectedRunId}
        onSelectRun={state.setSelectedRunId}
        grant={state.grant}
        canWrite={canWrite}
        busy={state.busy}
        onPreview={() => void state.triggerRun('preview')}
        onExport={() => void state.triggerRun('export')}
        onRunAction={(runId, action) => void state.runAction(runId, action)}
      />
    </>
  )
}

function PlanSelector({
  plans,
  onSelect,
}: {
  plans: ReturnType<typeof useRemakeReplica>['plans']
  onSelect: (planId: string) => void
}) {
  if (plans.length <= 1) return null
  return (
    <div className={styles.importControls}>
      {plans.map((item) => (
        <button
          key={item.planId}
          type="button"
          className={styles.button}
          onClick={() => onSelect(item.planId)}
        >
          {`${item.name} (v${item.latestVersion})`}
        </button>
      ))}
    </div>
  )
}

export function RemakeReplicaPanel(props: ReplicaProps) {
  const state = useRemakeReplica(props)
  if (!props.reference) {
    return (
      <section className={styles.panel} data-testid="remake-replica-empty">
        <div className={styles.panelHeader}>
          <h2>视频复刻 · 分镜、替换与复刻导出</h2>
        </div>
        <p className={styles.empty}>导入或选择参考片后，可分析分镜与人声区间、替换单镜并预览导出。</p>
      </section>
    )
  }
  const latestVersion = state.detail?.plan.latestVersion
  return (
    <section
      className={styles.panel}
      data-testid="remake-replica-panel"
      data-reference-id={props.reference.id}
      data-plan-id={state.detail?.plan.planId ?? ''}
      data-version={String(latestVersion ?? 0)}
    >
      <div className={styles.panelHeader}>
        <h2>视频复刻 · 分镜、替换与复刻导出</h2>
        {latestVersion !== undefined ? (
          <span className={styles.lockBadge} data-testid="replica-version-badge">{`v${latestVersion}`}</span>
        ) : null}
      </div>
      <CreatePlanForm
        defaultName={`${props.reference.fileName} 复刻`}
        disabled={!props.canWrite || state.busy !== null}
        onSubmit={(form) => void state.createPlan(form)}
      />
      <p
        className={styles.status}
        data-testid="replica-status"
        data-state={state.status.state}
        data-code={state.status.code ?? ''}
      >
        {state.status.message || '准备就绪'}
      </p>
      <PlanSelector plans={state.plans} onSelect={(planId) => void state.selectPlan(planId)} />
      <ReplicaDetailBody state={state} canWrite={props.canWrite} />
    </section>
  )
}
