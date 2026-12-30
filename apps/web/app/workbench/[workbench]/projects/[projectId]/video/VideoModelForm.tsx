'use client'

import { CameraFields } from '../../../../../ic-004/panorama-lab/CameraFields.tsx'
import type { ModelParameterField } from '../../../../../../lib/model-settings-model.ts'
import type {
  VideoAsset,
  VideoFormDraft,
  VideoModelPolicy,
} from '../../../../../../lib/video-generation-types.ts'
import { videoRatioChoices } from '../../../../../../lib/video-generation-policy.ts'
import { ProjectReferences } from './ProjectReferences.tsx'
import { ParameterField, ReferenceRows } from './VideoModelFields.tsx'
import { FormErrors, ratioLabel, ReferenceTitle } from './VideoModelHeader.tsx'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import shared from './video.module.css'
import styles from './video-model.module.css'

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
    ([name]) =>
      name !== 'prompt' && name !== 'aspectRatio' && !(policy.resolutions?.length && name === 'resolution'),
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
      <p className={shared.metaText} data-testid="video-aspect-ratio-none">
        当前模型未声明画面比例选项，将按模型默认比例生成。
      </p>
    )
  }
  return (
    <label className={styles.field} data-video-field="" data-testid="video-field-aspectRatio">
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
            {ratioLabel(ratio)}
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
    <label className={styles.field} data-video-field="" data-testid="video-field-count">
      <span className={styles.fieldLabel}>
        生成数量<small>最多 {maxCount} 个</small>
      </span>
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
    <div className={styles.twoColumns} data-video-two-columns="">
      <AspectRatioField
        ratios={videoRatioChoices(policy)}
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
  callbacks: VideoWorkspaceController
}) {
  return (
    <div className={styles.formGrid} data-video-form-grid="">
      <ParameterFields
        policy={policy}
        draft={draft}
        disabled={disabled}
        onParameterChange={callbacks.setParameter}
      />
      {policy.resolutions && policy.resolutions.length > 0 && (
        <label className={styles.field} data-video-field="">
          <span className={styles.fieldLabel}>分辨率 *</span>
          <select
            className={styles.select}
            data-testid="video-resolution"
            value={String(draft.parameterValues.resolution ?? '')}
            disabled={disabled}
            onChange={(event) => callbacks.setParameter('resolution', event.target.value)}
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
        onAspectRatioChange={callbacks.setAspectRatio}
        onCountChange={callbacks.setCount}
      />
    </div>
  )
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
  callbacks: VideoWorkspaceController
}) {
  if (!policy.roles.length)
    return (
      <p className={shared.metaText} data-testid="video-reference-unsupported">
        此模型不支持参考素材。
      </p>
    )
  const canAdd = draft.references.length < policy.maxReferences
  return (
    <div className={styles.sectionBlock} data-video-section-block="" data-testid="video-reference-section">
      <div className={shared.subHead}>
        <ReferenceTitle policy={policy} draft={draft} />
        <button
          type="button"
          className={shared.ghostButton}
          data-testid="video-reference-add"
          disabled={disabled || !canAdd}
          onClick={() => callbacks.addReference()}
        >
          添加参考输入
        </button>
      </div>
      <ProjectReferences
        assets={assets}
        policy={policy}
        references={draft.references}
        disabled={disabled || !canAdd}
        onAdd={callbacks.addReference}
      />
      <ReferenceRows
        policy={policy}
        draft={draft}
        assets={assets}
        disabled={disabled}
        onRoleChange={callbacks.setReferenceRole}
        onAssetChange={callbacks.setReferenceAsset}
        onRemove={callbacks.removeReference}
      />
    </div>
  )
}

type ModelFields = {
  state: VideoWorkspaceController
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
}

export function CreativeInputs({ state, policy, draft, disabled }: ModelFields) {
  const prompt = policy.profile.parameters.prompt
  return (
    <>
      {prompt && (
        <ParameterField
          name="prompt"
          field={prompt}
          value={draft.parameterValues.prompt}
          disabled={disabled}
          onChange={(value) => state.setParameter('prompt', value)}
        />
      )}
      <ReferenceSection
        policy={policy}
        draft={draft}
        assets={state.assets}
        disabled={disabled}
        callbacks={state}
      />
    </>
  )
}

export function GenerationSettings({ state, policy, draft, disabled }: ModelFields) {
  const { wire } = state
  return (
    <>
      <FormGrid policy={policy} draft={draft} disabled={disabled} callbacks={state} />
      {policy.profile.parameters.prompt?.type === 'string' && (
        <CameraFields value={draft.camera} disabled={disabled} onChange={state.setCamera} />
      )}
      {wire.error && <p role="alert">{wire.error}</p>}
      {wire.preview && (
        <div>
          下发文本<p className={styles.wirePrompt}>{wire.preview}</p>
        </div>
      )}
      <FormErrors errors={state.formErrors} />
    </>
  )
}
