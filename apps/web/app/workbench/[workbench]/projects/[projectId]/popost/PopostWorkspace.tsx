'use client'

import { useMemo, useState } from 'react'
import { useDubOptions } from '../../../../../ic-015/remake/DubFields.tsx'
import type { Transfer } from './handoff-access.ts'
import type { PopostSpec } from '../../../../../../lib/popost-types.ts'
import { popostBasePath } from '../../../../../../lib/popost-client.ts'
import { ProjectPanel } from './ProjectPanel.tsx'
import { RenderPanel } from './RenderPanel.tsx'
import { SceneEditorPanel } from './SceneEditorPanel.tsx'
import { usePopostWorkspace } from './use-popost-workspace.ts'
import styles from './popost.module.css'

export function PopostWorkspace(props: Parameters<typeof ProjectWorkspace>[0]) {
  return (
    <ProjectWorkspace key={JSON.stringify([props.workspaceId, props.projectId, props.handoff])} {...props} />
  )
}
function unsavedScenes(saved: PopostSpec | undefined, spec: PopostSpec) {
  if (!saved) return false
  return saved.dub || spec.dub
    ? JSON.stringify(spec) !== JSON.stringify(saved)
    : JSON.stringify(spec.scenes) !== JSON.stringify(saved.scenes)
}

function ProjectWorkspace({
  handoff,
  workspaceId,
  projectId,
  canWrite,
}: {
  handoff: Transfer | null
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const base = popostBasePath(workspaceId, projectId)
  const [uploading, setUploading] = useState(false)
  // 外层 key 已包含完整交接范围。相同页面的服务端刷新不应覆盖正在编辑的内容。
  const [scopeAtMount] = useState(handoff)
  const controller = usePopostWorkspace(base, canWrite, scopeAtMount, uploading)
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
  const dirty = unsavedScenes(saved, spec)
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
          <TransferNotice controller={controller} />

          <SceneEditorPanel
            controller={controller}
            scope={scope}
            dubDraft={draft}
            options={options}
            onBusy={setUploading}
          />

          <RenderPanel controller={controller} dirty={dirty} blocked={options.issues.length > 0} />
          <ProjectPanel controller={controller} />
        </>
      ) : null}
    </div>
  )
}

function TransferNotice({ controller }: { controller: ReturnType<typeof usePopostWorkspace> }) {
  const { state } = controller
  if (!state.transfer || state.detail) return null
  return (
    <div className={styles.buttonRow}>
      <span>已接收文案与参考片。{controller.canWrite && '其他修改请创建工程保存。'}</span>
      <button type="button" className={styles.buttonGhost} disabled={state.busy} onClick={controller.discard}>
        丢弃交接草稿
      </button>
    </div>
  )
}
