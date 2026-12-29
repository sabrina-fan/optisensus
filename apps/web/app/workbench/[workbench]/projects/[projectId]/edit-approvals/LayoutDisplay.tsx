'use client'
import { useRef, useState } from 'react'
import type { EditApprovalDetail, DisplayChoice } from '../../../../../../lib/edit-approval-types.ts'
import {
  editRevisionBasePath,
  chooseDisplayFrame,
  prepareLayout,
} from '../../../../../../lib/edit-revision-client.ts'
import styles from './edit-approval.module.css'
type Props = {
  detail: EditApprovalDetail
  workspaceId: string
  projectId: string
  refresh: () => void
  busy: boolean
}
type Preview = Awaited<ReturnType<typeof prepareLayout>>
type ItemProps = {
  choice: DisplayChoice
  result: Preview | undefined
  busy: boolean
  preview: () => void
  save: (frame: number | null) => void
}

const previewStyle = { display: 'block', width: '100%', maxWidth: 480 }
function invalidFrame(value: string, start: number, end: number) {
  const selected = Number(value)
  return !value || !Number.isInteger(selected) || selected < start || selected >= end
}
function FrameItem({ choice, result, busy, preview, save }: ItemProps) {
  const { slot, name, frame, start, end, fps, reason } = choice
  const [value, set] = useState(String(frame))
  const selected = Number(value)
  const invalid = invalidFrame(value, start, end)
  const dirty = selected !== frame || invalid
  return (
    <article data-testid={'layout-frame-' + slot}>
      <strong>
        {slot} · {name}
      </strong>
      <p>
        {reason} · 第 {frame} 帧 · {(frame / fps).toFixed(3)} 秒 · {fps} fps
      </p>
      {result && !dirty && (
        <img
          style={previewStyle}
          src={result.previewUrl}
          data-digest={result.preview.sha256}
          alt={slot + ' 实际排版图'}
        />
      )}
      <label className={styles.field}>
        展示帧（{start}–{end - 1}）
        <input
          type="number"
          value={value}
          min={start}
          max={end - 1}
          disabled={busy}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {invalid && <p role="alert">超出当前片段，请重新选择</p>}
      <div className={styles.actions}>
        <button className="os-button" disabled={busy || invalid} onClick={() => save(selected)}>
          保存展示帧
        </button>
        <button className="os-button" disabled={busy || reason !== '手选'} onClick={() => save(null)}>
          恢复自动
        </button>
        <button className="os-button" disabled={busy || dirty} onClick={preview}>
          预览此帧
        </button>
      </div>
    </article>
  )
}

function useFrameAction(busy: boolean) {
  const [message, report] = useState('')
  const [pending, setPending] = useState(false)
  const active = useRef(false)

  async function run(action: () => Promise<void>) {
    if (active.current || busy) return
    active.current = true
    setPending(true)
    report('')
    try {
      await action()
    } catch (error) {
      report(error instanceof Error ? error.message : '无法加载，请重试')
    } finally {
      active.current = false
      setPending(false)
    }
  }
  return { pending, message, run }
}
export function LayoutDisplay({ detail, workspaceId, projectId, refresh, busy }: Props) {
  const base = editRevisionBasePath(workspaceId, projectId, detail.editId)
  const choices = detail.displayFrames
  const [images, setImages] = useState<Record<string, Preview>>({})
  const { pending, message, run } = useFrameAction(busy)
  if (!choices?.length) return null
  async function preview(items: DisplayChoice[]) {
    for (const { slot } of items) {
      const image = await prepareLayout(base, detail.version, slot)
      const bitmap = new Image()
      bitmap.src = image.previewUrl
      await bitmap.decode()
      setImages((prev) => ({ ...prev, [slot]: image }))
    }
  }
  function save(slot: string, frame: number | null) {
    void run(async () => {
      await chooseDisplayFrame(base, detail.version, slot, frame)
      setImages({})
      refresh()
    })
  }
  return (
    <section data-testid="layout-display" className={styles.display}>
      <div className={styles.actions}>
        <h3>展示帧</h3>
        <span className={styles.hint}>从 0 编号，换帧后重新预览。首次取帧计量，不调用 AI。</span>
        <button
          className="os-button"
          disabled={busy || pending}
          onClick={() => void run(() => preview(choices))}
        >
          生成三张排版图
        </button>
      </div>
      {pending && <p role="status">正在处理展示帧…</p>}
      {message && <p role="alert">{message}</p>}
      {choices.map((c) => (
        <FrameItem
          key={c.slot}
          choice={c}
          result={images[c.slot]}
          busy={busy || pending}
          preview={() => void run(() => preview([c]))}
          save={(frame) => save(c.slot, frame)}
        />
      ))}
    </section>
  )
}
