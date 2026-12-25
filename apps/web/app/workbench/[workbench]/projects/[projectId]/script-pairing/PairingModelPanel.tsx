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
        <span>语音转写模型（SH-004 能力）</span>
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
            {selected.displayName}（{selected.profileKey}）· 用途 {selected.purpose} · 可用性{' '}
            {selected.available ? '可用' : unavailableReasonLabel(selected.unavailableReason)}
          </p>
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

function ModelStatus({ model }: { model: ScriptPairingModelState }) {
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
        当前工作空间暂无 speech.transcribe 模型配置，请先在 SH-004 中发布并授权模型。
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
  return (
    <section className={styles.panel} data-testid="pairing-model-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>缺稿转写</p>
          <h2>转写模型与参数</h2>
          <p className={styles.note}>
            不写死模型或供应商：从 SH-004 已发布的 speech.transcribe 能力选择配置并填写参数，提交到 MP-006
            转写网关。
          </p>
        </div>
      </div>
      <ModelStatus model={model} />
      <ModelReady model={model} disabled={disabled} />
    </section>
  )
}
