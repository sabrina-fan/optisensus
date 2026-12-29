'use client'

import type { FormEvent } from 'react'
import type { DepthFormDraft } from './depth-job-model.ts'
import styles from './DepthJobPanel.module.css'

type DraftPatch = Partial<DepthFormDraft>

function TextInput(props: {
  id: string
  label: string
  testId: string
  value: string
  onChange: (value: string) => void
  disabled: boolean
  placeholder?: string
  type?: 'text' | 'number'
  min?: number
  max?: number
}) {
  return (
    <label className={styles.field} htmlFor={props.id}>
      {props.label}
      <input
        id={props.id}
        className={props.type === 'number' ? styles.numberInput : styles.input}
        data-testid={props.testId}
        type={props.type ?? 'text'}
        min={props.min}
        max={props.max}
        placeholder={props.placeholder}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        disabled={props.disabled}
        autoComplete="off"
        spellCheck={false}
      />
    </label>
  )
}

function MotionInput(props: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  return (
    <label className={styles.fieldWide} htmlFor="depth-camera-motion">
      相机运动关键帧（JSON，可选）
      <textarea
        id="depth-camera-motion"
        className={styles.textarea}
        data-testid="depth-camera-motion"
        rows={2}
        placeholder='[{"frame":0,"dx":0,"dy":0},{"frame":4,"dx":0.25,"dy":0}]'
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        disabled={props.disabled}
        spellCheck={false}
      />
    </label>
  )
}

function ParametersInput(props: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  return (
    <TextInput
      id="depth-parameters"
      label="模型参数（JSON）"
      testId="depth-parameters"
      value={props.value}
      onChange={props.onChange}
      disabled={props.disabled}
      placeholder="{}"
    />
  )
}

type FieldProps = {
  draft: DepthFormDraft
  disabled: boolean
  onPatch: (patch: DraftPatch) => void
}
function SourceFields(props: FieldProps) {
  return (
    <>
      <TextInput
        id="depth-frame-count"
        label="源帧数量"
        testId="depth-frame-count"
        type="number"
        min={1}
        max={5400}
        value={props.draft.frameCount}
        onChange={(value) => props.onPatch({ frameCount: value })}
        disabled={props.disabled}
      />
      <TextInput
        id="depth-frame-interval-ms"
        label="间隔（毫秒）"
        testId="depth-frame-interval-ms"
        type="number"
        min={1}
        max={60000}
        value={props.draft.frameIntervalMs}
        onChange={(value) => props.onPatch({ frameIntervalMs: value })}
        disabled={props.disabled}
      />
    </>
  )
}
function AdvancedFields(props: FieldProps) {
  const { draft, disabled, onPatch } = props
  return (
    <details className={styles.advanced}>
      <summary>
        高级参数 <span>分段、模型参数与相机运动</span>
      </summary>
      <div className={styles.segments}>
        <TextInput
          id="depth-segment-frame-limit"
          label="分段帧数上限"
          testId="depth-segment-frame-limit"
          type="number"
          min={2}
          max={1000}
          value={props.draft.segmentFrameLimit}
          onChange={(value) => props.onPatch({ segmentFrameLimit: value })}
          disabled={props.disabled}
        />
        <TextInput
          id="depth-segment-overlap-frames"
          label="分段重叠帧数"
          testId="depth-segment-overlap-frames"
          type="number"
          min={0}
          max={64}
          value={props.draft.segmentOverlapFrames}
          onChange={(value) => props.onPatch({ segmentOverlapFrames: value })}
          disabled={props.disabled}
        />
      </div>
      <div className={styles.custom}>
        <ParametersInput
          value={draft.parameters}
          onChange={(value) => onPatch({ parameters: value })}
          disabled={disabled}
        />
        <MotionInput
          value={draft.cameraMotion}
          onChange={(value) => onPatch({ cameraMotion: value })}
          disabled={disabled}
        />
      </div>
    </details>
  )
}

function FormActions(props: {
  disabled: boolean
  submitting: boolean
  targetReady: boolean
  targetReason: string
}) {
  return (
    <div className={styles.formActions}>
      <button
        type="submit"
        className={styles.primaryButton}
        data-testid="depth-submit-button"
        disabled={props.disabled}
      >
        {props.submitting ? '正在提交深度任务…' : '提交深度任务'}
      </button>
      {!props.targetReady ? (
        <span className={styles.warning} data-testid="depth-target-unavailable">
          {props.targetReason}
        </span>
      ) : null}
    </div>
  )
}

function DepthHelp() {
  return (
    <details className={styles.diagnostics}>
      <summary>MediaKit 逐帧深度</summary>
      <p>
        选择已授权的深度配置，在模型参数中填写下方格式。帧数和间隔由服务器按 30 fps
        自动计算，整片提交一次。请按工作片画面填写近景和远景像素坐标（长边最多 1440 像素），单帧只需 1
        个校准点，多帧至少 2 个；帧号从 0 开始，切点可省略。
      </p>
      <code>
        {
          '{"videoDepth":{"calibration":[{"frame":0,"near":[40,60],"far":[5,5]},{"frame":29,"near":[100,60],"far":[5,5]}],"cuts":[30,60]}}'
        }
      </code>
    </details>
  )
}

function RequestOptions({ draft, disabled, onPatch }: FieldProps) {
  return (
    <details className={styles.diagnostics}>
      <summary>请求标识</summary>
      <TextInput
        id="depth-idempotency-key"
        label="幂等键（可选）"
        testId="depth-idempotency-key"
        value={draft.idempotencyKey}
        onChange={(value) => onPatch({ idempotencyKey: value })}
        disabled={disabled}
        placeholder="留空自动生成"
      />
    </details>
  )
}
export function DepthJobForm(props: {
  trigger: 'canvas' | 'remake'
  draft: DepthFormDraft
  onPatch: (patch: DraftPatch) => void
  onSubmit: () => void
  disabled: boolean
  submitting: boolean
  targetReady: boolean
  targetReason: string
}) {
  const { draft, disabled, onPatch } = props
  const formDisabled = disabled || !props.targetReady
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!formDisabled) props.onSubmit()
  }
  return (
    <form
      onInvalidCapture={(event) => {
        const details = event.target instanceof Element && event.target.closest('details')
        if (details) details.open = true
      }}
      className={styles.form}
      onSubmit={handleSubmit}
      data-testid="depth-form"
    >
      <div className={styles.formGrid}>
        <TextInput
          id="depth-profile-key"
          label="模型配置"
          testId="depth-profile-key"
          value={draft.profileKey}
          onChange={(value) => onPatch({ profileKey: value })}
          disabled={formDisabled}
        />
        <SourceFields draft={draft} disabled={formDisabled} onPatch={onPatch} />
      </div>
      <AdvancedFields draft={draft} disabled={formDisabled} onPatch={onPatch} />
      <div className={styles.options}>
        <RequestOptions draft={draft} disabled={formDisabled} onPatch={onPatch} />
        <DepthHelp />
      </div>
      <FormActions
        disabled={formDisabled}
        submitting={props.submitting}
        targetReady={props.targetReady}
        targetReason={props.targetReason}
      />
    </form>
  )
}
