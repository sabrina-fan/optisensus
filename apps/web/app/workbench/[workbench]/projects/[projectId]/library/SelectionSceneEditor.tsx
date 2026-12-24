'use client'

import { ActionButton } from '@optisensus/ui'
import styles from './library.module.css'

export type SceneDraft = {
  id: string
  kind: string
  text: string
  from: string
  to: string
  speechText: string
}

const SCENE_KINDS = ['book', 'hook', 'end', 'explain', 'page', 'focus', 'proof'] as const

function nextId(): string {
  return crypto.randomUUID()
}

export function newSceneDraft(): SceneDraft {
  return { id: nextId(), kind: 'book', text: '翻页', from: '0', to: '30', speechText: '' }
}

function SceneSelectField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className={styles.field}>
      场景类型
      <select data-testid="scene-kind" value={value} onChange={(event) => onChange(event.target.value)}>
        {SCENE_KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {kind}
          </option>
        ))}
      </select>
    </label>
  )
}

function SceneInputField({
  label,
  testId,
  value,
  maxLength,
  onChange,
}: {
  label: string
  testId: string
  value: string
  maxLength?: number
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <input
        data-testid={testId}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function SceneNumberField({
  label,
  testId,
  value,
  onChange,
}: {
  label: string
  testId: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <input
        data-testid={testId}
        type="number"
        min={0}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

type SceneRowProps = {
  scene: SceneDraft
  index: number
  canRemove: boolean
  onUpdate: (id: string, key: keyof SceneDraft, value: string) => void
  onRemove: (id: string) => void
}

function SceneRow({ scene, index, canRemove, onUpdate, onRemove }: SceneRowProps) {
  const mark = `场景 ${index + 1} `
  return (
    <div className={styles.sceneRow} data-testid="scene-row">
      <SceneSelectField value={scene.kind} onChange={(value) => onUpdate(scene.id, 'kind', value)} />
      <SceneInputField
        label={`${mark}口播/画面文本`}
        testId="scene-text"
        value={scene.text}
        maxLength={500}
        onChange={(value) => onUpdate(scene.id, 'text', value)}
      />
      <SceneNumberField
        label="起始帧"
        testId="scene-from"
        value={scene.from}
        onChange={(value) => onUpdate(scene.id, 'from', value)}
      />
      <SceneNumberField
        label="结束帧"
        testId="scene-to"
        value={scene.to}
        onChange={(value) => onUpdate(scene.id, 'to', value)}
      />
      <SceneInputField
        label="语音文本（可选）"
        testId="scene-speech"
        value={scene.speechText}
        maxLength={500}
        onChange={(value) => onUpdate(scene.id, 'speechText', value)}
      />
      <ActionButton
        label="移除"
        variant="ghost"
        testId="scene-remove"
        disabled={!canRemove}
        onClick={() => onRemove(scene.id)}
      />
    </div>
  )
}

export function SelectionSceneEditor({
  scenes,
  onChange,
}: {
  scenes: readonly SceneDraft[]
  onChange: (scenes: SceneDraft[]) => void
}) {
  function update(id: string, key: keyof SceneDraft, value: string): void {
    onChange(scenes.map((scene) => (scene.id === id ? { ...scene, [key]: value } : scene)))
  }

  function addScene(): void {
    const last = scenes.at(-1)
    const raw = last ? Number(last.to) : 0
    const from = Number.isFinite(raw) ? raw : 0
    onChange([...scenes, { ...newSceneDraft(), from: String(from), to: String(from + 30) }])
  }

  function removeScene(id: string): void {
    if (scenes.length > 1) onChange(scenes.filter((scene) => scene.id !== id))
  }

  return (
    <div className={styles.sceneList} data-testid="scene-list">
      {scenes.map((scene, index) => (
        <SceneRow
          key={scene.id}
          scene={scene}
          index={index}
          canRemove={scenes.length > 1}
          onUpdate={update}
          onRemove={removeScene}
        />
      ))}
      <div className={styles.actions}>
        <ActionButton label="添加场景" variant="secondary" testId="scene-add" onClick={addScene} />
        <span className={styles.muted}>场景范围使用帧坐标，开场镜头为起始帧小于 5 秒的场景。</span>
      </div>
    </div>
  )
}
