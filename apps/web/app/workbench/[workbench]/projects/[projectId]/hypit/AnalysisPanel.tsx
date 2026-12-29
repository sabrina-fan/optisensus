'use client'

import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import styles from './studio.module.css'
import type { StudioController } from './use-studio.ts'

const LANGUAGES = [
  { value: '', label: '关闭' },
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语' },
  { value: 'es', label: '西班牙语' },
] as const

const MODES = [
  { value: 'normal', label: '普通 · 1 秒' },
  { value: 'detailed', label: '详细 · 500 毫秒' },
  { value: 'original', label: '原片帧定位' },
] as const

function ChoiceSelect({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: string
  options: readonly { value: string; label: string }[]
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function ModelSelect({
  label,
  value,
  profiles,
  disabled,
  onChange,
}: {
  label: string
  value: string
  profiles: readonly ModelCapability[]
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">选择可用模型</option>
        {profiles.map((profile) => (
          <option key={profile.profileKey} value={profile.profileKey}>
            {profile.displayName}
          </option>
        ))}
      </select>
    </label>
  )
}

function AnalysisModels({ state }: { state: StudioController }) {
  const { draft, items, patch } = state
  const update = (field: 'vision' | 'director' | 'speech', value: string) =>
    patch({ [field]: value, run: '' })
  return (
    <div className={styles.fieldGrid}>
      <ModelSelect
        label="视觉模型"
        value={draft.vision}
        profiles={items.visionProfiles}
        onChange={(value) => update('vision', value)}
      />
      <ModelSelect
        label="导演模型"
        value={draft.director}
        profiles={items.profiles}
        onChange={(value) => update('director', value)}
      />
      <ModelSelect
        label="转写模型"
        value={draft.speech}
        profiles={items.speech}
        disabled={draft.language === ''}
        onChange={(value) => update('speech', value)}
      />
    </div>
  )
}

function TargetSeconds({ state }: { state: StudioController }) {
  const { draft, patch } = state
  return (
    <label>
      目标时长（秒）
      <input
        type="number"
        min={0}
        max={3600}
        value={draft.targetSeconds}
        onChange={(event) => {
          const value = Number(event.target.value)
          patch({ targetSeconds: Number.isFinite(value) ? Math.max(0, value) : 0, run: '' })
        }}
      />
    </label>
  )
}

function AnalysisAction({ state }: { state: StudioController }) {
  const { draft } = state
  const unavailable =
    !draft.source || !draft.vision || !draft.director || Boolean(draft.language && !draft.speech)
  return (
    <button
      type="button"
      className="os-button os-button--primary"
      disabled={unavailable}
      onClick={() => void state.analyze()}
    >
      {draft.run ? '继续分析' : '生成复刻方案'}
    </button>
  )
}

export function AnalysisPanel({ state }: { state: StudioController }) {
  const { draft, patch } = state
  return (
    <section className={styles.panel} aria-labelledby="hypit-analysis-title">
      <h2 tabIndex={-1} id="hypit-analysis-title">
        分析设置
      </h2>
      <ChoiceSelect
        label="抽帧间隔"
        value={draft.mode}
        options={MODES}
        onChange={(mode) => patch({ mode, run: '' })}
      />
      <ChoiceSelect
        label="语音转写"
        value={draft.language}
        options={LANGUAGES}
        onChange={(language) => patch({ language, run: '' })}
      />
      <AnalysisModels state={state} />
      <TargetSeconds state={state} />
      <small>抽帧会发送给视觉模型，分析可能计费。生成视频需另行确认。</small>
      <AnalysisAction state={state} />
    </section>
  )
}
