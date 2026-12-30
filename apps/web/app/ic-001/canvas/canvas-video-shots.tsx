import { useState } from 'react'
import { readShots, shotLimits, shotTotal, type Shot } from '../../../lib/ic/canvas/canvas-node-shots.ts'
import { saveVideoField } from '../../../lib/ic/canvas/canvas-node-video.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { FrameEditor } from './canvas-video-frames.tsx'
import styles from './CanvasArchive.module.css'

export type VideoEditor = FrameEditor & { profile: ModelCapability; projectId: string }
export function useVideoRows<T>(props: VideoEditor, key: 'shots' | 'elements', initial: T[]) {
  const [rows, setRows] = useState(initial)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const changed = (value: T[]) => JSON.stringify(value) !== JSON.stringify(initial)
  function update(value: T[]) {
    setRows(value)
    setError('')
    props.onDirty(changed(value))
  }
  async function save() {
    if (props.disabled || saving) return
    setSaving(true)
    try {
      await saveVideoField({ ...props, nodeId: props.node.id }, key, rows)
      await props.onSaved()
      props.onDirty(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }
  return {
    rows,
    update,
    save,
    error,
    dirty: changed(rows),
    locked: props.disabled || saving,
    reset: () => update(initial),
  }
}
type Editor = ReturnType<typeof useVideoRows<Shot>>
const secondsWidth = { width: '4rem' }
function ShotRows({ rows, update, locked }: Editor) {
  const [drag, setDrag] = useState<number>()
  function move(from: number, to: number) {
    if (locked || from === to || to < 0 || to >= rows.length) return
    const next = [...rows]
    const [moved] = next.splice(from, 1)
    if (!moved) return
    next.splice(to, 0, moved)
    update(next)
  }
  function edit(i: number, patch: Partial<Shot>) {
    update(rows.map((r, n) => (i === n ? { ...r, ...patch } : r)))
  }
  return rows.map((r, i) => (
    <fieldset
      key={i}
      disabled={locked}
      draggable={!locked}
      onDragStart={() => setDrag(i)}
      onDragOver={(e) => e.preventDefault()}
      onDragEnd={() => setDrag(undefined)}
      onDrop={(e) => {
        e.preventDefault()
        if (drag !== undefined) move(drag, i)
      }}
    >
      <legend>第 {i + 1} 镜</legend>
      <textarea
        aria-label={'镜头提示词 ' + (i + 1)}
        className={styles.textarea}
        rows={2}
        value={r.prompt}
        onChange={(e) => edit(i, { prompt: e.target.value })}
      />
      <div className={styles.inlineControls}>
        <label>
          秒{' '}
          <input
            type="number"
            style={secondsWidth}
            min={1}
            value={r.durationSec || ''}
            onChange={(e) => edit(i, { durationSec: Number(e.target.value) })}
          />
        </label>
        <button type="button" disabled={!i} onClick={() => move(i, i - 1)}>
          上移
        </button>
        <button type="button" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
          下移
        </button>
        <button type="button" onClick={() => update(rows.filter((_, n) => n !== i))}>
          删除
        </button>
      </div>
    </fieldset>
  ))
}
function initialShots(raw: unknown) {
  try {
    return readShots(raw ?? [])
  } catch {
    return []
  }
}
function shotIssue(rows: Shot[], limits: Record<string, unknown> | undefined) {
  if (!rows.length) return ''
  if (!limits) return '本档案不支持分镜，请切换模型或移除分镜'
  try {
    shotTotal(rows, limits)
    return ''
  } catch (e) {
    return e instanceof Error ? e.message : '请核对分镜'
  }
}
export function ShotPanel(props: VideoEditor) {
  const limits = shotLimits(props.profile)
  const saved = props.node.metadata.shots
  const editor = useVideoRows(props, 'shots', initialShots(saved))
  if (!limits && saved === undefined) return null
  const { rows, update, locked, dirty, save, reset, error } = editor
  const issue = shotIssue(rows, limits)
  const add = () => update([...rows, { prompt: '', durationSec: Number(limits?.minDurationSec) }])
  return (
    <details>
      <summary>
        分镜编排 · {rows.length} 镜 · {rows.reduce((a, r) => a + r.durationSec, 0)} 秒
      </summary>
      {limits && (
        <p>
          拖动镜头调整顺序。每镜 {Number(limits.minDurationSec)}–{Number(limits.maxDurationSec)} 秒，合计最多{' '}
          {Number(limits.maxTotalDurationSec)} 秒。
        </p>
      )}
      <ShotRows {...editor} />
      <div className={styles.inlineControls}>
        {limits && (
          <button
            type="button"
            className={styles.button}
            disabled={locked || rows.length >= Number(limits.maxCount)}
            onClick={add}
          >
            添加镜头
          </button>
        )}
        <VideoRowActions
          label="保存分镜"
          save={save}
          reset={reset}
          locked={locked}
          dirty={dirty}
          error={error}
          issue={issue}
        />
      </div>
    </details>
  )
}

export function VideoRowActions({
  save,
  reset,
  dirty,
  locked,
  error,
  issue,
  label,
}: Pick<Editor, 'save' | 'reset' | 'dirty' | 'locked' | 'error'> & { issue: string; label: string }) {
  return (
    <>
      <button
        type="button"
        className={styles.button}
        disabled={locked || !dirty || !!issue}
        onClick={() => void save()}
      >
        {label}
      </button>
      {dirty && (
        <button type="button" disabled={locked} onClick={reset}>
          放弃编辑
        </button>
      )}

      <span role="status">{error || issue}</span>
    </>
  )
}
