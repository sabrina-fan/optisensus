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

function useStudioView(env: StudioWorkspaceEnv): StudioWorkspaceView {
  const { base, canWrite } = env
  const parts = useStudioStateParts()
  const derived = useStudioDerived(parts, canWrite)
  const core = useStudioCoreActions(parts, env)
  const flow = useStudioFlowActions(parts, derived, env, core)
  useStudioEffects(parts, derived, core, flow)
  return { parts, derived, core, flow, base, canWrite }
}

export function FrameStudioWorkspace(env: StudioWorkspaceEnv) {
  const { workspaceId, canWrite } = env
  const view = useStudioView(env)
  const { parts, derived } = view
  return (
    <div className={styles.workspace} data-testid="frame-studio-workspace">
      <StudioNotices notice={parts.notice} />
      {!canWrite && (
        <a className={styles.linkButton} href={'?workspaceId=' + encodeURIComponent(workspaceId)}>
          返回取帧任务
        </a>
      )}
      <div className={canWrite ? styles.grid : styles.reader}>
        {!canWrite && <StudioResultColumn view={view} />}
        <StudioSourceSection {...view} />
        {(canWrite || derived.currentSource) && <StudioEditorColumn view={view} />}
        {canWrite && <StudioResultColumn view={view} />}
      </div>
    </div>
  )
}
