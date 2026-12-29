'use client'

import { useRef, useState } from 'react'
import { Preview } from './ui-ux-remake-import-editor.tsx'
import { useImport } from './ui-ux-remake-import-state.ts'
import base from './Remake.module.css'
import css from './ui-ux-remake-import.module.css'

type State = ReturnType<typeof useImport>

type Entry = 'shared' | 'copy'

function Catalog({ state, entry }: { state: State; entry: Entry }) {
  const groups: Entry[] = entry === 'shared' ? ['shared', 'copy'] : ['copy', 'shared']
  return (
    <aside data-compact={!!state.project} className={css.catalog} aria-label="工程列表">
      {groups.map((mode) => {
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
      <Preview state={state} project={p} workspaceId={workspaceId} key={p.row.id} />

      <Actions state={state} shared={shared} />
    </section>
  )
}

function Window({ workspaceId, entry, close }: { workspaceId: string; entry: Entry; close: () => void }) {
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
      <Catalog state={state} entry={entry} />
      <Content state={state} workspaceId={workspaceId} />
    </dialog>
  )
}

export function ProjectImport({ workspaceId }: { workspaceId: string }) {
  const [entry, setEntry] = useState<Entry | null>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  function open(next: Entry, button: HTMLButtonElement) {
    returnFocus.current = button
    setEntry(next)
  }
  function close() {
    setEntry(null)
    requestAnimationFrame(() => returnFocus.current?.focus())
  }
  return (
    <div className={css.entry}>
      <strong>逐镜复刻</strong>
      <button
        className={base.button}
        onClick={(event) => open('shared', event.currentTarget)}
        aria-haspopup="dialog"
      >
        导入工程
      </button>
      <button
        className={base.button}
        onClick={(event) => open('copy', event.currentTarget)}
        aria-haspopup="dialog"
      >
        最近工程
      </button>
      {entry && <Window key={workspaceId} entry={entry} workspaceId={workspaceId} close={close} />}
    </div>
  )
}
