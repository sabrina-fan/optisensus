import { prefixedPrompt } from '../../../lib/ic-generation-prompt.ts'
import type { EditTarget } from '../../../lib/image-creation-edit.ts'
import { ImageEditPreview } from '../../../lib/image-creation-mask.tsx'
import { useState } from 'react'
import styles from './CanvasArchive.module.css'

export function CanvasAngle({
  target,
  system,
  submit,
}: {
  system: string
  target: EditTarget
  submit: (prompt: string, title: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [yaw, setYaw] = useState(0)
  const [pitch, setPitch] = useState(9)
  const [distance, setDistance] = useState(4.8)
  const [wide, setWide] = useState(false)
  const rotation = yaw === 0 ? '正面视角' : `向${yaw < 0 ? '左' : '右'}旋转 ${Math.abs(yaw)} 度`
  const elevation = pitch === 0 ? '水平视角' : `${pitch < 0 ? '仰' : '俯'}视 ${Math.abs(pitch)} 度`
  const title = `AI 多角度：${rotation}，${elevation}，镜头距离 ${distance.toFixed(1)}，${wide ? '广角' : '标准'}镜头`
  const prompt = `基于参考图重新生成同一主体的新视角，保持主体、颜色、材质和画面风格一致，不要只做透视变形。${title}。`
  const zoom = 1.08 - distance * 0.035 - (wide ? 0.08 : 0)
  const transform = `perspective(520px) rotateY(${-yaw * 0.45}deg) rotateX(${pitch * 0.35}deg) scale(${Math.max(0.72, zoom)})`
  if (!open)
    return (
      <button type="button" className={styles.button} onClick={() => setOpen(true)}>
        改视角
      </button>
    )
  return (
    <div className={styles.fieldGroup}>
      <ImageEditPreview source={target} transform={transform} />
      <div className={styles.inlineControls}>
        <Degree label="左右角度" value={yaw} limit={60} change={setYaw} />
        <Degree label="俯仰角度" value={pitch} limit={45} change={setPitch} />
        <label>
          镜头距离 {distance.toFixed(1)}
          <input
            type="range"
            min="1"
            max="10"
            step="0.1"
            value={distance}
            onChange={(e) => setDistance(e.target.valueAsNumber)}
          />
        </label>
        <label>
          <input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} />
          广角
        </label>
      </div>
      <p className={styles.status}>{prefixedPrompt(prompt, system)}</p>
      <div className={styles.inlineControls}>
        <button type="button" className={styles.button} onClick={() => setOpen(false)}>
          取消
        </button>
        <button type="button" className={styles.primaryButton} onClick={() => submit(prompt, title)}>
          确认改视角
        </button>
      </div>
    </div>
  )
}

function Degree({
  label,
  value,
  limit,
  change,
}: {
  label: string
  value: number
  limit: number
  change: (v: number) => void
}) {
  return (
    <label>
      {label} {value}°
      <input
        type="range"
        min={-limit}
        max={limit}
        value={value}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
    </label>
  )
}
