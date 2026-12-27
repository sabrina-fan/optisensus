'use client'

import { useMemo, useState } from 'react'
import { useDubOptions } from '../../../../../ic-015/remake/DubFields.tsx'
import type { HypitPopostScope } from '../../../../../../lib/hypit-popost-handoff.ts'
import { popostBasePath } from '../../../../../../lib/popost-client.ts'
import { ProjectPanel } from './ProjectPanel.tsx'
import { RenderPanel } from './RenderPanel.tsx'
import { SceneEditorPanel } from './SceneEditorPanel.tsx'
import { usePopostWorkspace } from './use-popost-workspace.ts'
import styles from './popost.module.css'

export function PopostWorkspace(props: Parameters<typeof ProjectWorkspace>[0]) {
  return <ProjectWorkspace key={JSON.stringify([props.workspaceId, props.projectId])} {...props} />
}
function ProjectWorkspace({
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
  const [uploading, setUploading] = useState(false)
  const controller = usePopostWorkspace(base, canWrite, handoff, uploading)
  const spec = controller.state.draft.spec
  const draft = spec.dub
    ? {
        dub: spec.dub,
        volume: spec.dub.volume,
        voice: spec.voice,
        recordings: spec.scenes.map((s) => s.audioVersionId),
      }
    : null
  const options = useDubOptions(workspaceId, draft, true)
  const scope = useMemo(() => ({ workspaceId, projectId }), [workspaceId, projectId])
  const saved = controller.state.detail?.version.spec
  const dirty = !!(saved && (saved.dub || spec.dub) && JSON.stringify(spec) !== JSON.stringify(saved))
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
          <SceneEditorPanel
            controller={controller}
            scope={scope}
            dubDraft={draft}
            options={options}
            onBusy={setUploading}
          />
          <RenderPanel controller={controller} dirty={dirty} blocked={options.issues.length > 0} />
        </>
      ) : null}
    </div>
  )
}
