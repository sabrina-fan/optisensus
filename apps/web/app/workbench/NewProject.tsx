'use client'

import { refreshDeniedAccess } from '../../lib/access-refresh.ts'
import { useId, useRef, useState, type FormEvent } from 'react'
import { asRecord, readJsonRecord } from '../../lib/identity-client.ts'
import type { WorkbenchKind } from '../../lib/workbench-model.ts'
import { projectHref, workbenchNames } from './project-links.ts'
import styles from './home.module.css'

type Target = { workspaceId: string; workbench: WorkbenchKind; workspaceName: string }

async function create(target: Target, name: string) {
  const { workspaceId, workbench } = target
  const url =
    '/api/workbench/workspaces/' + encodeURIComponent(workspaceId) + '/workbenches/' + workbench + '/projects'
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
  if (response.status === 401) return { error: '登录已过期，请重新登录。' }
  if (response.status === 403) refreshDeniedAccess(response, await readJsonRecord(response))
  if ([403, 404].includes(response.status)) return { error: '当前工作台已不可写，请刷新后查看权限。' }
  if (!response.ok) return { error: '无法创建项目，请稍后重试。' }
  const id = await createdId(response)
  return { href: projectHref(workbench, workspaceId, id) }
}

async function createdId(response: Response) {
  const payload = await readJsonRecord(response)
  const id = asRecord(payload?.project)?.id
  if (
    response.status !== 201 ||
    payload?.status !== 'ok' ||
    typeof id !== 'string' ||
    !/^prj_[\w-]+$/u.test(id)
  )
    throw Error()
  return id
}

function useProjectForm(target: Target) {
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
    try {
      const result = await create(target, name.trim())
      if (result.href !== undefined) {
        window.location.assign(result.href)
        return
      }
      setError(result.error)
    } catch {
      setError('未能确认创建结果，请先刷新查看项目列表，避免重复创建。')
    }
    setBusy(false)
  }
  const reset = () => {
    setError('')
    setName('')
  }
  return { ref, title, name, setName, submit, error, busy, reset }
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
