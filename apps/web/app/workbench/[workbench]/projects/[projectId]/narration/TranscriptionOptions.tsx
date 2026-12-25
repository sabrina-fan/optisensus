'use client'

import { ParameterFields } from '../../../../settings/models/ModelMemberFields.tsx'
import { keywordCounts, speechEditableFields } from '../../../../../../lib/jm-transcription-form.ts'
import { unavailableReasonLabel } from '../../../../../../lib/model-settings-model.ts'
import type { SpeechTranscriptionModelState } from './use-speech-transcription-model.ts'
import styles from './transcription.module.css'

function modelOptionLabel(profile: SpeechTranscriptionModelState['profiles'][number]): string {
  const suffix = profile.available ? '' : `（不可用：${unavailableReasonLabel(profile.unavailableReason)}）`
  return `${profile.displayName}（${profile.profileKey}）· ${profile.provider}/${profile.modelId}${suffix}`
}

function ModelSelect({ model, disabled }: { model: SpeechTranscriptionModelState; disabled: boolean }) {
  return (
    <label className={styles.field}>
      <span>语音转写模型（SH-004 能力）</span>
      <select
        className={styles.select}
        data-testid="transcription-model-select"
        value={model.selectedKey}
        disabled={disabled}
        onChange={(event) => model.selectProfile(event.target.value)}
      >
        {model.selectedKey === '' ? (
          <option value="" disabled>
            请选择模型配置
          </option>
        ) : null}
        {model.profiles.map((profile) => (
          <option key={profile.profileKey} value={profile.profileKey} disabled={!profile.available}>
            {modelOptionLabel(profile)}
          </option>
        ))}
      </select>
    </label>
  )
}

function SelectedProfile({ model, disabled }: { model: SpeechTranscriptionModelState; disabled: boolean }) {
  const selected = model.selectedProfile
  if (!selected) return null
  return (
    <div
      className={styles.profileBox}
      data-testid="transcription-model-profile"
      data-profile-key={selected.profileKey}
      data-purpose={selected.purpose}
      data-provider={selected.provider}
      data-model-id={selected.modelId}
      data-available={selected.available ? 'true' : 'false'}
    >
      <p className={styles.metaText}>
        {selected.displayName}（{selected.profileKey}）· 用途 {selected.purpose} · 可用性{' '}
        {selected.available ? '可用' : unavailableReasonLabel(selected.unavailableReason)}
      </p>
      <ParameterFields
        fields={speechEditableFields(selected.parameters)}
        values={model.parameterValues}
        disabled={disabled || !selected.available}
        onChange={model.setParameterValue}
      />
    </div>
  )
}

function ModeAndKeywords({ model, disabled }: { model: SpeechTranscriptionModelState; disabled: boolean }) {
  const counts = keywordCounts(model.keywords)
  return (
    <>
      <label className={styles.field}>
        <span>识别模式</span>
        <select
          className={styles.select}
          data-testid="transcription-mode-select"
          value={model.transcribeModel}
          disabled={disabled}
          onChange={(event) => model.setTranscribeModel(event.target.value)}
        >
          <option value="small">small（更快）</option>
          <option value="medium">medium（更准）</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>热词（可选，人名、地名、品牌和专业词）</span>
        <textarea
          className={styles.textarea}
          data-testid="transcription-keywords-input"
          rows={2}
          value={model.keywords}
          disabled={disabled}
          placeholder="用逗号或换行分隔，最多 600 字、60 个"
          onChange={(event) => model.setKeywords(event.target.value)}
        />
        <span className={styles.metaText} data-testid="transcription-keywords-count">
          已输入 {counts.chars}/600 字 · {counts.count}/60 个热词
        </span>
      </label>
    </>
  )
}

function ModelUnavailable() {
  return (
    <p className={styles.warningBox} data-testid="transcription-model-unavailable">
      当前模型配置均不可用（停用、撤销或过期），无法开始转写。
    </p>
  )
}

export function TranscriptionOptions({
  model,
  disabled,
}: {
  model: SpeechTranscriptionModelState
  disabled: boolean
}) {
  if (model.loading) {
    return (
      <p className={styles.metaText} data-testid="transcription-model-loading">
        正在加载语音转写模型能力…
      </p>
    )
  }
  if (model.error) {
    return (
      <p className={styles.noticeError} data-testid="transcription-model-error" role="alert">
        {model.error}
      </p>
    )
  }
  if (model.profiles.length === 0) {
    return (
      <p className={styles.warningBox} data-testid="transcription-model-empty">
        当前工作空间暂无 speech.transcribe 模型配置，请先在 SH-004 中发布并授权模型。
      </p>
    )
  }
  const availableCount = model.profiles.filter((profile) => profile.available).length
  return (
    <div className={styles.options}>
      <ModelSelect model={model} disabled={disabled} />
      <SelectedProfile model={model} disabled={disabled} />
      {availableCount === 0 ? <ModelUnavailable /> : null}
      <ModeAndKeywords model={model} disabled={disabled} />
    </div>
  )
}
