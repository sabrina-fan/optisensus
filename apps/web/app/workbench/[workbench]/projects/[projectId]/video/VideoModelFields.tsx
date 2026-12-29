'use client'

import { authorizationLabel, type ModelParameterField } from '../../../../../../lib/model-settings-model.ts'
import {
  parameterFieldHint,
  parameterFieldLabel,
  videoAssetOptionLabel,
  videoModelStatusText,
  videoRoleOptionLabel,
} from '../../../../../../lib/video-generation-model.ts'
import {
  VIDEO_REFERENCE_ROLE_LABELS,
  type VideoAsset,
  type VideoFormDraft,
  type VideoModelPolicy,
  type VideoReferenceDraft,
  type VideoReferenceRole,
} from '../../../../../../lib/video-generation-types.ts'
import shared from './video.module.css'
import styles from './video-model.module.css'

type FieldProps = {
  name: string
  field: ModelParameterField
  label: string
  hint: string
  value: string | boolean | undefined
  disabled: boolean
  onChange: (value: string | boolean) => void
}

function isLongTextField(name: string, field: ModelParameterField): boolean {
  return (
    field.type === 'string' &&
    (name === 'prompt' || name === 'negativePrompt' || (field.maxLength ?? 0) > 120)
  )
}

function CheckboxField({ name, label, hint, value, disabled, onChange }: FieldProps) {
  return (
    <label className={styles.checkboxField} data-testid={`video-field-${name}`}>
      <input
        type="checkbox"
        data-testid={`video-param-${name}`}
        checked={value === true || value === 'true'}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={styles.checkboxText}>
        <strong>{label}</strong>
        <span className={styles.fieldHint}>{hint}</span>
      </span>
    </label>
  )
}

