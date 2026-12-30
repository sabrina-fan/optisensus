'use client'

import { RemakeAudio } from './RemakeAudio.tsx'
import { speechProfiles, type SpeechSelection } from './remake-replica-speech.ts'
import { useEffect, useState } from 'react'
import { RemakeReplicaAnalysis } from './RemakeReplicaAnalysis.tsx'
import { RemakeReplicaRuns } from './RemakeReplicaRuns.tsx'
import { RemakeReplicaShots } from './RemakeReplicaShots.tsx'
import { useRemakeReplica, type ReplicaProps } from './use-remake-replica.ts'
import type { ReplicaCreateForm } from './remake-replica-actions.ts'
import styles from './Remake.module.css'
import replica from './RemakeReplica.module.css'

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

function useSpeechChoices(workspaceId: string) {
  const [choices, setChoices] = useState<SpeechSelection[] | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let live = true
    void speechProfiles(workspaceId).then(
      (items) => {
        if (live) setChoices(items)
      },
      () => {
        if (live) setChoices(null)
      },
    )
    return () => {
      live = false
    }
  }, [workspaceId, attempt])
  return { choices, retry }
}

function SpeechPicker({
  workspaceId,
  disabled,
  selected,
  change,
}: {
  workspaceId: string
  disabled: boolean
  selected: SpeechSelection | null
  change: (selection: SpeechSelection | null) => void
}) {
  const { choices, retry } = useSpeechChoices(workspaceId)
  return (
    <div className={styles.field}>
      <label className={styles.field}>
        人声检测与语音分析（可选）
        <select
          className={styles.input}
          data-testid="replica-speech-profile-input"
          value={selected?.profile.profileKey ?? ''}
          disabled={disabled || !choices?.length}
          onChange={(e) =>
            change(choices?.find((item) => item.profile.profileKey === e.target.value) ?? null)
          }
        >
          <option value="">
            {choices === undefined ? '读取档案中…' : choices?.length ? '不分析语音' : '暂无可用档案'}
          </option>
          {choices?.map(({ profile: p }) => (
            <option key={p.profileKey} value={p.profileKey}>
              {p.purpose === 'speech.vad' ? '人声检测' : '语音分析'} · {p.displayName}
            </option>
          ))}
        </select>
      </label>
      {choices === null && (
        <button
          type="button"
          className={styles.button}
          disabled={disabled}
          onClick={() => retry((n) => n + 1)}
        >
          重新读取档案
        </button>
      )}
    </div>
  )
}

function speechHint(selection: SpeechSelection | null) {
  if (!selection) return '未选择语音档案，不调用语音服务。'
  return selection.profile.purpose === 'speech.vad'
    ? '只检测人声起止时间，不转写文字或计算语速。无音轨时跳过检测。'
    : '使用所选档案分析语音。无音轨时跳过分析。'
}

function CreatePlanForm({
  workspaceId,
  defaultName,
  disabled,
  onSubmit,
}: {
  workspaceId: string
  defaultName: string
  disabled: boolean
  onSubmit: (form: ReplicaCreateForm) => void
}) {
  const [name, setName] = useState('')
  const [cutsText, setCutsText] = useState('')
  const [speech, setSpeech] = useState<SpeechSelection | null>(null)
  const [ocrProfileKey, setOcrProfileKey] = useState('')
  return (
    <div className={replica.createForm} data-testid="replica-create-form">
      <div className={replica.fields}>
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
        <SpeechPicker workspaceId={workspaceId} disabled={disabled} selected={speech} change={setSpeech} />
        <FormInput
          label="OCR 配置键（可选）"
          testId="replica-ocr-profile-input"
          value={ocrProfileKey}
          placeholder="留空跳过 OCR"
          disabled={disabled}
          onChange={setOcrProfileKey}
        />
      </div>
      <div className={replica.submitRow}>
        <p className={styles.muted}>{speechHint(speech)}</p>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="replica-create-button"
          disabled={disabled}
          onClick={() => onSubmit({ name, cutsText, speech, ocrProfileKey })}
        >
          生成复刻分镜
        </button>
      </div>
    </div>
  )
}

type ReplicaState = ReturnType<typeof useRemakeReplica>

function replicaDetailPermissions(state: ReplicaState, canWrite: boolean) {
  const shotsDirty = state.shotsDirty
  const soundDirty = state.sound.dirty
  return {
    analysisCanWrite: canWrite && !soundDirty && !shotsDirty,
    shotsCanWrite: canWrite && !soundDirty,
    audioDisabled: !canWrite || state.busy !== null || shotsDirty,
    blockRender: soundDirty || shotsDirty || state.sound.invalid,
    blockRunActions: soundDirty || shotsDirty,
    shotsDirty,
  }
}

function ReplicaAnalysisAndShots({
  state,
  permissions,
}: {
  state: ReplicaState
  permissions: ReturnType<typeof replicaDetailPermissions>
}) {
  if (!state.detail) return null
  return (
    <>
      <RemakeReplicaAnalysis
        detail={state.detail}
        canWrite={permissions.analysisCanWrite}
        busy={state.busy}
        onReconcile={() => void state.runAnalysisAction('reconcile')}
        onCancel={() => void state.runAnalysisAction('cancel')}
      />
      <RemakeReplicaShots
        planId={state.detail.plan.planId}
        shots={state.draftShots}
        canWrite={permissions.shotsCanWrite}
        busy={state.busy}
        blockReplaceAndReview={permissions.shotsDirty}
        onChange={state.updateShotDraft}
        onSave={(index) => void state.saveShotChanges(index)}
        onReplaceFile={(index, file) => void state.replaceShotFile(index, file)}
        onReview={(index, status, note) => void state.reviewShot(index, status, note)}
      />
      {permissions.shotsDirty && <p className={styles.hint}>请先保存分镜修改，再编辑声音。</p>}
    </>
  )
}

