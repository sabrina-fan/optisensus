'use client'

import { CameraFields } from '../../../../../ic-004/panorama-lab/CameraFields.tsx'
import type { ModelParameterField } from '../../../../../../lib/model-settings-model.ts'
import type {
  VideoAsset,
  VideoFormDraft,
  VideoModelPolicy,
  VideoReferenceRole,
} from '../../../../../../lib/video-generation-types.ts'
import { ParameterField, ReferenceRows, SelectedModelInfo } from './VideoModelFields.tsx'
import {
  MissingModelNotice,
  ModelSelector,
  NoModelsPanel,
  PanelHeader,
  ReadonlyNote,
} from './VideoModelHeader.tsx'
import styles from './video.module.css'

type ModelFormCallbacks = {
  wire: import('./video-workspace-types.ts').VideoWorkspaceController['wire']
  onCameraChange: (camera: NonNullable<VideoFormDraft['camera']>) => void
  onParameterChange: (name: string, value: string | boolean) => void
  onAspectRatioChange: (value: string) => void
  onCountChange: (value: number) => void
  onAddReference: () => void
  onReferenceRoleChange: (id: string, role: VideoReferenceRole) => void
  onReferenceAssetChange: (id: string, assetId: string) => void
  onRemoveReference: (id: string) => void
  onSubmit: () => void
}

type VideoModelPanelProps = ModelFormCallbacks & {
  policies: readonly VideoModelPolicy[]
  selectedPolicy: VideoModelPolicy | undefined
  draft: VideoFormDraft | null
  assets: readonly VideoAsset[]
  canWrite: boolean
  busy: boolean
  formErrors: readonly string[]
  onSelectModel: (profileKey: string) => void
}

function ParameterFields({
  policy,
  draft,
  disabled,
  onParameterChange,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
  onParameterChange: (name: string, value: string | boolean) => void
}) {
  const entries: [string, ModelParameterField][] = Object.entries(policy.profile.parameters).filter(
    ([name]) => name !== 'aspectRatio' && !(policy.resolutions?.length && name === 'resolution'),
  )
  return (
    <>
      {entries.map(([name, field]) => (
        <ParameterField
          key={name}
          name={name}
          field={field}
          value={draft.parameterValues[name]}
          disabled={disabled}
          onChange={(value) => onParameterChange(name, value)}
        />
      ))}
    </>
  )
}

