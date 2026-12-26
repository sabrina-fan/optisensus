import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'
import type { StudioDraft } from './books/studio.js'
import type { GallerySummary } from './books/studio-gallery.js'
import { BookError } from './books/errors.js'
import type { GalleryStore } from './gallery-store.js'
import type { GalleryProjectScope, GalleryBindingSnapshot } from './gallery/types.js'
import {
  authorizationActive,
  entryReferenceAllowed,
  entryStyleBindable,
  clipReferenceAllowed,
} from './gallery/domain.js'
import { snapshotForVersion } from './gallery/presentations.js'

function denied(message = '图鉴不存在或授权已失效，请重新选择。'): never {
  throw new BookError('BOOK_STYLE_INVALID', message)
}
async function entry(store: GalleryStore, scope: ServiceScope, id: string) {
  const record = await store.entryByKey(scope, id)
  if (!record || !entryStyleBindable(record, new Date())) denied()
  const { name, note, family } = record
  return { id, name, note, family, canPreview: entryReferenceAllowed(record, new Date()) }
}
type Context = {
  runtime: BookStudioRuntime
  scope: ServiceScope
  store: GalleryStore
  summary: GallerySummary
  styles: Map<string, Awaited<ReturnType<typeof entry>>>
}
async function template(c: Context, templateId: string, version: number, hash?: string) {
  const { workspaceId, ownerNamespace, workbench } = c.scope
  const saved = await (
    await c.runtime.templates.store()
  )
    .read({
      scope: { workspaceId, ownerNamespace, workbench },
      kind: 'editing-style',
      templateId,
      version,
      purpose: 'new-run',
    })
    .catch(() => denied('模板版本不可用或已退役，请重新选择。'))
  const snapshot = snapshotForVersion(saved)
  if (
    !snapshot ||
    !authorizationActive(snapshot.authorization, new Date()) ||
    (hash && saved.snapshotHash !== hash)
  )
    denied()
  const { entryId, name, note, family } = snapshot.style
  const live = entryId ? await entry(c.store, c.scope, entryId) : null
  const id = entryId ?? templateId
  const source = snapshot.preview?.source
  const canPreview = allowed(source, live?.canPreview)
  c.styles.set(id, { id, name, note, family, canPreview })
  c.summary.labels.push(saved.name + ' v' + String(version))
  c.summary.snapshotHash = saved.snapshotHash
}
function allowed(source: string | undefined, live = true) {
  return !!source && source !== 'adapted' && source !== 'hub-example' && live
}
type Binding =
  | GalleryBindingSnapshot
  | { kind: 'reference'; entryId: string }
  | { kind: 'history'; clipId: string; version: number }
async function bind(c: Context, scope: GalleryProjectScope, b: Binding, video: boolean) {
  if (b.kind === 'none') return
  if ('authorization' in b && !authorizationActive(b.authorization, new Date())) denied()
  if (b.kind === 'gallery-style') {
    if (!c.styles.has(b.entryId)) c.styles.set(b.entryId, await entry(c.store, c.scope, b.entryId))
    return
  }
  if (!video) denied('图鉴和历史记录未存储视频，请先关联本项目的自有参考视频。')
  return bindVideo(c, scope, b)
}
async function bindVideo(c: Context, scope: GalleryProjectScope, b: Exclude<Binding, { kind: 'none' }>) {
  if ('clipId' in b) {
    const clip = await c.store.clipById(scope, b.clipId)
    if (!clip || clip.version !== b.version || !clipReferenceAllowed(clip, new Date()))
      denied('历史成片已删除或授权失效。')
    c.summary.labels.push(clip.title + ' v' + String(clip.version))
    return
  }
  const ref = await entry(c.store, c.scope, b.entryId)
  if (!ref.canPreview) denied()
  c.summary.labels.push('参考关联 · ' + ref.name)
}
async function resolveSelection(c: Context, g: NonNullable<StudioDraft['gallery']>, video: boolean) {
  const { workspaceId, ownerNamespace, workbench } = c.scope
  const scope = { workspaceId, ownerNamespace, workbench, projectId: g.projectId }
  const s = g.selection
  if (!s) return
  if (s.kind === 'template') return template(c, s.templateId, s.version)
  if (s.kind !== 'task') return bind(c, scope, s, video)
  const row = await c.store.taskById(scope, s.taskId)
  const item = row?.items.find((i) => i.itemKey === s.itemKey)
  if (!row || !item) denied('找不到本项目的图鉴任务行。')
  const { task } = row
  c.summary.labels.push(task.title + ' · ' + item.label)
  await template(c, task.templateId, task.templateVersion, task.templateSnapshotHash)
  await bind(c, scope, item.binding, video)
}
export async function bookGallery(runtime: BookStudioRuntime, scope: ServiceScope, draft: StudioDraft) {
  const summary: GallerySummary = { labels: [], styles: [] }
  if (!draft.gallery && !draft.styleIds.length) return { summary, styles: [] }
  const c: Context = { runtime, scope, summary, styles: new Map(), store: await runtime.gallery.store() }
  if (draft.gallery) await resolveSelection(c, draft.gallery, !!draft.referenceVideo)
  for (const id of draft.styleIds) if (!c.styles.has(id)) c.styles.set(id, await entry(c.store, scope, id))
  if (c.styles.size > 6) denied('含模板在内最多融合六款风格。')
  const styles = [...c.styles.values()]
  summary.styles = styles.map(({ id, name, canPreview }) => ({ id, name, canPreview }))
  return { summary, styles }
}