function ReplicaAudioAndRuns({
  state,
  canWrite,
  onWriteDenied,
  permissions,
}: {
  state: ReplicaState
  canWrite: boolean
  onWriteDenied?: (() => void) | undefined
  permissions: ReturnType<typeof replicaDetailPermissions>
}) {
  if (!state.detail) return null
  return (
    <>
      <RemakeAudio
        scope={state.scope}
        form={state.sound}
        detail={state.detail}
        canWrite={canWrite}
        disabled={permissions.audioDisabled}
        onBusy={state.setUploading}
        onWriteDenied={onWriteDenied}
        onSave={(patch) => void state.saveAudio(patch)}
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
        blockRender={permissions.blockRender}
        blockRunActions={permissions.blockRunActions}
        busy={state.busy}
        onPreview={() => void state.triggerRun('preview')}
        onExport={() => void state.triggerRun('export')}
        onDownloadGrant={() => void state.downloadGrant()}
        onRunAction={(runId, action) => void state.runAction(runId, action)}
      />
    </>
  )
}

function ReplicaDetailBody({
  state,
  canWrite,
  onWriteDenied,
}: {
  state: ReplicaState
  canWrite: boolean
  onWriteDenied?: (() => void) | undefined
}) {
  if (!state.detail) return null
  const permissions = replicaDetailPermissions(state, canWrite)
  return (
    <>
      <ReplicaAnalysisAndShots state={state} permissions={permissions} />
      <ReplicaAudioAndRuns
        state={state}
        canWrite={canWrite}
        onWriteDenied={onWriteDenied}
        permissions={permissions}
      />
    </>
  )
}

function PlanSelector({
  disabled,
  plans,
  onSelect,
}: {
  disabled: boolean
  plans: ReturnType<typeof useRemakeReplica>['plans']
  onSelect: (planId: string) => void
}) {
  if (plans.length <= 1) return null
  return (
    <div className={styles.importControls}>
      {plans.map((item) => (
        <button
          key={item.planId}
          disabled={disabled}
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
  if (!props.reference) {
    return (
      <section className={styles.panel} data-testid="remake-replica-empty">
        <div className={styles.panelHeader}>
          <h2>分镜复刻</h2>
        </div>
        <p className={styles.empty}>导入或选择参考片后，可分析分镜与人声区间、替换单镜并预览导出。</p>
      </section>
    )
  }
  return (
    <ReplicaSession
      key={JSON.stringify([props.workspaceId, props.projectId, props.reference.id])}
      {...props}
      reference={props.reference}
    />
  )
}

function ReplicaStatus({ status }: { status: ReturnType<typeof useRemakeReplica>['status'] }) {
  return (
    <p
      className={styles.status}
      role={status.state === 'error' ? 'alert' : 'status'}
      data-testid="replica-status"
      data-state={status.state}
      data-code={status.code ?? ''}
    >
      {status.message || '准备就绪'}
      {status.code === 'REMAKE_PLAN_ANALYSIS_PENDING' && ' 请保留原选项，在当前标签页再次提交以查询原单。'}
    </p>
  )
}

function createPlanDisabled(props: ReplicaProps, state: ReplicaState): boolean {
  return !props.canWrite || state.busy !== null || state.sound.dirty || state.shotsDirty
}

function planSelectDisabled(state: ReplicaState): boolean {
  return state.busy !== null || state.sound.dirty || state.shotsDirty
}

function ReplicaSession(props: ReplicaProps & { reference: NonNullable<ReplicaProps['reference']> }) {
  const state = useRemakeReplica(props)
  const latestVersion = state.detail?.plan.latestVersion
  return (
    <section
      className={styles.panel}
      id="remake-plan"
      tabIndex={-1}
      data-testid="remake-replica-panel"
      data-reference-id={props.reference.id}
      data-plan-id={state.detail?.plan.planId ?? ''}
      data-version={String(latestVersion ?? 0)}
    >
      <div className={styles.panelHeader}>
        <h2>分镜复刻</h2>
        {latestVersion !== undefined ? (
          <span className={styles.lockBadge} data-testid="replica-version-badge">{`v${latestVersion}`}</span>
        ) : null}
      </div>
      <CreatePlanForm
        workspaceId={props.workspaceId}
        defaultName={`${props.reference.fileName} 复刻`}
        disabled={createPlanDisabled(props, state)}
        onSubmit={(form) => void state.createPlan(form)}
      />
      <ReplicaStatus status={state.status} />
      <PlanSelector
        disabled={planSelectDisabled(state)}
        plans={state.plans}
        onSelect={(planId) => void state.selectPlan(planId)}
      />
      <ReplicaDetailBody state={state} canWrite={props.canWrite} onWriteDenied={props.onWriteDenied} />
    </section>
  )
}
