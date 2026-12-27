'use client'
import { useEffect, useState, type ReactNode } from 'react'
import { fetchEditorState } from '../../../../../../lib/editor-client.ts'
import type { EditOriginalInput, EditBinding } from '../../../../../../lib/edit-approval-types.ts'
import type { EditorRevisionSummary } from '../../../../../../lib/editor-types.ts'
import { eligible, segment, type Clock, type Source } from './approval-source.ts'
import styles from './edit-approval.module.css'

type SourceProps = {
  source: Source
  editorBase: string
  bound?: NonNullable<EditBinding['original']>
  disabled: boolean
  children: ReactNode
  action: (input: EditOriginalInput | null) => ReactNode
}
type Choice = Pick<SourceProps, 'disabled' | 'source' | 'action'>

function SegmentFields({
  frames,
  fps,
  source,
  revision,
  disabled,
  action,
}: Choice & Clock & { revision?: number }) {
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const range = segment({ frames, fps }, start, end)
  const { assetId, versionId } = source
  const version = revision ? { version: 2 as const, editorRevision: revision } : { version: 1 as const }
  const label = revision ? '剪后' : '原片'
  const duration = frames / fps
  return (
    <>
      <p className={styles.lockedLine}>
        {label}时长 {duration.toFixed(2)} 秒 · {frames} 帧 · 每秒 {fps} 帧。
        {duration <= 12 ? '整片送审。' : '按' + label + '时间选择代表段，含起点，不含终点。'}
      </p>
      {duration > 12 && (
        <div className={styles.fieldGrid}>
          <label className={styles.field}>
            {label}起点（秒）
            <input
              type="number"
              min={0}
              max={duration - 8}
              step="any"
              disabled={disabled}
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            {label}终点（秒）
            <input
              type="number"
              min={8}
              max={duration}
              step="any"
              disabled={disabled}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
      )}
      {typeof range === 'string' && (
        <p role="status" className={styles.warning}>
          {range}
        </p>
      )}
      {action(
        typeof range === 'string' ? null : { assetId, versionId, ...version, ...(range ? { range } : {}) },
      )}
    </>
  )
}

function useRevisions(editorBase: string, source: Source) {
  const [rows, setRows] = useState<EditorRevisionSummary[]>()
  const [failed, setFailed] = useState(false)
  const { assetId, versionId } = source
  useEffect(() => {
    let active = true
    void fetchEditorState(editorBase)
      .then((state) => {
        if (active)
          setRows(
            state.initialized ? state.revisions.filter((row) => eligible(row, { assetId, versionId })) : [],
          )
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [editorBase, assetId, versionId])
  return { rows, failed }
}

function EditorChoice(props: SourceProps) {
  const { rows, failed } = useRevisions(props.editorBase, props.source)
  const [id, setId] = useState('')
  const row = rows?.find((item) => String(item.revision) === id)
  return (
    <>
      <p className={styles.note}>仅列出同一原片已确认停顿剪辑、保留原声且没有素材替换的工程修订。</p>
      {failed ? (
        <p role="alert" className={styles.warning}>
          无法读取工程修订，请核对权限后重新选择工程版。
        </p>
      ) : (
        <label className={styles.field}>
          工程修订
          <select
            aria-label="工程修订"
            value={id}
            disabled={props.disabled || !rows?.length}
            onChange={(e) => setId(e.target.value)}
          >
            <option value="">
              {!rows ? '正在读取工程…' : rows.length ? '请选择修订' : '没有符合条件的修订'}
            </option>
            {rows?.map((item) => (
              <option key={item.revision} value={item.revision}>
                第 {item.revision} 版 · 剪去 {item.pauseTrim?.removedFrames} 帧
              </option>
            ))}
          </select>
        </label>
      )}
      {row ? (
        <>
          <p className={styles.hint}>{row.description}</p>
          <SegmentFields
            key={row.revision}
            {...props}
            frames={row.frameCount}
            fps={row.fps}
            revision={row.revision}
          />
        </>
      ) : (
        props.action(null)
      )}
    </>
  )
}

function currentSource(bound: NonNullable<SourceProps['bound']>) {
  return bound.editorRevision !== undefined ? `工程第 ${bound.editorRevision} 版` : '原片'
}
export function ApprovalSource(props: SourceProps) {
  const { bound, disabled, children } = props
  const [mode, setMode] = useState(bound ? 'keep' : 'original')
  const modeLabel = bound ? '换版片源' : '审批片源'
  const restore = bound?.editorRevision !== undefined && mode === 'original'
  return (
    <>
      <label className={styles.field}>
        {modeLabel}
        <select
          aria-label={modeLabel}
          value={mode}
          disabled={disabled}
          onChange={(e) => setMode(e.target.value)}
        >
          {bound && <option value="keep">沿用当前{currentSource(bound)}</option>}
          {(!bound || bound.editorRevision !== undefined) && <option value="original">原片（不剪辑）</option>}
          <option value="editor">工程版（已确认剪辑）</option>
        </select>
      </label>
      {mode === 'editor' ? (
        <EditorChoice {...props} />
      ) : restore ? (
        <SegmentFields
          {...props}
          frames={bound.timeline.frames + bound.removedFrames}
          fps={bound.timeline.fps}
        />
      ) : (
        children
      )}
    </>
  )
}
