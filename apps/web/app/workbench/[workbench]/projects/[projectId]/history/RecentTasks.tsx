'use client'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { projectHistoryBasePath } from '../../../../../../lib/project-history-client.ts'
import { safeErrorMessage, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { cyProjectLink } from '../../../../cy-start/cy-links.ts'
import styles from './history.module.css'

type Scope = { workspaceId: string; projectId: string }
type Task = { id: string; kind: 'edit' | 'book'; version: number; updatedAt: string }
type Recent = Task & { closed: boolean; stage: string; bookId: string | null }
const Project = createContext<Scope | null>(null)
export function TaskProject({ workspaceId, projectId, children }: Scope & { children: ReactNode }) {
  return <Project.Provider value={{ workspaceId, projectId }}>{children}</Project.Provider>
}

async function request(scope: Scope, signal: AbortSignal, change?: { task: Task; action: string }) {
  const base = projectHistoryBasePath(scope.workspaceId, scope.projectId) + '/tasks'
  const path = change
    ? base + '/' + change.task.kind + '/' + encodeURIComponent(change.task.id) + '/' + change.action
    : base
  const result = await fetch(path, {
    signal,
    cache: 'no-store',
    ...(change
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            confirmed: true,
            version: change.task.version,
            updatedAt: change.task.updatedAt,
          }),
        }
      : {}),
  })
  const data = await readJsonRecord(result)
  if (!result.ok || data?.status !== 'ok')
    throw new Error(safeErrorMessage(data, '任务状态无法确认，请刷新后重试。'))
  return data
}

function taskUrl(scope: Scope, task: Recent) {
  const { workspaceId, projectId } = scope
  return task.kind === 'edit'
    ? cyProjectLink(workspaceId, projectId, 'edit-approvals') + '&editId=' + encodeURIComponent(task.id)
    : cyProjectLink(workspaceId, projectId, 'books') +
        '&bookId=' +
        encodeURIComponent(task.bookId ?? '') +
        '#' +
        encodeURIComponent(task.id)
}

function useTaskChange(scope: Scope | null) {
  const controller = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => controller.current?.abort(), [])
  async function change(task: Task, action: string, destination: string) {
    if (controller.current || !scope) return
    const url = location.href
    const pending = new AbortController()
    controller.current = pending
    setBusy(true)
    setError('')
    try {
      await request(scope, pending.signal, { task, action })
      if (!pending.signal.aborted && location.href === url) location.assign(destination)
    } catch (reason) {
      if (!pending.signal.aborted && location.href === url)
        setError(reason instanceof Error ? reason.message : '任务更新失败')
      controller.current = null
      setBusy(false)
    }
  }
  return { change, busy, error }
}

export function CloseTask({ task, disabled }: { task: Task; disabled: boolean }) {
  const scope = useContext(Project)
  const { change, busy, error } = useTaskChange(scope)
  if (!scope) return null
  return (
    <>
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={disabled || busy}
        onClick={() => {
          if (window.confirm('关闭任务 #' + task.id.slice(-8) + '？进度会保留，可从历史的最近任务重新打开。'))
            void change(task, 'close', cyProjectLink(scope.workspaceId, scope.projectId, 'history'))
        }}
      >
        关闭任务
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

const labels: Record<string, string> = {
  screenshots: '截图确认',
  sample: '样片确认',
  final: '成片已生成',
  completed: '已完成',
  failed: '制作失败',
  'awaiting-confirmation': '等待确认',
}
function useRecentTasks({ workspaceId, projectId }: Scope) {
  const [tasks, setTasks] = useState<Recent[]>([])
  const [failure, setFailure] = useState('')
  useEffect(() => {
    let pending: AbortController
    function load() {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      setTasks([])
      if (document.hidden) return
      void request({ workspaceId, projectId }, controller.signal)
        .then((data) => {
          if (controller.signal.aborted) return
          setFailure('')
          if (Array.isArray(data.tasks)) setTasks(data.tasks as Recent[])
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailure('最近任务暂不可用。')
        })
    }
    load()
    document.addEventListener('visibilitychange', load)
    return () => {
      pending.abort()
      document.removeEventListener('visibilitychange', load)
    }
  }, [workspaceId, projectId])
  return { tasks, failure }
}
export function RecentTasks(props: Scope & { canWrite: boolean }) {
  const { canWrite } = props
  const { tasks, failure } = useRecentTasks(props)
  const { change, error, busy } = useTaskChange(props)
  if (!tasks.length && !failure) return null
  return (
    <details className={styles.panel} open={tasks.some((task) => task.closed)}>
      <summary>最近任务 · {tasks.length}</summary>
      {(failure || error) && <p role="alert">{failure || error}</p>}
      {tasks.map((task) => (
        <div key={task.id} className={styles.actions}>
          <span className={styles.badge}>
            {task.kind === 'edit' ? '动画' : '图书'} · #{task.id.slice(-8)}
          </span>
          <span>
            {labels[task.stage]} · v{task.version}
            {task.closed ? ' · 已关闭' : ''}
          </span>
          {!task.closed ? (
            <a href={taskUrl(props, task)}>查看任务</a>
          ) : (
            canWrite && (
              <>
                <button
                  type="button"
                  className="os-button os-button--secondary"
                  disabled={busy}
                  onClick={() => void change(task, 'reopen', taskUrl(props, task))}
                >
                  重新打开
                </button>
                <button
                  type="button"
                  className="os-button os-button--ghost"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        '确认删除任务 #' + task.id.slice(-8) + '？删除后无法重开，素材和成片会保留。',
                      )
                    )
                      void change(task, 'delete', location.href)
                  }}
                >
                  删除任务
                </button>
              </>
            )
          )}
        </div>
      ))}
    </details>
  )
}
