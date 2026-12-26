'use client'

import { useEffect, useState } from 'react'
import type { PanoramaView } from './panorama-view.ts'
import type { ParseResult } from '../../../lib/camera/validation.ts'
import styles from './PanoramaLab.module.css'

type ViewInputsProps = {
  view: PanoramaView
  onApply: (input: unknown) => ParseResult<PanoramaView>
  onZoom: (fovDelta: number) => void
}

type InputFeedback = { state: 'info' | 'ok' | 'error'; text: string }

function parseText(raw: string): number {
  const trimmed = raw.trim()
  return trimmed.length === 0 ? Number.NaN : Number(trimmed)
}

function ViewInputField(props: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>{props.label}</span>
      <input
        className={styles.input}
        type="text"
        inputMode="decimal"
        data-testid={props.id}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  )
}

export function PanoramaViewInputs(props: ViewInputsProps) {
  const [yaw, setYaw] = useState(String(props.view.yaw))
  const [pitch, setPitch] = useState(String(props.view.pitch))
  const [fov, setFov] = useState(String(props.view.fov))
  const [feedback, setFeedback] = useState<InputFeedback>({
    state: 'info',
    text: '视角按当前图源保存在本机浏览器；非法数值会被拒绝且不覆盖旧记录。',
  })

  useEffect(() => {
    setYaw(String(props.view.yaw))
    setPitch(String(props.view.pitch))
    setFov(String(props.view.fov))
  }, [props.view])

  const handleApply = (): void => {
    const candidate = { yaw: parseText(yaw), pitch: parseText(pitch), fov: parseText(fov) }
    const result = props.onApply(candidate)
    if (!result.ok) {
      setFeedback({ state: 'error', text: `拒绝视角参数：${result.reason}；旧记录保持不变` })
      return
    }
    setFeedback({
      state: 'ok',
      text: `已应用视角：yaw ${result.value.yaw}° · pitch ${result.value.pitch}° · fov ${result.value.fov}°`,
    })
  }

  return (
    <div className={styles.controlBlock}>
      <div className={styles.blockTitle}>精确视角与缩放</div>
      <div className={styles.viewFields}>
        <ViewInputField id="view-yaw-input" label="yaw 水平" value={yaw} onChange={setYaw} />
        <ViewInputField id="view-pitch-input" label="pitch 俯仰" value={pitch} onChange={setPitch} />
        <ViewInputField id="view-fov-input" label="fov 视场" value={fov} onChange={setFov} />
      </div>
      <div className={styles.actionRow}>
        <button type="button" className={styles.primaryButton} data-testid="view-apply" onClick={handleApply}>
          应用视角参数
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="panorama-zoom-in"
          onClick={() => props.onZoom(-10)}
        >
          放大 +
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="panorama-zoom-out"
          onClick={() => props.onZoom(10)}
        >
          缩小 −
        </button>
      </div>
      <p className={styles.status} data-testid="view-apply-message" data-state={feedback.state}>
        {feedback.text}
      </p>
    </div>
  )
}
