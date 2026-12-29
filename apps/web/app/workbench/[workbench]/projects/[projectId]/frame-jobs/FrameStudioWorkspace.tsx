'use client'

import { useState } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { LocateControls, PlayerPanel, VideoInfo } from './FrameStudioPlayerPanel.tsx'
import { FrameSteps } from './FrameViewport.tsx'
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
  studioPlayerProps,
  StudioSubmission,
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
  useStudioEffects(parts, derived, core, flow, env)
  return { parts, derived, core, flow, base, canWrite }
}

export function FrameStudioWorkspace(env: StudioWorkspaceEnv) {
  const { workspaceId, canWrite } = env
  const view = useStudioView(env)
  return (
    <div className={styles.workspace} data-testid="frame-studio-workspace">
      <StudioNotices notice={view.parts.notice} />
      {!canWrite && (
        <a className={styles.linkButton} href={'?workspaceId=' + encodeURIComponent(workspaceId)}>
          返回取帧任务
        </a>
      )}
      {!canWrite && !view.derived.currentSource ? (
        <WorkspaceLayout variant="browser" label="取帧记录与视频来源">
          <div className={styles.sideColumn}>
            <StudioResultColumn view={view} />
            <StudioSourceSection {...view} />
          </div>
        </WorkspaceLayout>
      ) : (
        <StudioTimeline view={view} />
      )}
    </div>
  )
}

function StudioTimeline({ view }: { view: StudioWorkspaceView }) {
  const [expanded, setExpanded] = useState(false)
  const player = studioPlayerProps(view)
  const results = <StudioResultColumn view={view} />
  const tools = {
    label: '视频来源与取帧记录',
    children: (
      <>
        {!view.canWrite && results}
        <StudioSourceSection {...view} />
        {view.canWrite && results}
      </>
    ),
  }
  return (
    <section data-testid="studio-player-panel" aria-label="逐帧预览与批注">
      <WorkspaceLayout
        variant="timeline"
        label="当前视频版本"
        tools={tools}
        player={<PlayerPanel {...player} expanded={expanded} setExpanded={setExpanded} />}
        timeline={
          <div className={styles.timeline}>
            {!expanded && <FrameSteps {...player} />}
            <LocateControls {...player} />
            {view.canWrite && <StudioSubmission view={view} />}
          </div>
        }
      >
        <div className={styles.videoBox}>
          <VideoInfo {...player} />
        </div>
      </WorkspaceLayout>
    </section>
  )
}
