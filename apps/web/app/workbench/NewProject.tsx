'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { createProjectIntent } from '../../lib/project-intent.ts'
import type { WorkbenchKind } from '../../lib/workbench-model.ts'
import { projectHref, workbenchNames } from './project-links.ts'
import styles from './home.module.css'

type Target = { workspaceId: string; workbench: WorkbenchKind; workspaceName: string }

function useProjectForm(target: Target) {
  const [intent] = useState(createProjectIntent)
  const ref = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    const result = await intent.submit(target.workspaceId, target.workbench, name)
    if ('busy' in result) return
    if ('id' in result) {
      window.location.assign(projectHref(target.workbench, target.workspaceId, result.id))
      return
    }
    setError(result.error)
    setBusy(false)
  }
  const reset = () => {
    intent.reset()
    setError('')
    setName('')
  }
  function changeName(value: string) {
    if (value.trim() !== name.trim()) intent.reset()
    setName(value)
  }
  return { ref, title, name, setName: changeName, submit, error, busy, reset }
}

export function NewProject({ describedBy, ...target }: Target & { describedBy?: string }) {
  const { ref, title, name, setName, submit, error, busy, reset } = useProjectForm(target)
  const label = target.workbench === 'ic' ? '新建图片工作流' : '新建项目'
  return (
    <>
      <button
        type="button"
        aria-describedby={describedBy}
        className="os-button os-button--primary"
        onClick={() => ref.current?.showModal()}
      >
        <span aria-hidden="true">＋</span>
        {label}
      </button>
      <dialog
        ref={ref}
        className={styles.dialog}
        aria-labelledby={title}
        onCancel={(event) => {
          if (busy) event.preventDefault()
        }}
        onClose={reset}
      >
        <form onSubmit={(event) => void submit(event)}>
          <h2 id={title}>{label}</h2>
          <p>
            {target.workspaceName} · {workbenchNames[target.workbench]}
          </p>
          <label>
            项目名称
            <input
              className="os-input"
              required
              maxLength={200}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button
              type="button"
              className="os-button os-button--ghost"
              disabled={busy}
              onClick={() => ref.current?.close()}
            >
              取消
            </button>
            <button className="os-button os-button--primary" disabled={busy || !name.trim()}>
              {busy ? '正在创建…' : '创建并打开'}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  )
}
