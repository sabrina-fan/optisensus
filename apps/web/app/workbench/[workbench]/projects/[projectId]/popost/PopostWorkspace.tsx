'use client'

import type { HypitPopostScope } from '../../../../../../lib/hypit-popost-handoff.ts'
import { popostBasePath } from '../../../../../../lib/popost-client.ts'
import { ProjectPanel } from './ProjectPanel.tsx'
import { RenderPanel } from './RenderPanel.tsx'
import { SceneEditorPanel } from './SceneEditorPanel.tsx'
import { usePopostWorkspace } from './use-popost-workspace.ts'
import styles from './popost.module.css'

export function PopostWorkspace({
  handoff,
  workspaceId,
  projectId,
  canWrite,
}: {
  handoff: HypitPopostScope | null
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const base = popostBasePath(workspaceId, projectId)
  const controller = usePopostWorkspace(base, canWrite, handoff)
  const state = controller.state
  return (
    <div className={styles.page} data-testid="popost-workspace" data-can-write={String(canWrite)}>
      {state.loading ? (
        <p className={styles.note} data-testid="popost-loading">
          正在加载引擎许可、场景工程与渲染记录…
        </p>
      ) : null}
      {!state.loading ? (
        <>
          {state.error ? (
            <p className={styles.errorLine} data-testid="popost-load-error">
              {state.error}
            </p>
          ) : null}
          <ProjectPanel controller={controller} />
          <SceneEditorPanel controller={controller} />
          <RenderPanel controller={controller} />
        </>
      ) : null}
    </div>
  )
}
