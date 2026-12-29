'use client'

import type { PopostScene } from '../../../../../../lib/popost-types.ts'
import styles from './popost.module.css'

function scenePatch(name: string, value: string): Partial<PopostScene> {
  if (name === 'seconds') {
    const seconds = Number(value)
    return { seconds: Number.isFinite(seconds) ? seconds : 0 }
  }
  if (name === 'visualVersionId' || name === 'audioVersionId') {
    const trimmed = value.trim()
    return { [name]: trimmed.length > 0 ? trimmed : null }
  }
  if (name === 'narration') {
    return { narration: value.trim().length > 0 ? value : null }
  }
  return { [name]: value }
}

type SceneEditorProps = {
  scene: PopostScene
  index: number
  disabled: boolean
  onChange: (patch: Partial<PopostScene>) => void
}

function SceneTextField({
  testId,
  label,
  value,
  disabled,
  placeholder,
  onChange,
}: {
  testId: string
  label: string
  value: string
  disabled: boolean
  placeholder?: string
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        data-testid={testId}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function SceneTextFields({ scene, index, disabled, onChange }: SceneEditorProps) {
  const id = (name: string) => `popost-scene-${index}-${name}`
  return (
    <>
      <SceneTextField
        testId={id('heading')}
        label="标题"
        value={scene.heading}
        disabled={disabled}
        onChange={(value) => onChange(scenePatch('heading', value))}
      />
      <SceneTextField
        testId={id('body')}
        label="正文"
        value={scene.body}
        disabled={disabled}
        onChange={(value) => onChange(scenePatch('body', value))}
      />
      <SceneTextField
        testId={id('narration')}
        label="旁白（留空按标题正文拼接）"
        value={scene.narration ?? ''}
        disabled={disabled}
        onChange={(value) => onChange(scenePatch('narration', value))}
      />
    </>
  )
}

function SceneMediaFields({ scene, index, disabled, onChange }: SceneEditorProps) {
  const id = (name: string) => `popost-scene-${index}-${name}`
  return (
    <>
      <label className={styles.field}>
        <span>基础时长（秒）</span>
        <input
          data-testid={id('seconds')}
          type="number"
          min={0.5}
          max={30}
          step={0.5}
          value={scene.seconds}
          disabled={disabled}
          onChange={(event) => onChange(scenePatch('seconds', event.target.value))}
        />
      </label>
      <SceneTextField
        testId={id('visual')}
        label="视觉素材版本 ID（可选）"
        value={scene.visualVersionId ?? ''}
        disabled={disabled}
        placeholder="av_..."
        onChange={(value) => onChange(scenePatch('visualVersionId', value))}
      />
      <SceneTextField
        testId={id('audio')}
        label="上传配音版本 ID（可选）"
        value={scene.audioVersionId ?? ''}
        disabled={disabled}
        placeholder="留空则按授权音色合成"
        onChange={(value) => onChange(scenePatch('audioVersionId', value))}
      />
    </>
  )
}

export function SceneFields({
  scene,
  index,
  disabled,
  active,
  select,
  canRemove,
  onChange,
  onRemove,
}: SceneEditorProps & { canRemove: boolean; onRemove: () => void; active: boolean; select: () => void }) {
  return (
    <article
      className={styles.sceneCard}
      data-active={active}
      onFocus={select}
      data-testid="popost-scene-item"
      data-index={index}
    >
      <header className={styles.sceneHead}>
        <button type="button" className={styles.scenePick} aria-pressed={active} onClick={select}>
          镜头 {index + 1}
        </button>
        <button
          type="button"
          className={styles.smallButton}
          data-testid={`popost-remove-scene-${index}`}
          disabled={disabled || !canRemove}
          onClick={onRemove}
        >
          移除镜头
        </button>
      </header>
      <div className={styles.fieldGrid}>
        <SceneTextFields scene={scene} index={index} disabled={disabled} onChange={onChange} />
        <SceneMediaFields scene={scene} index={index} disabled={disabled} onChange={onChange} />
      </div>
    </article>
  )
}
