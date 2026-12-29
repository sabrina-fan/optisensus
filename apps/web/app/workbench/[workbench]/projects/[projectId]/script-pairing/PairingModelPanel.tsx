'use client'

import { unavailableReasonLabel } from '../../../../../../lib/model-settings-model.ts'
import { ParameterFields } from '../../../../settings/models/ModelMemberFields.tsx'
import type { ScriptPairingModelState } from './use-script-pairing-model.ts'
import styles from './script-pairing.module.css'

function optionLabel(profile: ScriptPairingModelState['capabilities'][number]): string {
  const suffix = profile.available ? '' : `（不可用：${unavailableReasonLabel(profile.unavailableReason)}）`
  return `${profile.displayName} · ${profile.provider}/${profile.modelId}${suffix}`
}

function ModelSelect({ model, disabled }: { model: ScriptPairingModelState; disabled: boolean }) {
  const selected = model.selectedProfile
  return (
    <>
      <label className={styles.field}>
        <span>语音转写模型</span>
        <select
          className={styles.select}
          data-testid="pairing-model-select"
          value={model.selectedKey}
          disabled={disabled}
          onChange={(event) => model.selectProfile(event.target.value)}
        >
          {model.selectedKey === '' ? (
            <option value="" disabled>
              请选择模型配置
            </option>
          ) : null}
          {model.capabilities.map((profile) => (
            <option key={profile.profileKey} value={profile.profileKey} disabled={!profile.available}>
              {optionLabel(profile)}
            </option>
          ))}
        </select>
      </label>
      {selected ? (
        <div
          className={styles.modelFields}
          data-testid="pairing-model-profile"
          data-profile-key={selected.profileKey}
          data-purpose={selected.purpose}
          data-provider={selected.provider}
          data-model-id={selected.modelId}
        >
          <p className={styles.note}>
            {selected.displayName} ·
            {selected.available ? '可用' : unavailableReasonLabel(selected.unavailableReason)}
          </p>
          <details className={styles.hint}>
            <summary>核验转写模型配置</summary>配置标识：{selected.profileKey} · 用途：{selected.purpose}
          </details>
          <ParameterFields
            fields={selected.parameters}
            values={model.values}
            disabled={disabled || !selected.available}
            onChange={model.updateValue}
          />
        </div>
      ) : null}
    </>
  )
}

function ModelStatus({ model, canWrite }: { model: ScriptPairingModelState; canWrite: boolean }) {
  if (model.loading) {
    return (
      <p className={styles.note} data-testid="pairing-model-loading">
        正在加载语音转写模型能力…
      </p>
    )
  }
  if (model.error) {
    return (
      <p className={styles.errorBox} data-testid="pairing-model-error" role="alert">
        {model.error}
      </p>
    )
  }
  if (model.capabilities.length === 0) {
    return (
      <p className={styles.warningBox} data-testid="pairing-model-empty">
        {canWrite
          ? '当前工作空间暂无语音转写模型，请先在模型设置中发布并授权。'
          : '暂无已授权的语音转写模型。'}
      </p>
    )
  }
  return null
}

function ModelReady({ model, disabled }: { model: ScriptPairingModelState; disabled: boolean }) {
  if (model.loading || model.error || model.capabilities.length === 0) return null
  const availableCount = model.capabilities.filter((profile) => profile.available).length
  return (
    <>
      <ModelSelect model={model} disabled={disabled} />
      {availableCount === 0 ? (
        <p className={styles.warningBox} data-testid="pairing-model-unavailable">
          当前模型配置均不可用（停用、撤销或过期），无法提交缺稿转写。
        </p>
      ) : null}
    </>
  )
}

export function PairingModelPanel({
  model,
  canWrite,
  busy,
}: {
  model: ScriptPairingModelState
  canWrite: boolean
  busy: boolean
}) {
  const disabled = !canWrite || busy
  const fields = (
    <>
      <ModelStatus model={model} canWrite={canWrite} />
      <ModelReady model={model} disabled={disabled} />
    </>
  )
  return (
    <section className={styles.panel} data-testid="pairing-model-panel">
      {canWrite ? (
        <>
          <h2>转写设置</h2>
          {fields}
        </>
      ) : (
        <details
          onToggle={(event) => {
            if (event.currentTarget.open) model.inspect()
          }}
        >
          <summary>查看转写设置</summary>
          {fields}
        </details>
      )}
    </section>
  )
}
