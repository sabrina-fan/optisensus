import { useState } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { RunPanel } from '../../ic-010/assistant-lab/RunPanel.tsx'
import { GrantPanel } from '../../ic-010/assistant-lab/GrantPanel.tsx'
import { ChangePanel } from '../../ic-010/assistant-lab/ChangePanel.tsx'
import { AuditPanel } from '../../ic-010/assistant-lab/AuditPanel.tsx'
import type { AssistantGrant } from '../../ic-010/assistant-lab/assistant-types.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import styles from './Board.module.css'

type AssistantView = 'chat' | 'grant' | 'change' | 'audit'

const TABS: readonly { key: AssistantView; label: string }[] = [
  { key: 'chat', label: '对话' },
  { key: 'grant', label: '授权' },
  { key: 'change', label: '变更' },
  { key: 'audit', label: '记录' },
]

function AssistantTabs(props: { view: AssistantView; onChange: (view: AssistantView) => void }) {
  return (
    <div className={styles.assistantTabs} role="group" aria-label="助手功能">
      {TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          className={styles.assistantTab}
          data-testid={`assistant-tab-${tab.key}`}
          aria-pressed={props.view === tab.key}
          onClick={() => props.onChange(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function AssistantHeader(props: {
  view: AssistantView
  onChange: (view: AssistantView) => void
  close: () => void
}) {
  return (
    <header className={styles.assistantBar}>
      <div className={styles.assistantHeading}>
        <h2 className={styles.assistantTitle}>画布助手</h2>
        <AssistantTabs view={props.view} onChange={props.onChange} />
      </div>
      <button type="button" className={styles.assistantClose} aria-label="关闭画布助手" onClick={props.close}>
        关闭
      </button>
    </header>
  )
}

export function BoardAssistant({
  canvas,
  state,
  close,
  dirty,
}: {
  canvas: CanvasProject
  state: CanvasWorkspaceController
  close: () => void
  dirty: boolean
}) {
  const [view, setView] = useState<AssistantView>('chat')
  const [grants, set] = useState<AssistantGrant[]>([])
  const [refreshKey, refresh] = useState(0)
  const workspaceId = state.collection.workspaceId
  const canRevoke = state.canWrite && state.busy === null
  const canWrite = canRevoke && !dirty
  const common = { workspaceId, canvas, canWrite, refreshKey, onMutated: () => refresh((n) => n + 1) }
  return (
    <aside className={styles.assistant}>
      <section className={styles.assistantPanel} aria-label="画布助手">
        <AssistantHeader view={view} onChange={setView} close={close} />
        <div className={styles.assistantBody}>
          {dirty ? (
            <p role="status" className={styles.assistantNotice}>
              请先保存画布，再使用助手修改节点。
            </p>
          ) : null}
          <div
            id="assistant-view-chat"
            className={`${styles.assistantView} ${styles.assistantViewChat}`}
            hidden={view !== 'chat'}
          >
            <RunPanel embedded {...common} grants={grants} refresh={() => void state.reloadCanvas()} />
          </div>
          <div id="assistant-view-grant" className={styles.assistantView} hidden={view !== 'grant'}>
            <GrantPanel embedded {...common} canRevoke={canRevoke} onGrantsChange={set} />
          </div>
          <div id="assistant-view-change" className={styles.assistantView} hidden={view !== 'change'}>
            <ChangePanel
              embedded
              {...common}
              canvasId={canvas.id}
              onApplied={(project) => {
                state.collection.applyCanvas(project)
                state.collection.mergeSummary(project)
              }}
            />
          </div>
          <div id="assistant-view-audit" className={styles.assistantView} hidden={view !== 'audit'}>
            <AuditPanel embedded workspaceId={workspaceId} canvasId={canvas.id} refreshKey={refreshKey} />
          </div>
        </div>
      </section>
    </aside>
  )
}
