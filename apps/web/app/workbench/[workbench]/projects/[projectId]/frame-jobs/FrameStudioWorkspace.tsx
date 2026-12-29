'use client'

import styles from './frame-studio.module.css'
import {
  useStudioCoreActions,
  useStudioDerived,
  useStudioEffects,
  useStudioFlowActions,
  useStudioStateParts,
  type StudioWorkspaceEnv,
} from './frame-studio-workspace-controller.ts'
import {
  StudioSourceSection,
  StudioEditorColumn,
  StudioNotices,
  StudioResultColumn,
  type StudioWorkspaceView,
} from './FrameStudioWorkspaceSections.tsx'

export function FrameStudioWorkspace({
  base,
  workspaceId,
  projectId,
  projectRevision,
  canWrite,
}: {
  base: string
  workspaceId: string
  projectId: string
  projectRevision: number
  canWrite: boolean
}) {
  const env: StudioWorkspaceEnv = { base, workspaceId, projectId, projectRevision, canWrite }
  const parts = useStudioStateParts()
  const derived = useStudioDerived(parts, canWrite)
  const core = useStudioCoreActions(parts, env)
  const flow = useStudioFlowActions(parts, derived, env, core)
  useStudioEffects(parts, derived, core, flow)
  const view: StudioWorkspaceView = { parts, derived, core, flow, base, canWrite }
  return (
    <div className={styles.workspace} data-testid="frame-studio-workspace">
      <StudioNotices notice={parts.notice} />
      <div className={styles.grid}>
        <StudioSourceSection {...view} />
        <StudioEditorColumn view={view} />
        <StudioResultColumn view={view} />
      </div>
    </div>
  )
}