function AspectRatioField({
  ratios,
  value,
  disabled,
  onChange,
}: {
  ratios: readonly string[]
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  if (ratios.length === 0) {
    return (
      <p className={styles.metaText} data-testid="video-aspect-ratio-none">
        当前模型未声明画面比例选项，将按模型默认比例生成。
      </p>
    )
  }
  return (
    <label className={styles.field} data-testid="video-field-aspectRatio">
      <span className={styles.fieldLabel}>画面比例</span>
      <select
        className={styles.select}
        data-testid="video-aspect-ratio"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {ratios.map((ratio) => (
          <option key={ratio} value={ratio}>
            {ratio === 'adaptive' ? '自适应（adaptive）' : ratio}
          </option>
        ))}
      </select>
    </label>
  )
}

function CountField({
  maxCount,
  count,
  disabled,
  onChange,
}: {
  maxCount: number
  count: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className={styles.field} data-testid="video-field-count">
      <span className={styles.fieldLabel}>生成数量</span>
      <input
        className={styles.input}
        data-testid="video-count"
        type="number"
        min={1}
        max={maxCount}
        step={1}
        value={Number.isFinite(count) ? count : ''}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className={styles.fieldHint}>最多 {maxCount} 个</span>
    </label>
  )
}

function OutputOptions({
  policy,
  draft,
  disabled,
  onAspectRatioChange,
  onCountChange,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
  onAspectRatioChange: (value: string) => void
  onCountChange: (value: number) => void
}) {
  return (
    <div className={styles.twoColumns}>
      <AspectRatioField
        ratios={policy.aspectRatios}
        value={draft.aspectRatio}
        disabled={disabled}
        onChange={onAspectRatioChange}
      />
      <CountField
        maxCount={policy.maxCount}
        count={draft.count}
        disabled={disabled}
        onChange={onCountChange}
      />
    </div>
  )
}

function FormGrid({
  policy,
  draft,
  disabled,
  callbacks,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
  callbacks: ModelFormCallbacks
}) {
  return (
    <div className={styles.formGrid}>
      <ParameterFields
        policy={policy}
        draft={draft}
        disabled={disabled}
        onParameterChange={callbacks.onParameterChange}
      />
      {policy.resolutions && policy.resolutions.length > 0 && (
        <label className={styles.field}>
          <span className={styles.fieldLabel}>分辨率 *</span>
          <select
            className={styles.select}
            data-testid="video-resolution"
            value={String(draft.parameterValues.resolution ?? '')}
            disabled={disabled}
            onChange={(e) => callbacks.onParameterChange('resolution', e.target.value)}
          >
            <option value="">请选择分辨率</option>
            {policy.resolutions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      )}
      <OutputOptions
        policy={policy}
        draft={draft}
        disabled={disabled}
        onAspectRatioChange={callbacks.onAspectRatioChange}
        onCountChange={callbacks.onCountChange}
      />
    </div>
  )
}

function canAddReference(policy: VideoModelPolicy, draft: VideoFormDraft): boolean {
  return policy.roles.length > 0 && draft.references.length < policy.maxReferences
}

function ReferenceSection({
  policy,
  draft,
  assets,
  disabled,
  callbacks,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  assets: readonly VideoAsset[]
  disabled: boolean
  callbacks: ModelFormCallbacks
}) {
  if (!policy.roles.length)
    return (
      <p className={styles.metaText} data-testid="video-reference-unsupported">
        此模型不支持参考素材。
      </p>
    )
  const canAdd = canAddReference(policy, draft)
  return (
    <div className={styles.sectionBlock} data-testid="video-reference-section">
      <div className={styles.subHead}>
        <div>
          <h3>参考输入</h3>
          <p className={styles.metaText}>
            已添加 {draft.references.length} / {policy.maxReferences} 项。
            {policy.resolutions &&
              policy.roles.includes('first_frame') &&
              '首尾帧需选自适应比例，不可与普通参考混用。'}
          </p>
        </div>
        <button
          type="button"
          className={styles.ghostButton}
          data-testid="video-reference-add"
          disabled={disabled || !canAdd}
          onClick={callbacks.onAddReference}
        >
          添加参考输入
        </button>
      </div>
      <ReferenceRows
        policy={policy}
        draft={draft}
        assets={assets}
        disabled={disabled}
        onRoleChange={callbacks.onReferenceRoleChange}
        onAssetChange={callbacks.onReferenceAssetChange}
        onRemove={callbacks.onRemoveReference}
      />
    </div>
  )
}

function FormErrors({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null
  if (errors.length === 1 && errors[0] === '已取消本次提交，未发起生成') {
    return (
      <p role="status" className={styles.metaText}>
        {errors[0]}
      </p>
    )
  }
  return (
    <ul role="alert" className={styles.errorList} data-testid="video-form-errors">
      {errors.map((message, index) => (
        <li key={`${index}-${message}`} data-testid="video-form-error">
          {message}
        </li>
      ))}
    </ul>
  )
}

function SubmitActions({
  available,
  busy,
  disabled,
  onSubmit,
}: {
  available: boolean
  busy: boolean
  disabled: boolean
  onSubmit: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="video-submit"
        disabled={disabled}
        onClick={onSubmit}
      >
        {busy ? '处理中…' : '核价并生成视频'}
      </button>
      <span className={styles.metaText}>
        {available ? '确认费用后才提交，取消也可能产生费用。' : '此模型暂不可用，请切换模型。'}
      </span>
    </div>
  )
}

function ModelForm({
  policy,
  draft,
  assets,
  disabled,
  busy,
  formErrors,
  callbacks,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  assets: readonly VideoAsset[]
  disabled: boolean
  busy: boolean
  formErrors: readonly string[]
  callbacks: ModelFormCallbacks
}) {
  return (
    <>
      <FormGrid policy={policy} draft={draft} disabled={disabled} callbacks={callbacks} />
      {policy.profile.parameters.prompt?.type === 'string' && (
        <CameraFields value={draft.camera} disabled={disabled} onChange={callbacks.onCameraChange} />
      )}
      <ReferenceSection
        policy={policy}
        draft={draft}
        assets={assets}
        disabled={disabled}
        callbacks={callbacks}
      />
      {callbacks.wire.error ? <p role="alert">{callbacks.wire.error}</p> : null}
      {callbacks.wire.preview ? (
        <div>
          下发文本<p className={styles.wirePrompt}>{callbacks.wire.preview}</p>
        </div>
      ) : null}
      <FormErrors errors={formErrors} />
      <SubmitActions
        available={policy.profile.available}
        busy={busy}
        disabled={disabled || !callbacks.wire.ready || !policy.profile.available}
        onSubmit={callbacks.onSubmit}
      />
    </>
  )
}

export function VideoModelPanel(props: VideoModelPanelProps) {
  const { policies, selectedPolicy, draft, assets, canWrite, busy, formErrors } = props
  if (policies.length === 0) return <NoModelsPanel />
  const disabled = !canWrite || busy
  return (
    <section className={styles.panel} data-testid="video-model-panel">
      <PanelHeader count={policies.length} />
      {!canWrite ? <ReadonlyNote /> : null}
      <ModelSelector
        policies={policies}
        draft={draft}
        disabled={disabled}
        onSelectModel={props.onSelectModel}
      />
      {selectedPolicy ? <SelectedModelInfo policy={selectedPolicy} /> : <MissingModelNotice />}
      {selectedPolicy && draft ? (
        <ModelForm
          policy={selectedPolicy}
          draft={draft}
          assets={assets}
          disabled={disabled}
          busy={busy}
          formErrors={formErrors}
          callbacks={props}
        />
      ) : null}
    </section>
  )
}
