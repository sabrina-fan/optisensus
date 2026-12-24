'use client'

import { useState, type FormEvent } from 'react'
import {
  configFromForm,
  emptyConfigForm,
  formatConfigForm,
  type ConfigFormValues,
  type ModelConfig,
  type ModelConfigInput,
} from '../../../../lib/model-settings-model.ts'
import styles from './ModelSettingsPanel.module.css'

export type ProfileFormSubmission = {
  profileKey?: string
  purpose?: string
  displayName?: string
  config: ModelConfigInput
}

type FormProps = {
  mode: 'create' | 'edit'
  profileKey?: string
  initialDisplayName?: string
  initialPurpose?: string
  initialConfig?: ModelConfig
  busy: boolean
  onSubmit: (submission: ProfileFormSubmission) => void
  onCancel: () => void
}

type FieldProps = {
  label: string
  value: string
  testId: string
  disabled: boolean
  placeholder?: string
  onChange: (value: string) => void
}

function TextField({ label, value, testId, disabled, placeholder, onChange }: FieldProps) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        className={styles.input}
        data-testid={testId}
        value={value}
        disabled={disabled}
        placeholder={placeholder ?? ''}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

type AreaProps = {
  label: string
  value: string
  testId: string
  disabled: boolean
  onChange: (value: string) => void
}

function JsonArea({ label, value, testId, disabled, onChange }: AreaProps) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <textarea
        className={styles.textarea}
        data-testid={testId}
        value={value}
        disabled={disabled}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function ConfigRefFields({
  values,
  disabled,
  onChange,
}: {
  values: ConfigFormValues
  disabled: boolean
  onChange: (key: keyof ConfigFormValues, value: string) => void
}) {
  return (
    <div className={styles.grid}>
      <TextField
        label="供应商"
        value={values.provider}
        testId="model-config-provider"
        disabled={disabled}
        placeholder="例如 http 或 mock"
        onChange={(value) => onChange('provider', value)}
      />
      <TextField
        label="模型 ID"
        value={values.modelId}
        testId="model-config-model-id"
        disabled={disabled}
        onChange={(value) => onChange('modelId', value)}
      />
      <TextField
        label="凭据别名"
        value={values.credentialAlias}
        testId="model-config-credential-alias"
        disabled={disabled}
        onChange={(value) => onChange('credentialAlias', value)}
      />
      <TextField
        label="模型能力（逗号分隔）"
        value={values.capabilities}
        testId="model-config-capabilities"
        disabled={disabled}
        onChange={(value) => onChange('capabilities', value)}
      />
    </div>
  )
}

function ConfigLimitFields({
  values,
  disabled,
  onChange,
}: {
  values: ConfigFormValues
  disabled: boolean
  onChange: (key: keyof ConfigFormValues, value: string) => void
}) {
  return (
    <div className={styles.grid}>
      <TextField
        label="限流请求上限（可选）"
        value={values.rateLimitMax}
        testId="model-config-rate-max"
        disabled={disabled}
        onChange={(value) => onChange('rateLimitMax', value)}
      />
      <TextField
        label="限流窗口毫秒（可选）"
        value={values.rateLimitWindow}
        testId="model-config-rate-window"
        disabled={disabled}
        onChange={(value) => onChange('rateLimitWindow', value)}
      />
    </div>
  )
}

function ConfigFields({
  values,
  disabled,
  onChange,
}: {
  values: ConfigFormValues
  disabled: boolean
  onChange: (key: keyof ConfigFormValues, value: string) => void
}) {
  return (
    <>
      <ConfigRefFields values={values} disabled={disabled} onChange={onChange} />
      <ConfigLimitFields values={values} disabled={disabled} onChange={onChange} />
      <JsonArea
        label="供应商选项（JSON 对象，不得含密钥）"
        value={values.providerOptions}
        testId="model-config-provider-options"
        disabled={disabled}
        onChange={(value) => onChange('providerOptions', value)}
      />
      <JsonArea
        label="参数定义与默认值（JSON 对象）"
        value={values.parameters}
        testId="model-config-parameters"
        disabled={disabled}
        onChange={(value) => onChange('parameters', value)}
      />
    </>
  )
}

