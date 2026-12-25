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
      data-testid="remake-depth-panel"
      data-workspace-id={workspaceId}
      data-project-id={projectId}
      data-reference-id={reference?.id ?? ''}
    >
      {reference === null ? (
        <p className={styles.muted} data-testid="remake-depth-empty">
          选择参考片后可提交复刻入口的云深度任务。
        </p>
      ) : (
        <DepthJobPanel
          key={reference.id}
          testId="remake-depth-job-panel"
          heading="复刻入口 · 统一轨迹实现"
          hint="从锁定的参考片源版本提交云深度任务，查看完整轨迹与深度视频；复刻入口不回写画布。"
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
