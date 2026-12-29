'use client'
import { StudioGallery, type Choice } from './StudioGallery.tsx'
import { useState, useEffect } from 'react'
import { updateStudioDraft, type StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { frameJobsBasePath } from '../../../../../../lib/frame-jobs-model.ts'
import { listStudioAssets } from '../../../../../../lib/frame-studio-api.ts'
import { galleryBasePath, type GalleryEntryView } from '../../../../../../lib/gallery-model.ts'
import { listGalleryEntries } from '../../../../../../lib/gallery-client.ts'
import { scriptPairingAssetsBase, uploadCyVideoFile } from '../../../../../../lib/script-pairing-upload.ts'
import type { StudioRun } from './useBookStudio.ts'
import styles from './book-studio.module.css'

export type ReferenceScope = { workspaceId: string; projectId: string }
type Video = { assetId: string; versionId: string; name: string }
type Props = {
  scope: ReferenceScope
  draft: StudioDraft
  base: string
  bookId: string
  disabled: boolean
  run: StudioRun
}

function useChoices({ workspaceId, projectId }: ReferenceScope, version: string) {
  const [files, setVideos] = useState<Choice[]>([])
  const [entries, setEntries] = useState<GalleryEntryView[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void Promise.all([
      listStudioAssets(frameJobsBasePath(workspaceId, projectId)),
      listGalleryEntries(galleryBasePath(workspaceId), { mode: 'style' }),
    ]).then(([assets, library]) => {
      if (!active) return
      setError(!assets.ok ? '素材加载失败，请收起后重开。' : !library.ok ? library.message : '')
      if (assets.ok)
        setVideos(
          assets.data.flatMap((a) =>
            a.status === 'active' && a.currentVersion
              ? [
                  {
                    assetId: a.id,
                    versionId: a.currentVersion.versionId,
                    contentType: a.currentVersion.contentType,
                    name: a.name,
                  },
                ]
              : [],
          ),
        )
      if (library.ok) setEntries(library.data.filter((e) => e.styleBindable))
    })
    return () => {
      active = false
    }
  }, [workspaceId, projectId, version])
  return { files, videos: files.filter((f) => f.contentType.startsWith('video/')), entries, error }
}