function EnumField({ name, field, label, hint, value, disabled, onChange }: FieldProps) {
  return (
    <label className={styles.field} data-video-field="" data-testid={`video-field-${name}`}>
      <span className={styles.fieldLabel}>
        {label}
        {field.required ? <span className={styles.requiredMark}> *</span> : null}
        <small>{hint}</small>
      </span>
      <select
        className={styles.select}
        data-testid={`video-param-${name}`}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {!field.required ? <option value="">不指定</option> : null}
        {(field.enum ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  )
}

function DurationField(props: FieldProps) {
  const options = props.field.enum ?? []
  const stops = options.filter((value) => /^[1-9]\d*$/u.test(value)).sort((a, b) => Number(a) - Number(b))
  const index = stops.indexOf(String(props.value))
  if (stops.length < 2) return <EnumField {...props} />
  return (
    <div className={styles.duration}>
      <EnumField {...props} />
      <input
        aria-label="时长档位"
        type="range"
        min={0}
        max={stops.length - 1}
        disabled={props.disabled || index < 0}
        value={Math.max(index, 0)}
        aria-valuetext={index < 0 ? '未选择时长' : stops[index] + ' 秒'}
        onChange={(event) => {
          const next = stops[event.target.valueAsNumber]
          if (next) props.onChange(next)
        }}
      />
    </div>
  )
}

function LongTextField({ name, field, label, hint, value, disabled, onChange }: FieldProps) {
  return (
    <label className={styles.field} data-video-field="" data-testid={`video-field-${name}`}>
      <span className={styles.fieldLabel}>
        {label}
        {field.required ? <span className={styles.requiredMark}> *</span> : null}
        <small>{hint}</small>
      </span>
      <textarea
        className={styles.textarea}
        data-testid={`video-param-${name}`}
        rows={name === 'prompt' ? 2 : 1}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        placeholder={name === 'prompt' ? '描述画面主体、动作、镜头与光线…' : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function ScalarField({ name, field, label, hint, value, disabled, onChange }: FieldProps) {
  const inputType = field.type === 'number' || field.type === 'integer' ? 'number' : 'text'
  return (
    <label className={styles.field} data-video-field="" data-testid={`video-field-${name}`}>
      <span className={styles.fieldLabel}>
        {label}
        {field.required ? <span className={styles.requiredMark}> *</span> : null}
      </span>
      <input
        className={styles.input}
        data-testid={`video-param-${name}`}
        type={inputType}
        step={field.type === 'integer' ? 1 : undefined}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className={styles.fieldHint}>{hint}</span>
    </label>
  )
}

function fieldHint(field: ModelParameterField) {
  const required = field.required ? '必填' : '可选'
  if (field.type === 'boolean' && typeof field.default === 'boolean')
    return required + (field.default ? ' · 默认开启' : ' · 默认关闭')
  if (field.type === 'enum' && typeof field.default === 'string') return required + ' · 默认 ' + field.default
  return textHint(field, required)
}

function textHint(field: ModelParameterField, required: string) {
  if (
    field.type === 'string' &&
    field.minLength === undefined &&
    field.maxLength !== undefined &&
    field.default === undefined
  )
    return required + ' · 最多 ' + field.maxLength + ' 个字符'
  return parameterFieldHint(field)
}

export function ParameterField({
  name,
  field,
  value,
  disabled,
  onChange,
}: {
  name: string
  field: ModelParameterField
  value: string | boolean | undefined
  disabled: boolean
  onChange: (value: string | boolean) => void
}) {
  const props: FieldProps = {
    name,
    field,
    label: name === 'fps' ? '帧率（帧/秒）' : parameterFieldLabel(name),
    hint: fieldHint(field),
    value,
    disabled,
    onChange,
  }
  if (field.type === 'boolean') return <CheckboxField {...props} />
  if (field.type === 'enum' && (name === 'duration' || name === 'durationSec'))
    return <DurationField {...props} />
  if (field.type === 'enum') return <EnumField {...props} />
  if (isLongTextField(name, field)) return <LongTextField {...props} />
  return <ScalarField {...props} />
}

export function ModelAccess({ policy }: { policy: VideoModelPolicy }) {
  return (
    <span className={styles.access}>
      {' '}
      <span
        className={policy.profile.available ? shared.okBadge : shared.dangerBadge}
        data-testid="video-model-status"
        data-available={String(policy.profile.available)}
      >
        {videoModelStatusText(policy.profile)}
      </span>
      <span>授权：{authorizationLabel(policy.profile.authorization)}</span>
    </span>
  )
}

export function SelectedModelInfo({ policy, showAccess }: { policy: VideoModelPolicy; showAccess: boolean }) {
  const roles =
    policy.roles.length === 0
      ? '不支持参考输入'
      : policy.roles.map((role) => VIDEO_REFERENCE_ROLE_LABELS[role]).join(' / ')
  const ratios = policy.aspectRatios.length === 0 ? '未声明' : policy.aspectRatios.join(' / ')
  return (
    <details className={styles.modelInfo} data-testid="video-model-info">
      <summary>模型能力 {showAccess && <ModelAccess policy={policy} />}</summary>
      <p className={styles.selectedLine}>
        当前模型：{policy.profile.displayName}（
        <code className={shared.codeText}>{policy.profile.profileKey}</code>）· 配置 v
        {policy.profile.configVersion} · {policy.profile.provider} / {policy.profile.modelId}
      </p>
      <p className={styles.modelMetaLine}>
        <span>参考角色：{roles}</span>
        <span>参考上限：{policy.maxReferences}</span>
        <span>数量上限：{policy.maxCount}</span>
        <span>比例：{ratios}</span>
        <span>声音参数：{policy.supportsAudio ? '支持' : '不支持'}</span>
      </p>
    </details>
  )
}

function ReferenceRoleField({
  reference,
  index,
  roles,
  disabled,
  onRoleChange,
}: {
  reference: VideoReferenceDraft
  index: number
  roles: readonly VideoReferenceRole[]
  disabled: boolean
  onRoleChange: (id: string, role: VideoReferenceRole) => void
}) {
  return (
    <label className={styles.field} data-video-field="">
      <span className={styles.fieldLabel}>参考角色 {index + 1}</span>
      <select
        className={styles.select}
        data-testid="video-reference-role"
        data-index={index}
        value={reference.role}
        disabled={disabled}
        onChange={(event) => onRoleChange(reference.id, event.target.value as VideoReferenceRole)}
      >
        {roles.map((role) => (
          <option key={role} value={role} title={videoRoleOptionLabel(role)}>
            {VIDEO_REFERENCE_ROLE_LABELS[role]}
          </option>
        ))}
      </select>
    </label>
  )
}

function ReferenceAssetField({
  reference,
  index,
  assets,
  disabled,
  onAssetChange,
}: {
  reference: VideoReferenceDraft
  index: number
  assets: readonly VideoAsset[]
  disabled: boolean
  onAssetChange: (id: string, assetId: string) => void
}) {
  return (
    <label className={styles.field} data-video-field="">
      <span className={styles.fieldLabel}>项目素材</span>
      <select
        className={styles.select}
        data-testid="video-reference-asset"
        data-index={index}
        value={reference.assetId}
        disabled={disabled}
        onChange={(event) => onAssetChange(reference.id, event.target.value)}
      >
        <option value="">请选择项目素材</option>
        {assets.map((asset) => (
          <option key={asset.id} value={asset.id}>
            {videoAssetOptionLabel(asset)}
            {asset.status === 'active' ? '' : ` · ${asset.status}`}
          </option>
        ))}
      </select>
    </label>
  )
}

function ReferenceRow({
  policy,
  reference,
  index,
  assets,
  disabled,
  onRoleChange,
  onAssetChange,
  onRemove,
}: {
  policy: VideoModelPolicy
  reference: VideoReferenceDraft
  index: number
  assets: readonly VideoAsset[]
  disabled: boolean
  onRoleChange: (id: string, role: VideoReferenceRole) => void
  onAssetChange: (id: string, assetId: string) => void
  onRemove: (id: string) => void
}) {
  return (
    <li
      className={styles.referenceRow}
      data-video-reference-row=""
      data-testid="video-reference-row"
      data-index={index}
      data-role={reference.role}
      data-asset-id={reference.assetId}
    >
      <ReferenceRoleField
        reference={reference}
        index={index}
        roles={policy.roles}
        disabled={disabled}
        onRoleChange={onRoleChange}
      />
      <ReferenceAssetField
        reference={reference}
        index={index}
        assets={assets}
        disabled={disabled}
        onAssetChange={onAssetChange}
      />
      <button
        type="button"
        className={shared.ghostButton}
        aria-label={`移除参考输入 ${index + 1}`}
        data-testid="video-reference-remove"
        data-index={index}
        disabled={disabled}
        onClick={() => onRemove(reference.id)}
      >
        移除
      </button>
    </li>
  )
}

export function ReferenceRows({
  policy,
  draft,
  assets,
  disabled,
  onRoleChange,
  onAssetChange,
  onRemove,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  assets: readonly VideoAsset[]
  disabled: boolean
  onRoleChange: (id: string, role: VideoReferenceRole) => void
  onAssetChange: (id: string, assetId: string) => void
  onRemove: (id: string) => void
}) {
  if (!draft.references.length) return null
  return (
    <ul className={styles.referenceList} data-video-reference-list="" data-testid="video-references">
      {draft.references.map((reference, index) => (
        <ReferenceRow
          key={reference.id}
          policy={policy}
          reference={reference}
          index={index}
          assets={assets}
          disabled={disabled}
          onRoleChange={onRoleChange}
          onAssetChange={onAssetChange}
          onRemove={onRemove}
        />
      ))}
    </ul>
  )
}
