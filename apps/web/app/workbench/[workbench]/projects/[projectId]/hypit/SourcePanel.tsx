'use client'

import { useState, type DragEvent } from 'react'
import { ProjectAssets } from './ProjectAssets.tsx'
import styles from './studio.module.css'
import type { StudioController } from './use-studio.ts'

function SourceUpload({ state, disabled }: { state: StudioController; disabled: boolean }) {
  const [dragging, setDragging] = useState(false)
  function accept(file: File | undefined) {
    if (!disabled && file) void state.requestSource({ kind: 'file', file })
  }
  function dropped(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault()
    setDragging(false)
    accept(event.dataTransfer.files[0])
  }
  return (
    <label
      className={styles.dropzone}
      data-dragging={dragging ? 'true' : 'false'}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={dropped}
    >
      <span>上传视频</span>
      <input
        type="file"
        aria-label="上传视频"
        accept="video/mp4,video/webm,video/quicktime"
        disabled={disabled}
        onChange={(event) => {
          accept(event.target.files?.[0])
          event.currentTarget.value = ''
        }}
      />
    </label>
  )
}

function SourceLink({ state, disabled }: { state: StudioController; disabled: boolean }) {
  const [url, setUrl] = useState('')
  const trimmed = url.trim()
  return (
    <>
      <label>
        授权视频链接
        <input
          type="url"
          placeholder="https://"
          value={url}
          disabled={disabled}
          onChange={(event) => setUrl(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={disabled || trimmed.length === 0}
        onClick={() => void state.requestSource({ kind: 'link', url: trimmed })}
      >
        导入链接
      </button>
    </>
  )
}

function SourceBrief({ state, disabled }: { state: StudioController; disabled: boolean }) {
  const { draft, patch } = state
  return (
    <label>
      改编目标
      <textarea
        rows={4}
        placeholder="保留镜头结构和节奏，换用原创角色和场景。"
        value={draft.brief}
        disabled={disabled}
        onChange={(event) => patch({ brief: event.target.value, run: '' })}
      />
    </label>
  )
}

function PopostAction({ state, disabled }: { state: StudioController; disabled: boolean }) {
  const { draft } = state
  const unavailable = !draft.source && !draft.plan && draft.brief.trim().length === 0
  return (
    <div className={styles.actions}>
      <button type="button" disabled={disabled || unavailable} onClick={state.openPopost}>
        用 Popost 编排
      </button>
    </div>
  )
}

export function SourcePanel({
  state,
  disabled,
  canWrite,
}: {
  state: StudioController
  disabled: boolean
  canWrite: boolean
}) {
  return (
    <section className={styles.panel} aria-labelledby="hypit-source-title">
      <h2 id="hypit-source-title">参考原片</h2>
      <SourceBrief state={state} disabled={disabled} />
      {canWrite ? (
        <SourceTools state={state} disabled={disabled} />
      ) : (
        <a href="#hypit-analysis-title">分析设置</a>
      )}
      <ProjectAssets state={state} disabled={disabled} />
    </section>
  )
}

function SourceTools({ state, disabled }: { state: StudioController; disabled: boolean }) {
  return (
    <>
      <div className={styles.sources}>
        <PopostAction state={state} disabled={disabled} />
        <SourceUpload state={state} disabled={disabled} />
        <a href="#hypit-analysis-title">分析设置</a>
      </div>
      <small>可拖放或粘贴视频，最大 100 MB</small>
      <div className={styles.linkRow}>
        <SourceLink state={state} disabled={disabled} />
      </div>
    </>
  )
}
