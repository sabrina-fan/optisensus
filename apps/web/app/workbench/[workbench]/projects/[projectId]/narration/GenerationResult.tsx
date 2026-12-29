'use client'
import { useState } from 'react'
import { issueSegmentPreviewGrant } from '../../../../../../lib/jm-review-client.ts'
import type { JmGenerationView } from '../../../../../../lib/jm-generation-types.ts'
import { runAuthoringTask } from './authoring-scope.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'
import styles from './narration.module.css'

const playerStyle = { maxWidth: '100%', maxHeight: '50vh' }
type Props = { workspaceId: string; projectId: string; data: JmGenerationView | null }

export function GenerationResult({ workspaceId, projectId, data }: Props) {
  const latest = data?.attempts.at(-1)
  if (!data || latest?.status !== 'succeeded' || !latest.versionId || !latest.artifact) return null
  return (
    <Preview
      key={latest.attemptId}
      workspaceId={workspaceId}
      projectId={projectId}
      taskId={data.taskId}
      segment={latest.segmentIndex}
      version={latest.versionId}
      asset={latest.artifact.platformVersionId}
    />
  )
}

function Preview({
  workspaceId,
  projectId,
  taskId,
  segment,
  version,
  asset,
}: Omit<Props, 'data'> & { taskId: string; segment: number; version: string; asset: string }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const authoring = useAuthoringScope({ workspaceId, projectId, taskId })
  function open() {
    void runAuthoringTask({
      scope: authoring,
      key: `generation-preview-${taskId}`,
      exclusive: true,
      start: () => {
        setBusy(true)
        setUrl('')
        setFailed(false)
      },
      work: () => issueSegmentPreviewGrant(workspaceId, projectId, taskId, segment - 1, version),
      success: (grant) => {
        if (grant.versionId !== asset || grant.purpose !== 'preview') throw new Error()
        setUrl(grant.url)
      },
      failure: () => setFailed(true),
      finish: () => setBusy(false),
    })
  }
  return (
    <div className={styles.sectionBlock}>
      <button type="button" className={styles.ghostButton} onClick={open} disabled={busy}>
        查看第{segment}段成片
      </button>
      {failed && <p role="alert">暂时无法打开成片，请核对权限后重试。</p>}
      {url && (
        <video controls playsInline style={playerStyle} data-testid="generation-result-player" src={url} />
      )}
    </div>
  )
}
