'use client'

import { editRevisionBasePath, type LayoutPreview } from '../../../../../../lib/edit-revision-client.ts'
import { useLayoutPreview } from './RevisionLayoutPreview.tsx'
import { useEffect, useState } from 'react'
import type { RevisionAnnotation, RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import styles from './edit-revision.module.css'

type Attachment = RevisionAnnotation['attachments'][number]

export function hasOriginalVision(data: RevisionWorkspaceData) {
  return data.patchInputVersion === 2 && data.patchVisionVersion === 1
}

export function imageLabel(image: Attachment) {
  if (image.kind === 'static') return '静图'
  return image.isHistorical ? '历史截图' : '当前截图'
}

function automaticImages(stage: RevisionWorkspaceData['edit']['stage']) {
  if (stage === 'screenshots') return '当前排版图 1 张'
  const source = stage === 'sample' ? '当前样片' : '当前成片'
  return source + ' 3 帧（12%、50%、88%）'
}

function VisionScope({
  data,
  images,
  enabled,
  layout,
}: {
  data: RevisionWorkspaceData
  images: Attachment[]
  layout: ReturnType<typeof useLayoutPreview>
  enabled: boolean
}) {
  const layoutStage = data.edit.stage === 'screenshots'
  const ready = layout.preview
  const sending = enabled && (!layoutStage || !!ready || images.length > 0)
  return (
    <div className={styles.visionScope} data-testid="rev-vision-scope" aria-live="polite">
      <strong>
        {sending ? '本次发送给模型' : '本次只发文字和定位信息'} · 编辑目标 R{data.currentRevision.revision}
      </strong>
      {layout.control}
      <ScopeText stage={data.edit.stage} images={images} enabled={enabled} ready={ready} />
      {images.length > 0 && (
        <ol>
          {images.map((image, index) => (
            <li key={index}>
              {imageLabel(image)} · {image.fileName}
              {image.kind !== 'static' && ' · ' + image.savedSeconds + ' 秒'}
            </li>
          ))}
        </ol>
      )}
      <span className={styles.note}>历史截图只作定位，不切换编辑目标。替换素材不作为附图发送。</span>
    </div>
  )
}

function exceedsImageLimit(images: Attachment[], original: boolean) {
  if (images.length > 3) return true
  if (original) return images.some((image) => image.byteSize > 5000000)
  return images.reduce((sum, f) => sum + f.byteSize, 0) > 8 * 1024 * 1024
}

function selection(data: RevisionWorkspaceData, profileKey: string, ids: string[], canWrite: boolean) {
  const profile = data.modelProfiles.find((p) => p.profileKey === profileKey && p.available)
  const original = hasOriginalVision(data)
  const selected = ids.map((id) => data.annotations.find((a) => a.id === id))
  const images = selected
    .flatMap((ann) => ann?.attachments ?? [])
    .filter((att) => original || (!att.isHistorical && att.kind !== 'static'))
  const overLimit = exceedsImageLimit(images, original)
  const visible = canWrite && data.patchInputVersion === 2 && profile && (original || images.length > 0)
  const key =
    visible && profile.supportsFrames && !overLimit
      ? JSON.stringify([
          original,
          data.edit.editId,
          data.edit.stage,
          data.currentRevision.revision,
          data.edit.version,
          data.edit.animationSnapshotDigest,
          profileKey,
          profile.configVersion,
          ids,
          selected.map((a) => a?.updatedAt),
          images.map((f) => [f.id, f.versionId, f.sha256, f.isHistorical]),
        ])
      : null
  return { key, images, original, visible, exceedsLimit: profile?.supportsFrames && overLimit }
}

export function useFrameChoice(
  {
    workspaceId,
    projectId,
    data,
    busy: activity,
    canWrite,
  }: {
    workspaceId: string
    projectId: string
    data: RevisionWorkspaceData
    busy: string | null
    canWrite: boolean
  },
  profileKey: string,
  ids: string[],
) {
  const base = editRevisionBasePath(workspaceId, projectId, data.edit.editId)
  const busy = activity !== null
  const [approval, approve] = useState<string | null>(null)
  const { key, images, original, visible, exceedsLimit } = selection(data, profileKey, ids, canWrite)
  const layout = useLayoutPreview(base, data.edit, busy, () => approve(null))
  const consent = key && JSON.stringify([key, layout.preview])
  const checked = consent !== null && approval === consent
  useEffect(() => {
    if (!checked) approve(null)
  }, [checked])
  const clear = () => approve(null)
  const control = !visible ? null : exceedsLimit ? (
    <p className={styles.note}>
      {original
        ? '手选图片最多 3 张，每张最多 5 MB，自动附图不占名额。'
        : '每次最多发送 3 张画面，合计不超过 8 MiB。'}
      请减少所选批注，或继续只发送文字。
    </p>
  ) : key === null ? (
    <p className={styles.note}>此模型仅接收批注文字和定位信息</p>
  ) : (
    <div>
      <label className={styles.checkLabel}>
        <input
          type="checkbox"
          checked={checked}
          disabled={busy || layout.pending}
          onChange={(e) => approve(e.target.checked ? consent : null)}
        />
        {original ? '启用视觉改片' : '向模型发送 ' + images.length + ' 张当前画面'}
      </label>
      {original ? (
        <VisionScope layout={layout} data={data} images={images} enabled={checked} />
      ) : (
        <p className={styles.note}>仅发送所选批注中的当前画面。历史画面仅用于定位，替换素材不会发送。</p>
      )}
    </div>
  )
  const fields = frameFields(checked, original, layout.preview)
  return { fields, control, clear, pending: layout.pending }
}

function frameFields(checked: boolean, original: boolean, preview: LayoutPreview | undefined) {
  return !checked
    ? {}
    : original
      ? { visionMode: 'original' as const, ...(preview ? { layoutPreview: preview } : {}) }
      : { includeCurrentFrames: true as const }
}

function ScopeText({
  stage,
  images,
  enabled,
  ready,
}: {
  stage: RevisionWorkspaceData['edit']['stage']
  images: Attachment[]
  enabled: boolean
  ready: LayoutPreview | undefined
}) {
  const layoutStage = stage === 'screenshots'
  return (
    <>
      {layoutStage && !ready ? (
        <span>
          {images.length > 0 && (enabled ? '发送' : '开启后发送') + '手选 ' + images.length + ' 张。'}
          本次未附排版图。仅在有排版方案且生成预览并启用视觉改片后，才会自动附当前排版图 1 张。
        </span>
      ) : (
        <span>
          {!enabled && '开启后'}
          {images.length > 0 && `手选 ${images.length} 张，再`}自动附{automaticImages(stage)}
          {ready && ' · 方案 ' + ready.slot}
        </span>
      )}
    </>
  )
}
