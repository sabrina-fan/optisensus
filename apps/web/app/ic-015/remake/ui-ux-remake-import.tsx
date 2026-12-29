'use client'

import { useRef, useState } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import { bundleClient } from '../../../lib/bundles.ts'
import type { Project } from './ui-ux-remake-import-model.ts'
import { useImport } from './ui-ux-remake-import-state.ts'
import base from './Remake.module.css'
import css from './ui-ux-remake-import.module.css'

type State = ReturnType<typeof useImport>

function Catalog({ state }: { state: State }) {
  return (
    <aside className={css.catalog} aria-label="工程列表">
      {(['shared', 'copy'] as const).map((mode) => {
        const rows = state.items.filter((i) => i.visibility === mode)
        return (
          <section key={mode}>
            <h3>
              {mode === 'shared' ? '共享工程' : '我的副本'} · {rows.length}
            </h3>
            {rows.map((item) => (
              <button
                key={item.id}
                disabled={state.busy}
                aria-pressed={item.id === state.project?.row.id}
                onClick={() => state.select(item.id)}
              >
                {item.title}
                {mode === 'copy' && ' · 副本 v' + item.revision}
              </button>
            ))}
          </section>
        )
      })}
      <button className={base.button} disabled={state.busy} onClick={state.refresh}>
        刷新列表
      </button>
    </aside>
  )
}

function Preview({ project, workspaceId }: { project: Project; workspaceId: string }) {
  const { row, review } = project
  const labels = asRecord(row.payload.labels)
  const videos = row.media.filter((m) => m.contentType === 'video/mp4')
  const original = videos.find((v) => v.sha256 === review.fileHash)
  const [key, setKey] = useState(original?.key ?? '')
  const selected = videos.find((m) => m.key === key)
  const label = (id: string) => (typeof labels?.[id] === 'string' ? labels[id] : id)
  return (
    <div className={css.preview}>
      {selected ? (
        <video
          key={key}
          controls
          playsInline
          preload="metadata"
          aria-label="工程视频预览"
          src={bundleClient(workspaceId, 'ic').mediaURL(row.id, key)}
        />
      ) : (
        <p>暂无匹配的复核成片</p>
      )}
      {videos.length > 0 && (
        <label>
          预览素材
          <select value={key} onChange={(e) => setKey(e.target.value)}>
            {!original && <option value="">选择素材</option>}
            {videos.map((v) => (
              <option key={v.key} value={v.key}>
                {v === original ? '复核成片 · ' : ''}
                {label(v.key)}
              </option>
            ))}
          </select>
        </label>
      )}
      <p>预览来自原包，编辑文案不会重新生成视频。</p>
      {typeof row.payload.referenceStatus === 'string' && (
        <p className={css.notice}>{row.payload.referenceStatus}</p>
      )}
    </div>
  )
}

function Shots({ state, project }: { state: State; project: Project }) {
  const [index, setIndex] = useState(0)
  const shot = project.scenes[index]!
  const readOnly = project.row.visibility !== 'copy' || !state.allowed
  return (
    <div className={css.shots}>
      <div className={css.tabs}>
        {project.scenes.map((s, i) => (
          <button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
            {String(i + 1).padStart(2, '0')} · {s.heading || '未命名'}
          </button>
        ))}
      </div>
      <p>
        {shot.start} – {shot.end} 帧 · {shot.camera}
      </p>
      <label>
        镜头标题
        <input
          value={shot.heading}
          readOnly={readOnly}
          disabled={state.busy}
          onChange={(e) => state.edit(index, 'heading', e.target.value)}
        />
      </label>
      <label>
        画面文案
        <textarea
          rows={3}
          value={shot.body}
          readOnly={readOnly}
          disabled={state.busy}
          onChange={(e) => state.edit(index, 'body', e.target.value)}
        />
      </label>
      <label>
        旁白
        <textarea
          rows={2}
          value={shot.narration}
          readOnly={readOnly}
          disabled={state.busy}
          onChange={(e) => state.edit(index, 'narration', e.target.value)}
        />
      </label>
    </div>
  )
}

function Actions({ state, shared }: { state: State; shared: boolean }) {
  return (
    <footer>
      <span role="status">
        {state.busy ? '处理中…' : state.message || (state.dirty ? '修改尚未保存' : '')}
      </span>
      {state.allowed ? (
        <button
          className={base.primaryButton}
          disabled={state.busy || (!shared && !state.dirty)}
          onClick={state.commit}
        >
          {shared ? '导入为可编辑副本' : '保存副本'}
        </button>
      ) : (
        <span>当前权限仅可预览</span>
      )}
    </footer>
  )
}

function Content({ state, workspaceId }: { state: State; workspaceId: string }) {
  const p = state.project
  if (!p)
    return (
      <p className={css.empty}>
        {state.busy
          ? '正在读取工程…'
          : state.items.length
            ? '选择共享工程预览，或打开自己的副本继续编辑。'
            : '暂无逐镜复刻工程，请刷新列表或联系管理员发布。'}
      </p>
    )
  const shared = p.row.visibility === 'shared'
  return (
    <section className={css.content}>
      <h3>{p.row.title}</h3>
      <p>
        {shared ? '共享原件 · 只读' : '我的副本 v' + p.row.revision} · {p.scenes.length} 镜 ·{' '}
        {String(p.canvas.ratio)} · {String(p.map.fps)} fps
        {typeof p.review.score === 'number' && ' · 原包复核分 ' + Math.round(p.review.score * 100)}
      </p>
      <div className={css.columns}>
        <Preview project={p} workspaceId={workspaceId} key={p.row.id} />
        <Shots state={state} project={p} key={'shots-' + p.row.id} />
      </div>
      <Actions state={state} shared={shared} />
    </section>
  )
}

function Window({ workspaceId, close }: { workspaceId: string; close: () => void }) {
  const state = useImport(workspaceId)
  const dialog = useRef<HTMLDialogElement>(null)
  function dismiss() {
    if (!state.discard()) return
    dialog.current?.close()
    close()
  }
  return (
    <dialog
      ref={(node) => {
        dialog.current = node
        if (node && !node.open) {
          node.showModal()
          state.refresh()
        }
      }}
      aria-labelledby="remake-window-title"
      className={css.dialog}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <header>
        <h2 id="remake-window-title">逐镜复刻工程</h2>
        <button disabled={state.busy} className={base.button} onClick={dismiss}>
          关闭
        </button>
      </header>
      {state.error && (
        <p role="alert" className={css.notice}>
          {state.error}
        </p>
      )}
      <div className={css.grid}>
        <Catalog state={state} />
        <Content state={state} workspaceId={workspaceId} />
      </div>
    </dialog>
  )
}

export function ProjectImport({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={css.entry}>
      <strong>逐镜复刻</strong>
      <button className={base.button} onClick={() => setOpen(true)} aria-haspopup="dialog">
        导入工程
      </button>
      <span>预览共享成片，编辑自己的分镜副本</span>
      {open && <Window workspaceId={workspaceId} close={() => setOpen(false)} />}
    </div>
  )
}
