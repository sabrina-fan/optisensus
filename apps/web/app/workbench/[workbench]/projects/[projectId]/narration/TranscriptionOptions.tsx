'use client'

import { ParameterFields } from '../../../../settings/models/ModelMemberFields.tsx'
import {
  HINT_CODEPOINT_LIMIT,
  keywordCounts,
  keywordMappingTargets,
  speechEditableFields,
  transcriptionModes,
} from '../../../../../../lib/jm-transcription-form.ts'
import { unavailableReasonLabel } from '../../../../../../lib/model-settings-model.ts'
import type { SpeechTranscriptionModelState } from './use-speech-transcription-model.ts'
import styles from './transcription.module.css'

function modelOptionLabel(profile: SpeechTranscriptionModelState['profiles'][number]): string {
  const suffix = profile.available ? '' : `（不可用：${unavailableReasonLabel(profile.unavailableReason)}）`
  return `${profile.displayName}（${profile.profileKey}）· ${profile.provider}/${profile.modelId}${suffix}`
}

type OptionProps = { model: SpeechTranscriptionModelState; disabled: boolean }

function ModelSelect({ model, disabled }: OptionProps) {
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

function SelectedProfile({ model, disabled }: OptionProps) {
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

function ModeSelect({ model, disabled }: OptionProps) {
  const modes = transcriptionModes(model.selectedProfile?.parameters ?? {})
  const modeSupported = modes.length > 0
  return (
    <label className={styles.field}>
      <span>识别模式</span>
      <select
        className={styles.select}
        data-testid="transcription-mode-select"
        data-supported={modeSupported ? 'true' : 'false'}
        value={model.transcribeModel}
        disabled={disabled || !modeSupported}
        onChange={(event) => model.setTranscribeModel(event.target.value)}
      >
        {modeSupported ? (
          modes.map((mode) => (
            <option key={mode} value={mode}>
              {mode === 'small' ? 'small（更快）' : 'medium（更准）'}
            </option>
          ))
        ) : model.transcribeModel === '' ? (
          <option value="">无可用识别模式</option>
        ) : (
          <option value={model.transcribeModel}>{model.transcribeModel}（使用模型默认）</option>
        )}
      </select>
      {!modeSupported ? (
        <span className={styles.metaText} data-testid="transcription-mode-unavailable">
          {model.transcribeModel === ''
            ? '当前档案无可用识别模式。small 和 medium 均不符合档案的枚举或长度限制，请更换模型或调整档案。'
            : '当前模型档案未声明识别模式参数，不会发送 small 或 medium；实际模式由档案决定。'}
        </span>
      ) : null}
    </label>
  )
}

function KeywordInput({ model, disabled }: OptionProps) {
  const counts = keywordCounts(model.keywords)
  const fields = model.selectedProfile?.parameters ?? {}
  const keywordTargets = keywordMappingTargets(fields)
  const keywordSupported = keywordTargets.length > 0
  const keywordNotes = keywordTargets.map((target) => {
    if (target === 'keywords') return '按 keywords 参数发送原始热词'
    if (target === 'prompt') {
      return `按原版初始提示写入 prompt 参数（单条最多 ${HINT_CODEPOINT_LIMIT} 码点）`
    }
    return `转换为“可能出现的词语：…”写入 hints 参数（单条最多 ${HINT_CODEPOINT_LIMIT} 码点）`
  })
  return (
    <label className={styles.field}>
      <span>热词（可选，人名、地名、品牌和专业词）</span>
      <textarea
        className={styles.textarea}
        data-testid="transcription-keywords-input"
        data-supported={keywordSupported ? 'true' : 'false'}
        rows={2}
        value={model.keywords}
        disabled={disabled || !keywordSupported}
        placeholder="用逗号或换行分隔，最多 600 字、60 个"
        onChange={(event) => model.setKeywords(event.target.value)}
      />
      <span className={styles.metaText} data-testid="transcription-keywords-count">
        已输入 {counts.chars}/600 字 · {counts.count}/60 个热词
      </span>
      <span className={styles.metaText} data-testid="transcription-keywords-support">
        {keywordSupported
          ? `当前模型支持热词：${keywordNotes.join('；')}。`
          : '当前模型档案不支持热词，热词不会发送；请清空热词或切换支持热词的模型。'}
      </span>
      {!keywordSupported && model.keywords.length > 0 && !disabled ? (
        <button
          className={styles.smallButton}
          type="button"
          data-testid="transcription-keywords-clear"
          onClick={() => model.setKeywords('')}
        >
          清空热词
        </button>
      ) : null}
    </label>
  )
}

function ModelUnavailable() {
  return (
    <p className={styles.warningBox} data-testid="transcription-model-unavailable">
      当前模型配置均不可用（停用、撤销或过期），无法开始转写。
    </p>
  )
}

export function TranscriptionOptions({ model, disabled }: OptionProps) {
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
      <ModeSelect model={model} disabled={disabled} />
      <KeywordInput model={model} disabled={disabled} />
    </div>
  )
}