function useReferences({ scope, base, bookId, draft, run }: Props) {
  const { projectId, workspaceId } = scope
  const version = draft.referenceVideo?.versionId ?? ''
  const { files, videos, entries, error } = useChoices(
    scope,
    version + '-' + (draft.gallery?.files.map((f) => f.versionId).join(',') ?? ''),
  )
  const patch = (fields: Record<string, unknown>) =>
    updateStudioDraft(base, bookId, draft.id, { revision: draft.revision, ...fields })
  const [pending, setPending] = useState<string[] | null>(null)
  const save = (fields: {
    gallery?: NonNullable<StudioDraft['gallery']> | null
    styleIds?: string[]
    referenceVideo?: StudioDraft['referenceVideo']
  }) => {
    if (fields.styleIds && draft.gallery && fields.gallery === undefined) {
      const removed = draft.styleIds.filter((id) => !fields.styleIds?.includes(id))
      fields.gallery = {
        ...draft.gallery,
        files: draft.gallery.files.filter((f) => !removed.includes(f.entryId)),
      }
    }
    setPending(fields.styleIds ?? null)
    void run('reference', () => patch(fields), '视觉参考已保存，请重新生成并确认排版。').finally(() =>
      setPending(null),
    )
  }
  function choose(value: string) {
    const video = videos.find((v) => v.versionId === value)
    save({ referenceVideo: video ? { assetId: video.assetId, versionId: value, projectId } : null })
  }
  function upload(file: File) {
    void run(
      'reference',
      async () => {
        const result = await uploadCyVideoFile(scriptPairingAssetsBase(workspaceId, projectId), file)
        return patch({ referenceVideo: { ...result, projectId } })
      },
      '已上传并绑定参考视频。',
    )
  }
  return { files, videos, version, entries, error, pending, choose, upload, save }
}
function ReferenceFields(props: Props) {
  const {
    scope: { projectId, workspaceId },
    draft,
    disabled,
  } = props
  const { files, videos, version, entries, error, pending, choose, upload, save } = useReferences(props)
  const ids = pending ?? draft.styleIds
  const foreign = draft.referenceProjectId && draft.referenceProjectId !== projectId
  return (
    <>
      <p className={styles.note}>
        选择超过 2
        秒的自有视频。生成排版时，视觉模型将分析六帧画面并规划镜头。更换参考会保留配音与字幕锁定，需重新确认排版。
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {foreign ? <p>请回到绑定项目更换视频。</p> : null}
      <VideoFields
        videos={videos}
        disabled={disabled || Boolean(foreign)}
        version={version}
        choose={choose}
        upload={upload}
      />
      <StyleFields
        gallery={!!draft.gallery}
        entries={entries}
        disabled={disabled}
        version={version}
        ids={ids}
        save={save}
      />
      <StudioGallery
        workspaceId={workspaceId}
        projectId={projectId}
        draft={draft}
        entries={entries}
        assets={files}
        disabled={disabled || !!foreign}
        save={save}
      />
    </>
  )
}
export function StudioReferences(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <section className={styles.referenceBar} data-testid="book-visual-reference">
      <div className={styles.cardHead}>
        <button
          className={`os-button ${styles.referenceToggle}`}
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          视觉参考
        </button>
        <span className={styles.note}>
          {props.draft.referenceVideo ? '已绑定视频' : '未绑定视频'} ·{' '}
          {props.draft.gallerySummary?.styles.length ?? props.draft.styleIds.length} 款风格{' '}
          {props.draft.gallerySummary?.labels.join(' · ')}
        </span>
      </div>
      {open ? <ReferenceFields {...props} /> : null}
    </section>
  )
}

function VideoFields({
  videos,
  disabled,
  version,
  choose,
  upload,
}: {
  videos: Video[]
  disabled: boolean
  version: string
  choose: (value: string) => void
  upload: (file: File) => void
}) {
  return (
    <div className={styles.toolbar}>
      <label className={styles.field}>
        项目参考视频
        <select disabled={disabled} value={version} onChange={(e) => choose(e.target.value)}>
          <option value="">不使用参考视频</option>
          {version && !videos.some((v) => v.versionId === version) ? (
            <option value={version}>版本不可读，请重选</option>
          ) : null}
          {videos.map((v) => (
            <option value={v.versionId} key={v.versionId}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.fileField}>
        上传自有视频
        <input
          type="file"
          accept="video/*"
          disabled={disabled}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) upload(file)
          }}
        />
      </label>
    </div>
  )
}
function StyleFields({
  gallery,
  entries,
  disabled,
  version,
  ids,
  save,
}: {
  gallery: boolean
  entries: GalleryEntryView[]
  disabled: boolean
  version: string
  ids: string[]
  save: (fields: { gallery?: null; styleIds: string[]; referenceVideo?: null }) => void
}) {
  return (
    <div className={styles.actions}>
      <strong>手选风格 · {ids.length}（含模板最多 6 款）</strong>
      {entries.length === 0 ? <span className={styles.note}>暂无已授权风格</span> : null}
      {entries.map((e) => (
        <label key={e.entryId}>
          <input
            type="checkbox"
            disabled={disabled || (!ids.includes(e.entryId) && ids.length >= 6)}
            checked={ids.includes(e.entryId)}
            onChange={(event) =>
              save({
                styleIds: event.target.checked ? [...ids, e.entryId] : ids.filter((id) => id !== e.entryId),
              })
            }
          />
          {e.name}
        </label>
      ))}
      {gallery || version || ids.length ? (
        <button
          className="os-button"
          type="button"
          disabled={disabled}
          onClick={() => save({ gallery: null, referenceVideo: null, styleIds: [] })}
        >
          清除全部参考
        </button>
      ) : null}
    </div>
  )
}