function CreateIdentityFields({
  profileKey,
  purpose,
  displayName,
  disabled,
  onChange,
}: {
  profileKey: string
  purpose: string
  displayName: string
  disabled: boolean
  onChange: (field: 'profileKey' | 'purpose' | 'displayName', value: string) => void
}) {
  return (
    <div className={styles.grid}>
      <TextField
        label="配置键"
        value={profileKey}
        testId="model-create-key"
        disabled={disabled}
        placeholder="例如 chat-default"
        onChange={(value) => onChange('profileKey', value)}
      />
      <TextField
        label="用途"
        value={purpose}
        testId="model-create-purpose"
        disabled={disabled}
        placeholder="例如 text.generate"
        onChange={(value) => onChange('purpose', value)}
      />
      <TextField
        label="显示名"
        value={displayName}
        testId="model-create-display-name"
        disabled={disabled}
        onChange={(value) => onChange('displayName', value)}
      />
    </div>
  )
}

function submissionOf(
  mode: 'create' | 'edit',
  identity: { profileKey: string; purpose: string; displayName: string },
  config: ModelConfigInput,
): ProfileFormSubmission {
  if (mode === 'edit') return { config }
  const displayName = identity.displayName.trim()
  return {
    profileKey: identity.profileKey.trim(),
    purpose: identity.purpose.trim(),
    ...(displayName ? { displayName } : {}),
    config,
  }
}

function useProfileFormState(props: FormProps) {
  const { mode, onSubmit, initialConfig } = props
  const [profileKey, setProfileKey] = useState('')
  const [purpose, setPurpose] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [values, setValues] = useState<ConfigFormValues>(() =>
    initialConfig ? formatConfigForm(initialConfig) : emptyConfigForm(),
  )
  const [error, setError] = useState<string | null>(null)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mode === 'create' && (!profileKey.trim() || !purpose.trim())) {
      setError('请填写配置键与用途')
      return
    }
    const config = configFromForm(values)
    if (!config.ok) {
      setError(config.message)
      return
    }
    setError(null)
    onSubmit(submissionOf(mode, { profileKey, purpose, displayName }, config.value))
  }

  function changeIdentity(field: 'profileKey' | 'purpose' | 'displayName', value: string) {
    if (field === 'profileKey') setProfileKey(value)
    else if (field === 'purpose') setPurpose(value)
    else setDisplayName(value)
  }

  return {
    mode,
    profileKey,
    purpose,
    displayName,
    values,
    error,
    submit,
    changeIdentity,
    changeConfig: (key: keyof ConfigFormValues, value: string) =>
      setValues((previous) => ({ ...previous, [key]: value })),
  }
}

export function ModelProfileForm(props: FormProps) {
  const { mode, profileKey, purpose, displayName, values, error, submit, changeIdentity, changeConfig } =
    useProfileFormState(props)
  const disabled = props.busy
  const testId =
    mode === 'create' ? 'model-profile-create-form' : `model-profile-edit-form-${props.profileKey}`
  return (
    <form className={styles.card} data-testid={testId} onSubmit={submit}>
      <div className={styles.cardHead}>
        <h4>{mode === 'create' ? '新建模型配置' : `编辑草稿 · ${props.profileKey}`}</h4>
      </div>
      {mode === 'create' ? (
        <CreateIdentityFields
          profileKey={profileKey}
          purpose={purpose}
          displayName={displayName}
          disabled={disabled}
          onChange={changeIdentity}
        />
      ) : null}
      <ConfigFields values={values} disabled={disabled} onChange={changeConfig} />
      {error ? (
        <p className={styles.noticeError} data-testid="model-form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button
          className={styles.primaryButton}
          data-testid="model-form-submit"
          type="submit"
          disabled={disabled}
        >
          {mode === 'create' ? '新建并保存草稿' : '保存草稿'}
        </button>
        <button
          className={styles.button}
          data-testid="model-form-cancel"
          type="button"
          disabled={disabled}
          onClick={props.onCancel}
        >
          取消
        </button>
      </div>
    </form>
  )
}
