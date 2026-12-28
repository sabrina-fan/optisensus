import { ResizablePanel } from '@optisensus/ui'
import { useState } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { RunPanel } from '../../ic-010/assistant-lab/RunPanel.tsx'
import { GrantPanel } from '../../ic-010/assistant-lab/GrantPanel.tsx'
import { ChangePanel } from '../../ic-010/assistant-lab/ChangePanel.tsx'
import { AuditPanel } from '../../ic-010/assistant-lab/AuditPanel.tsx'
import type { AssistantGrant } from '../../ic-010/assistant-lab/assistant-types.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import styles from './Board.module.css'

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
  const [grants, set] = useState<AssistantGrant[]>([])
  const [refreshKey, refresh] = useState(0)
  const workspaceId = state.collection.workspaceId
  const canRevoke = state.canWrite && state.busy === null
  const canWrite = canRevoke && !dirty
  const common = { workspaceId, canvas, canWrite, refreshKey, onMutated: () => refresh((n) => n + 1) }
  return (
    <aside className={styles.assistant}>
      <ResizablePanel title="画布助手" side="right" defaultWidth={440} minWidth={320} maxWidth={680}>
        <button onClick={close}>关闭助手</button>
        {dirty && <p role="status">请先保存画布，再使用助手修改节点。</p>}
        <RunPanel {...common} grants={grants} refresh={() => void state.reloadCanvas()} />
        <GrantPanel {...common} canRevoke={canRevoke} onGrantsChange={set} />
        <ChangePanel
          {...common}
          canvasId={canvas.id}
          onApplied={(project) => {
            state.collection.applyCanvas(project)
            state.collection.mergeSummary(project)
          }}
        />
        <AuditPanel workspaceId={workspaceId} canvasId={canvas.id} refreshKey={refreshKey} />
      </ResizablePanel>
    </aside>
  )
}
