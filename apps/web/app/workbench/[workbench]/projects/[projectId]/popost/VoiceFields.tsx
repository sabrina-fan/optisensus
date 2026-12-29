'use client'

import { useEffect, useState } from 'react'
import type { PopostVoice } from '../../../../../../lib/popost-types.ts'
import styles from './popost.module.css'

function parseParameters(text: string): { ok: true; value: Record<string, unknown> } | { ok: false } {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return { ok: true, value: parsed as Record<string, unknown> }
    }
    return { ok: false }
  } catch {
    return { ok: false }
  }
}

function ParametersInput({
  parameters,
  disabled,
  onChange,
}: {
  parameters: Record<string, unknown>
  disabled: boolean
  onChange: (parameters: Record<string, unknown>) => void
}) {
  const [paramsText, setParamsText] = useState(() => JSON.stringify(parameters))
  const [paramsError, setParamsError] = useState(false)
  useEffect(() => {
    setParamsText(JSON.stringify(parameters))
    setParamsError(false)
  }, [parameters])
  function changeParameters(text: string): void {
    setParamsText(text)
    const parsed = parseParameters(text)
    setParamsError(!parsed.ok)
    if (parsed.ok) onChange(parsed.value)
  }
  return (
    <label className={styles.field}>
      <span>语音参数 JSON</span>
      <input
        data-testid="popost-voice-parameters-input"
        value={paramsText}
        disabled={disabled}
        onChange={(event) => changeParameters(event.target.value)}
        aria-invalid={paramsError}
      />
      {paramsError ? (
        <em className={styles.fieldError} data-testid="popost-voice-parameters-error">
          参数需为 JSON 对象
        </em>
      ) : null}
    </label>
  )
}

export function VoiceFields({
  toggle,
  voice,
  disabled,
  onChange,
}: {
  toggle: (enabled: boolean) => void
  voice: PopostVoice
  disabled: boolean
  onChange: (patch: Partial<PopostVoice>) => void
}) {
  return (
    <div className={styles.fieldGrid}>
      <label className={styles.checkbox}>
        <input
          type="checkbox"
          data-testid="popost-voice-enabled"
          checked={voice.enabled}
          disabled={disabled}
          onChange={(event) => toggle(event.target.checked)}
        />
        开启旁白（有上传配音的镜头保留原音轨）
      </label>
      <label className={styles.field}>
        <span>授权音色</span>
        <input
          data-testid="popost-voice-input"
          value={voice.voice ?? ''}
          disabled={disabled || !voice.enabled}
          onChange={(event) => onChange({ voice: event.target.value || null })}
          placeholder="authorized-voice-a"
        />
      </label>
      <label className={styles.field}>
        <span>语音模型配置</span>
        <input
          data-testid="popost-profilekey-input"
          value={voice.profileKey ?? ''}
          disabled={disabled || !voice.enabled}
          onChange={(event) => onChange({ profileKey: event.target.value || null })}
          placeholder="synthesis-default"
        />
      </label>
      <ParametersInput
        parameters={voice.parameters}
        disabled={disabled || !voice.enabled}
        onChange={(parameters) => onChange({ parameters })}
      />
    </div>
  )
}
