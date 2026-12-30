'use client'
import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'
import { saveStyle, readMedia, projectMedia } from '../../../../../../lib/cy-assets.ts'
import { useEffect, useState } from 'react'
import type { BookGallery, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import {
  galleryBasePath,
  galleryProjectBasePath,
  type GalleryEntryView,
  type GalleryTaskView,
  BINDING_LABELS,
} from '../../../../../../lib/gallery-model.ts'
import {
  listGalleryTemplates,
  listHistoryClips,
  listGalleryTasks,
  readGalleryTask,
} from '../../../../../../lib/gallery-client.ts'
import styles from './book-studio.module.css'

export type Choice = { name: string; assetId: string; versionId: string; contentType: string }
type Props = {
  workspaceId: string
  projectId: string
  draft: StudioDraft
  entries: GalleryEntryView[]
  assets: Choice[]
  disabled: boolean
  save: (fields: { gallery: BookGallery | null }) => void
}
type Selection = NonNullable<BookGallery['selection']>
type Option = { label: string; value: Selection; needsVideo?: boolean }
function key(s: BookGallery['selection']) {
  if (!s) return ''
  switch (s.kind) {
    case 'template':
      return 'tpl/' + s.templateId + '/' + s.version
    case 'task':
      return 'task/' + s.taskId + '/' + s.itemKey
    case 'history':
      return 'history/' + s.clipId + '/' + s.version
    case 'reference':
      return 'ref/' + s.entryId
  }
}
async function loadOptions(base: string, project: string) {
  const [templates, clips, tasks] = await Promise.all([
    listGalleryTemplates(base, false),
    listHistoryClips(project),
    listGalleryTasks(project),
  ])
  const options: Option[] = []
  if (templates.ok)
    for (const t of templates.data)
      options.push({
        label: '模板 · ' + t.name + ' v' + t.version,
        value: { kind: 'template', templateId: t.templateId, version: t.version },
      })
  if (clips.ok)
    for (const c of clips.data.filter((c) => c.referenceAllowed))
      options.push({
        label: '历史 · ' + c.title + ' v' + c.version,
        value: { kind: 'history', clipId: c.clipId, version: c.version },
        needsVideo: true,
      })
  return { options, tasks: tasks.ok ? tasks.data : [], error: !templates.ok || !clips.ok || !tasks.ok }
}
function useOptions(base: string, project: string, refresh: number) {
  const [data, set] = useState<Awaited<ReturnType<typeof loadOptions>>>()
  useEffect(() => {
    let live = true
    void loadOptions(base, project).then((d) => {
      if (live) set(d)
    })
    return () => {
      live = false
    }
  }, [base, project, refresh])
  return data
}
function BookBundle(p: Props & { refresh: () => void }) {
  const { workspaceId, projectId, draft, disabled } = p
  return (
    <>
      <CyBundlePicker
        workspaceId={workspaceId}
        kind="cy-style"
        disabled={disabled}
        actions={(item) => {
          if (item.payload.kind === 'engine') return []
          return (['style', 'poster', 'preview'] as const)
            .filter(
              (k) =>
                k === 'style' ||
                (item.media.some((m) => m.key === k) &&
                  (k !== 'preview' || item.payload.referenceAllowed === true)),
            )
            .map((k) => ({
              label: k === 'style' ? '套用风格说明' : k === 'poster' ? '附封面套用' : '附参考样片套用',
              apply: async (r) => {
                const asset =
                  k === 'style'
                    ? null
                    : await projectMedia(
                        workspaceId,
                        projectId,
                        r,
                        await readMedia(workspaceId, r, k),
                        k === 'poster' ? 'image' : 'video',
                      )
                const t = await saveStyle(workspaceId, r)
                const files = draft.gallery?.files.filter((f) => draft.styleIds.includes(f.entryId)) ?? []
                if (asset && k !== 'style')
                  files.push({
                    entryId: t.templateId,
                    kind: k,
                    assetId: asset.assetId,
                    versionId: asset.versionId,
                  })
                p.save({
                  gallery: {
                    projectId,
                    selection: { kind: 'template', templateId: t.templateId, version: t.version },
                    files,
                  },
                })
                p.refresh()
                return '已选择 ' + t.name + '，请核对工程保存状态'
              },
            }))
        }}
      />
    </>
  )
}
export function StudioGallery(p: Props) {
  const { workspaceId, projectId, draft, disabled } = p
  const base = galleryBasePath(workspaceId)
  const project = galleryProjectBasePath(base, projectId)
  const [refresh, reload] = useState(0)
  const data = useOptions(base, project, refresh)
  const current = draft.gallery?.selection ?? null
  const options = choices(data?.options, p.entries)
  function select(selection: BookGallery['selection']) {
    const files = draft.gallery?.files.filter((f) => draft.styleIds.includes(f.entryId)) ?? []
    p.save({ gallery: { projectId, selection, files } })
  }
  return (
    <>
      <BookBundle {...p} refresh={() => reload((x) => x + 1)} />
      <p className={styles.note}>
        模板按版本保存。图鉴参考和历史记录仅提供关联信息，画面来自上方自有视频。更换方案会移除仅属于旧方案的附件。图鉴融合最多
        8 张图、合计 8 MiB，样片占 6 张，海报占 1 张。
      </p>
      {data?.error ? <p role="alert">部分图鉴数据无法读取，请收起后重开。</p> : null}
      {data && <Warnings draft={draft} options={options} tasks={data.tasks} entries={p.entries} />}
      <div className={styles.toolbar}>
        <Association options={options} current={current} select={select} draft={draft} disabled={disabled} />
        {data?.tasks.length ? (
          <Tasks
            project={project}
            tasks={data.tasks}
            disabled={disabled}
            video={!!draft.referenceVideo}
            select={select}
          />
        ) : null}
      </div>
      {draft.gallerySummary?.styles.map((s) => (
        <Files key={s.id} {...p} style={s} />
      ))}
    </>
  )
}
function Tasks({
  tasks,
  project,
  disabled,
  video,
  select,
}: {
  tasks: Awaited<ReturnType<typeof loadOptions>>['tasks']
  project: string
  disabled: boolean
  video: boolean
  select: (s: Selection) => void
}) {
  const { id, set, task } = useTask(project)
  return (
    <>
      <label className={styles.field}>
        浏览图鉴任务
        <select disabled={disabled} value={id} onChange={(e) => set(e.target.value)}>
          <option value="">选择任务</option>
          {tasks.map((t) => (
            <option key={t.taskId} value={t.taskId}>
              {t.title} · {t.templateName} v{t.templateVersion}
            </option>
          ))}
        </select>
      </label>
      {id && task === null ? <span role="alert">任务无法读取</span> : null}
      {task && task.taskId === id ? (
        <label className={styles.field}>
          应用任务行
          <select
            disabled={disabled}
            value=""
            onChange={(e) => select({ kind: 'task', taskId: id, itemKey: e.target.value })}
          >
            <option disabled value="">
              选择一行
            </option>
            {task.items.map((i) => (
              <option
                key={i.itemKey}
                value={i.itemKey}
                disabled={!video && ['history-footage', 'gallery-reference'].includes(i.binding.kind)}
              >
                {i.label} · {BINDING_LABELS[i.binding.kind]}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </>
  )
}
type Slot = 'source' | 'guide' | 'visual'
const slots: Record<Slot, string> = { source: '来源文本', guide: '风格指南', visual: '海报或样片' }
function slot(kind: string) {
  return ['poster', 'preview'].includes(kind) ? 'visual' : kind
}
function Files(p: Props & { style: { id: string; name: string; canPreview: boolean } }) {
  const { style, draft, projectId } = p
  const gallery = draft.gallery ?? { projectId, selection: null, files: [] }
  const match = (s: Slot, f: BookGallery['files'][number]) => f.entryId === style.id && slot(f.kind) === s
  function choose(s: Slot, id: string) {
    const files = gallery.files.filter((f) => !match(s, f))
    const asset = p.assets.find((a) => a.versionId === id)
    if (asset) {
      const kind = s === 'visual' ? (asset.contentType.startsWith('image/') ? 'poster' : 'preview') : s
      files.push({ entryId: style.id, kind, assetId: asset.assetId, versionId: id })
    }
    p.save({ gallery: { ...gallery, files } })
  }
  return (
    <div>
      <strong>生效风格 · {style.name}</strong>
      <p className={styles.note}>
        默认使用授权说明。可附加项目内的文本和 JPEG、PNG、WebP{style.canPreview ? ' 或视频' : ''}。
      </p>
      <div className={styles.toolbar}>
        {(Object.keys(slots) as Slot[]).map((s) => (
          <FileSelect
            key={s}
            name={slots[s]}
            disabled={p.disabled}
            value={gallery.files.find((f) => match(s, f))?.versionId ?? ''}
            choices={filterChoices(p, s)}
            change={(id) => choose(s, id)}
          />
        ))}
      </div>
    </div>
  )
}
function filterChoices(p: Props & { style: { canPreview: boolean } }, s: Slot) {
  return p.assets.filter((a) =>
    s === 'visual'
      ? ['image/jpeg', 'image/png', 'image/webp'].includes(a.contentType) ||
        (p.style.canPreview && a.contentType.startsWith('video/'))
      : ['text/plain', 'text/markdown', 'application/json'].includes(a.contentType),
  )
}
function FileSelect({
  name,
  disabled,
  value,
  choices,
  change,
}: {
  name: string
  disabled: boolean
  value: string
  choices: Choice[]
  change: (id: string) => void
}) {
  return (
    <label className={styles.field}>
      {name}
      <select disabled={disabled} value={value} onChange={(e) => change(e.target.value)}>
        <option value="">不附加</option>
        {value && !choices.some((a) => a.versionId === value) ? (
          <option value={value}>版本不可读，请重选</option>
        ) : null}
        {choices.map((a) => (
          <option key={a.versionId} value={a.versionId}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  )
}
function Association({
  options,
  current,
  select,
  draft,
  disabled,
}: {
  options: Option[]
  current: BookGallery['selection']
  select: (s: BookGallery['selection']) => void
  draft: StudioDraft
  disabled: boolean
}) {
  return (
    <label className={styles.field}>
      图鉴模板与关联
      <select
        disabled={disabled}
        value={key(current)}
        onChange={(e) => select(options.find((o) => key(o.value) === e.target.value)?.value ?? null)}
      >
        <option value="">不关联</option>
        {current && !options.some((o) => key(o.value) === key(current)) ? (
          <option value={key(current)}>已保存 · {draft.gallerySummary?.labels.join(' · ')}</option>
        ) : null}
        {options.map((o) => (
          <option key={key(o.value)} value={key(o.value)} disabled={o.needsVideo && !draft.referenceVideo}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}
function useTask(project: string) {
  const [id, set] = useState('')
  const [task, show] = useState<GalleryTaskView | null>()
  useEffect(() => {
    let live = true
    if (id)
      void readGalleryTask(project, id).then((r) => {
        if (live) show(r.ok ? r.data : null)
      })
    return () => {
      live = false
    }
  }, [id, project])
  return { id, set, task }
}
function choices(items: Option[] | undefined, entries: GalleryEntryView[]) {
  const options: Option[] = [...(items ?? [])]
  for (const e of entries.filter((e) => e.referenceAllowed))
    options.push({
      label: '图鉴参考 · ' + e.name,
      value: { kind: 'reference', entryId: e.entryId },
      needsVideo: true,
    })
  return options
}
function Warnings({
  draft,
  options,
  tasks,
  entries,
}: {
  draft: StudioDraft
  options: Option[]
  tasks: Awaited<ReturnType<typeof loadOptions>>['tasks']
  entries: GalleryEntryView[]
}) {
  const s = draft.gallery?.selection
  if (draft.styleIds.some((id) => !entries.some((e) => e.entryId === id)))
    return <p role="alert">风格未加载或授权已失效，请核验后重新选择。</p>
  if (!s) return null
  if (s.kind === 'task' && tasks.some((t) => t.taskId === s.taskId)) return null
  if (
    s.kind === 'template' &&
    options.some((o) => o.value.kind === 'template' && o.value.templateId === s.templateId)
  )
    return null
  if (options.some((o) => key(o.value) === key(s))) return null
  return <p role="alert">已保存的图鉴关联不可用，请核验授权、退役或删除状态后重选。</p>
}
