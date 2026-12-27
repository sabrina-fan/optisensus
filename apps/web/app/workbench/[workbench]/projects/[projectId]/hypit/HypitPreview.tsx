'use client'

import { useEffect, useState } from 'react'
import type { Project, Source } from '../../../../../../lib/hypit.ts'
import { fetchVideoReadGrant } from '../../../../../../lib/video-generation-client.ts'
import styles from './studio.module.css'
import type { StudioController } from './use-studio.ts'

function PreviewVideo({
  project,
  assetId,
  versionId,
  label,
  caption,
  testId,
}: {
  project: Project
  assetId: string
  versionId: string
  label: string
  caption: string
  testId: string
}) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!assetId || !versionId) {
      setUrl('')
      setError('')
      return
    }
    let active = true
    setUrl('')
    setError('')
    void fetchVideoReadGrant(project.workspaceId, project.projectId, assetId, versionId, 'preview')
      .then((grant) => {
        if (active) setUrl(grant.url)
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : '预览授权失败')
      })
    return () => {
      active = false
    }
  }, [assetId, project.projectId, project.workspaceId, versionId])

  return (
    <figure className={styles.videoFrame}>
      <figcaption>{caption}</figcaption>
      {url ? (
        <video
          className={styles.video}
          controls
          playsInline
          preload="metadata"
          src={url}
          aria-label={label}
          data-testid={testId}
        />
      ) : (
        <div className={styles.previewEmpty}>{error || '正在加载预览…'}</div>
      )}
    </figure>
  )
}

function PreviewControls({
  disabled,
  hasResult,
  comparing,
  setComparing,
  canRemove,
  onRemove,
}: {
  disabled: boolean
  hasResult: boolean
  comparing: boolean
  setComparing: (value: boolean) => void
  canRemove: boolean
  onRemove: () => void
}) {
  return (
    <div className={styles.previewActions}>
      {hasResult ? (
        <button type="button" disabled={disabled} onClick={() => setComparing(!comparing)}>
          {comparing ? '查看原片' : '对比成片'}
        </button>
      ) : null}
      {canRemove ? (
        <button type="button" disabled={disabled} aria-label="移除参考视频，返回案例" onClick={onRemove}>
          返回案例
        </button>
      ) : null}
    </div>
  )
}

type PreviewResult = { assetId: string; versionId: string; key: string }

function resultViewOf(state: StudioController): PreviewResult {
  const result = state.draft.task?.result
  if (!result) return { assetId: '', versionId: '', key: '' }
  const versionId = result.version.versionId
  return { assetId: result.assetId, versionId, key: result.assetId + ':' + versionId }
}

function previewSummary(source: Source | null, comparing: boolean): string {
  if (comparing) return '原片与复刻成片并排对比'
  return source ? '当前显示原片' : '当前显示复刻成片'
}

function PreviewStage({
  project,
  source,
  result,
  comparing,
}: {
  project: Project
  source: Source | null
  result: PreviewResult
  comparing: boolean
}) {
  const showResult = Boolean(result.key && (!source || comparing))
  return (
    <div className={source && result.key && comparing ? styles.previewGrid : styles.previewSingle}>
      {source ? (
        <PreviewVideo
          project={project}
          assetId={source.assetId}
          versionId={source.versionId}
          label="参考原片"
          caption="原片"
          testId="hypit-source-video"
        />
      ) : null}
      {showResult ? (
        <PreviewVideo
          project={project}
          assetId={result.assetId}
          versionId={result.versionId}
          label="复刻成片"
          caption="复刻"
          testId="hypit-result-video"
        />
      ) : null}
    </div>
  )
}

export function HypitPreview({
  state,
  project,
  disabled,
}: {
  state: StudioController
  project: Project
  disabled: boolean
}) {
  const source = state.draft.source
  const result = resultViewOf(state)
  const [comparing, setComparing] = useState(Boolean(result.key))
  useEffect(() => setComparing(Boolean(result.key)), [result.key])
  if (!source && !result.key) return null
  const activeComparison = Boolean(source && result.key && comparing)
  const sourceName = state.items.assets.find((asset) => asset.id === source?.assetId)?.name
  return (
    <section className={styles.preview} aria-label="视频预览">
      <div className={styles.previewHead}>
        <div>
          <strong>{sourceName || '参考原片'}</strong>
          <span> {previewSummary(source, activeComparison)}</span>
        </div>
        <PreviewControls
          disabled={disabled}
          hasResult={Boolean(result.key)}
          comparing={comparing}
          setComparing={setComparing}
          canRemove={Boolean(source)}
          onRemove={state.removeSource}
        />
      </div>
      <PreviewStage project={project} source={source} result={result} comparing={comparing} />
    </section>
  )
}
