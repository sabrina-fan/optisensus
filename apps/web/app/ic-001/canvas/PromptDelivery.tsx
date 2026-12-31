import { useEffect, useState, type ReactNode } from 'react'
import { useWorkbenchSession } from '../../workbench/WorkbenchSessionProvider.tsx'
import { deliver, pending, type Origin } from '../../workbench/ic-start/prompt-start.ts'
import styles from './Board.module.css'

import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
const questionStyle = {
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  maxHeight: '30vh',
  overflow: 'auto',
} as const
type Props = {
  workspaceId: string
  canvasId: string
  version: number
  open: (value: boolean) => void
  children: ReactNode
}
export function PromptDelivery({
  state,
  canvas,
  dirty,
  open,
  children,
}: {
  state: CanvasWorkspaceController
  canvas: CanvasProject
  dirty: boolean
  open: Props['open']
  children: ReactNode
}) {
  const actor = useWorkbenchSession()?.user?.accountKey
  const workspaceId = state.collection.workspaceId
  if (!actor || !state.canWrite || dirty || !pending({ actor, workspaceId }, canvas.id)) return children
  return (
    <Delivery
      key={JSON.stringify([actor, workspaceId, canvas.id])}
      actor={actor}
      workspaceId={workspaceId}
      canvasId={canvas.id}
      version={canvas.version}
      open={open}
    >
      {children}
    </Delivery>
  )
}
function Delivery({ actor, workspaceId, canvasId, version, open, children }: Props & Origin) {
  const [draft, setDraft] = useState(() => pending({ actor, workspaceId }, canvasId))
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!draft) return
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    void deliver({ actor, workspaceId }, canvasId, version, signal, attempt > 0)
      .then(() => {
        if (!signal.aborted) {
          setDraft(undefined)
          open(true)
        }
      })
      .catch((e) => {
        if (!signal.aborted) setError(e instanceof Error ? e.message : '发送失败')
      })
    return () => controller.abort()
  }, [actor, workspaceId, canvasId, version, draft, attempt, open])
  if (!draft) return children
  return (
    <aside className={styles.assistant} aria-label="画布助手">
      <section className={styles.assistantPanel}>
        <header className={styles.assistantBar}>
          <h2 className={styles.assistantTitle}>画布助手</h2>
          <button type="button" className={styles.assistantClose} onClick={() => setDraft(undefined)}>
            关闭
          </button>
        </header>
        <div className={styles.assistantNotice}>
          <p style={questionStyle}>{draft.text}</p>
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button type="button" onClick={() => retry((n) => n + 1)}>
                重试发送
              </button>
            </>
          ) : (
            <p role="status">正在核对并发送需求…</p>
          )}
        </div>
      </section>
    </aside>
  )
}
