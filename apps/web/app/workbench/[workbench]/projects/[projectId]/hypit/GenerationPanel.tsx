'use client'

import { videoDurationValues } from '../../../../../../lib/hypit.ts'
import type { ModelParameterField } from '../../../../../../lib/model-settings-model.ts'
import type { VideoModelPolicy } from '../../../../../../lib/video-generation-types.ts'
import styles from './studio.module.css'
import type { StudioController } from './use-studio.ts'

function numericDuration(field: ModelParameterField, raw: string): number | null {
  if (raw.trim().length === 0) return null
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) return null
  if (field.type === 'integer' && !Number.isSafeInteger(value)) return null
  if (field.min !== undefined && value < field.min) return null
  if (field.max !== undefined && value > field.max) return null
  return value
}

function EnumDuration({ state, values }: { state: StudioController; values: number[] }) {
  const value = state.draft.videoSeconds
  return (
    <label>
      成片时长（秒）
      <select
        value={value === null ? '' : String(value)}
        onChange={(event) => {
          const next = Number(event.target.value)
          state.setVideoSeconds(Number.isFinite(next) && next > 0 ? next : null)
        }}
      >
        <option value="">选择时长</option>
        {values.map((seconds) => (
          <option key={seconds} value={seconds}>
            {seconds}
          </option>
        ))}
      </select>
    </label>
  )
}

function NumericDuration({ state, field }: { state: StudioController; field: ModelParameterField }) {
  return (
    <label>
      成片时长（秒）
      <input
        type="number"
        min={field.min ?? 1}
        max={field.max}
        step={field.type === 'integer' ? 1 : 'any'}
        value={state.draft.videoSeconds ?? ''}
        onChange={(event) => state.setVideoSeconds(numericDuration(field, event.target.value))}
      />
    </label>
  )
}

function DurationField({ state, policy }: { state: StudioController; policy: VideoModelPolicy }) {
  const field = policy.profile.parameters.duration
  if (!field) return null
  if (field.type === 'enum') return <EnumDuration state={state} values={videoDurationValues(policy)} />
  if (field.type === 'integer' || field.type === 'number') {
    return <NumericDuration state={state} field={field} />
  }
  return null
}

function ModelField({ state }: { state: StudioController }) {
  return (
    <label>
      视频模型
      <select value={state.draft.model} onChange={(event) => state.selectModel(event.target.value)}>
        <option value="">选择视频模型</option>
        {state.items.policies.map(({ profile }) => (
          <option key={profile.profileKey} value={profile.profileKey}>
            {profile.displayName}
          </option>
        ))}
      </select>
    </label>
  )
}

function RatioField({ state, policy }: { state: StudioController; policy: VideoModelPolicy | undefined }) {
  return (
    <label>
      画面比例
      <select
        value={state.draft.ratio}
        disabled={!policy || policy.aspectRatios.length === 0}
        onChange={(event) => state.setRatio(event.target.value)}
      >
        <option value="">模型默认</option>
        {policy?.aspectRatios.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </label>
  )
}

function ReferenceField({
  state,
  policy,
}: {
  state: StudioController
  policy: VideoModelPolicy | undefined
}) {
  return (
    <label>
      <input
        type="checkbox"
        disabled={!policy?.roles.includes('video_reference')}
        checked={state.draft.reference}
        onChange={(event) => state.setReference(event.target.checked)}
      />
      使用原片作为参考视频
    </label>
  )
}

function GenerateAction({
  state,
  policy,
}: {
  state: StudioController
  policy: VideoModelPolicy | undefined
}) {
  return (
    <button
      type="button"
      className="os-button os-button--primary"
      disabled={!policy || state.taskPending}
      onClick={() => void state.query(true)}
    >
      生成视频
    </button>
  )
}

export function GenerationPanel({ state }: { state: StudioController }) {
  const policy = state.items.policies.find((item) => item.profile.profileKey === state.draft.model)
  return (
    <section className={styles.panel} aria-labelledby="hypit-generation-title">
      <h2 id="hypit-generation-title">视频生成</h2>
      <ModelField state={state} />
      <RatioField state={state} policy={policy} />
      {policy ? <DurationField state={state} policy={policy} /> : null}
      <ReferenceField state={state} policy={policy} />
      <small>{state.draft.reference ? '发送原片和提示词' : '仅发送提示词'}，生成按所选视频模型计费。</small>
      <GenerateAction state={state} policy={policy} />
    </section>
  )
}
