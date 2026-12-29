'use client'

import type { RemakeReference } from '../../../lib/remake-types.ts'
import { DepthJobPanel } from '../../depth/DepthJobPanel.tsx'
import styles from './Remake.module.css'

export function RemakeDepthPanel(props: {
  workspaceId: string
  projectId: string
  canWrite: boolean
  reference: RemakeReference | null
}) {
  const { workspaceId, projectId, canWrite, reference } = props
  return (
    <section
      id="remake-depth"
      tabIndex={-1}
      data-testid="remake-depth-panel"
      data-workspace-id={workspaceId}
      data-project-id={projectId}
      data-reference-id={reference?.id ?? ''}
    >
      {reference === null ? (
        <p className={styles.muted} data-testid="remake-depth-empty">
          选定参考片后可计算深度和相机轨迹。
        </p>
      ) : (
        <DepthJobPanel
          key={`${workspaceId}:${projectId}:${reference.id}`}
          testId="remake-depth-job-panel"
          heading="深度视频与相机轨迹"
          hint="使用已锁定的参考片计算轨迹和深度视频。结果仅在这里查看，不回写画布。"
          workspaceId={workspaceId}
          workbench="ic"
          projectId={projectId}
          canWrite={canWrite}
          target={{
            trigger: 'remake',
            referenceId: reference.id,
            sourceLabel: reference.fileName,
            assetId: reference.assetId,
            versionId: reference.sourceVersionId,
          }}
          defaultProfileKey="depth-track"
          defaultFrameCount={5}
        />
      )}
    </section>
  )
}
