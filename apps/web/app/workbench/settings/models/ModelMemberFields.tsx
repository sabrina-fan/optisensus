'use client'

import {
  parameterConstraintLabels,
  unavailableReasonLabel,
  type ModelCapability,
  type ModelParameterField,
} from '../../../../lib/model-settings-model.ts'
import styles from './ModelSettingsPanel.module.css'

type InputProps = {
  name: string
  field: ModelParameterField
  value: string | boolean
  disabled: boolean
  onChange: (value: string | boolean) => void
}

function FieldLabel({ name, field }: { name: string; field: ModelParameterField }) {
  return (
    <span>
      {name}
      <small className={styles.metaText}>（{parameterConstraintLabels(field).join(' · ')}）</small>
    </span>
  )
}

function BooleanParameterInput({ name, field, value, disabled, onChange }: InputProps) {
  return (
    <label className={styles.checkboxLabel}>
      <input
        data-testid={`model-param-${name}`}
        type="checkbox"
        checked={value === true}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{name}</span>
      <span className={styles.metaText}>{parameterConstraintLabels(field).join(' · ')}</span>
    </label>
  )
}

function EnumParameterInput({ name, field, value, disabled, onChange }: InputProps) {
  return (
    <label className={styles.field}>
      <FieldLabel name={name} field={field} />
      <select
        className={styles.select}
        data-testid={`model-param-${name}`}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">未选择</option>
        {(field.enum ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  )
}

function TextParameterInput({ name, field, value, disabled, onChange }: InputProps) {
  const inputType = field.type === 'number' || field.type === 'integer' ? 'number' : 'text'
  return (
    <label className={styles.field}>
      <FieldLabel name={name} field={field} />
      <input
        className={styles.input}
        data-testid={`model-param-${name}`}
        type={inputType}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function ParameterInput(props: InputProps) {
  if (props.field.type === 'boolean') return <BooleanParameterInput {...props} />
  if (props.field.type === 'enum' && props.field.enum) return <EnumParameterInput {...props} />
  return <TextParameterInput {...props} />
}

export function ParameterFields({
  fields,
  values,
  disabled,
  onChange,
}: {
  fields: Record<string, ModelParameterField>
  values: Record<string, string | boolean>
  disabled: boolean
  onChange: (name: string, value: string | boolean) => void
}) {
  const entries = Object.entries(fields)
  if (entries.length === 0) {
    return <p className={styles.metaText}>该模型未定义可调参数。</p>
  }
  return (
    <div className={styles.grid}>
      {entries.map(([name, field]) => (
        <ParameterInput
          key={name}
          name={name}
          field={field}
          value={values[name] ?? (field.type === 'boolean' ? false : '')}
          disabled={disabled}
          onChange={(value) => onChange(name, value)}
        />
      ))}
    </div>
  )
}

function CapabilityBadges({ profile, isDefault }: { profile: ModelCapability; isDefault: boolean }) {
  return (
    <div className={styles.row}>
      <span className={profile.available ? styles.okBadge : styles.dangerBadge}>
        {profile.available ? '可用' : '不可用'}
      </span>
      <span className={styles.badge}>v{profile.configVersion}</span>
      {isDefault ? (
        <span className={styles.okBadge} data-testid={`model-profile-default-${profile.profileKey}`}>
          本工作台默认
        </span>
      ) : null}
      {profile.capabilities.map((capability) => (
        <span key={capability} className={styles.badge}>
          {capability}
        </span>
      ))}
    </div>
  )
}

function CapabilityOption({
  profile,
  isDefault,
  selected,
  disabled,
  onSelect,
}: {
  profile: ModelCapability
  isDefault: boolean
  selected: boolean
  disabled: boolean
  onSelect: () => void
}) {
  const blocked = disabled || !profile.available
  return (
    <label
      className={styles.option}
      data-testid="model-profile-option"
      data-profile-key={profile.profileKey}
      data-purpose={profile.purpose}
      data-available={profile.available ? 'true' : 'false'}
      data-config-version={profile.configVersion}
    >
      <input
        type="radio"
        name="model-member-profile"
        data-testid={`model-profile-radio-${profile.profileKey}`}
        checked={selected}
        disabled={blocked}
        onChange={onSelect}
      />
      <div className={styles.optionBody}>
        <div className={styles.optionTitle}>
          <span>{profile.displayName}</span>
          <code className={styles.code}>{profile.profileKey}</code>
        </div>
        <p className={styles.metaText}>
          {profile.provider} / {profile.modelId} · 用途 {profile.purpose}
          {profile.rateLimit
            ? ` · 限流 ${profile.rateLimit.maxRequests} 次 / ${profile.rateLimit.windowMs}ms`
            : ''}
        </p>
        <CapabilityBadges profile={profile} isDefault={isDefault} />
        {!profile.available ? (
          <p className={styles.noticeError} data-testid={`model-profile-unavailable-${profile.profileKey}`}>
            {unavailableReasonLabel(profile.unavailableReason)}
          </p>
        ) : null}
      </div>
    </label>
  )
}

export function CapabilityList({
  profiles,
  defaultKeys = [],
  selectedKey,
  disabled,
  onSelect,
}: {
  profiles: readonly ModelCapability[]
  defaultKeys?: readonly string[]
  selectedKey: string
  disabled: boolean
  onSelect: (profile: ModelCapability) => void
}) {
  if (profiles.length === 0) {
    return (
      <p className={styles.metaText} data-testid="model-profile-options-empty">
        当前没有可选择的模型配置。
      </p>
    )
  }
  return (
    <div className={styles.list} data-testid="model-profile-options">
      {profiles.map((profile) => (
        <CapabilityOption
          key={profile.profileKey}
          profile={profile}
          isDefault={defaultKeys.includes(profile.profileKey)}
          selected={selectedKey === profile.profileKey}
          disabled={disabled}
          onSelect={() => onSelect(profile)}
        />
      ))}
    </div>
  )
}
