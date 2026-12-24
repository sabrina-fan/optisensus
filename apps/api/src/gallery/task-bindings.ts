import type { GalleryStore } from '../gallery-store.ts'
import { authorizationActive, coverOf, entryReferenceAllowed, previewOf } from './domain.ts'
import { GalleryError } from './errors.ts'
import type { TaskItemInput } from './policy-task.ts'
import type {
  GalleryBindingSnapshot,
  GalleryEntryRecord,
  GalleryHistoryClipRecord,
  GalleryProjectScope,
} from './types.ts'

export type ResolvedTaskItem = {
  itemKey: string
  label: string
  binding: GalleryBindingSnapshot
}

async function gallerySnapshot(
  store: GalleryStore,
  scope: GalleryProjectScope,
  binding: Extract<TaskItemInput['binding'], { entryId: string }>,
  now: Date,
): Promise<GalleryBindingSnapshot> {
  const entry = await store.entryByKey(scope, binding.entryId)
  if (!entry) throw new GalleryError('GALLERY_ENTRY_NOT_FOUND')
  if (!authorizationActive(entry.authorization, now)) throw new GalleryError('GALLERY_UNAUTHORIZED')
  if (binding.kind === 'gallery-reference' && !entryReferenceAllowed(entry, now)) {
    throw new GalleryError('GALLERY_REFERENCE_UNAVAILABLE')
  }
  return galleryBindingSnapshot(binding.kind, entry)
}

function galleryBindingSnapshot(
  kind: 'gallery-reference' | 'gallery-style',
  entry: GalleryEntryRecord,
): GalleryBindingSnapshot {
  return {
    kind,
    entryId: entry.entryKey,
    name: entry.name,
    library: entry.library,
    family: entry.family,
    cover: coverOf(entry),
    preview: previewOf(entry),
    authorization: { ...entry.authorization },
  }
}

async function historySnapshot(
  store: GalleryStore,
  scope: GalleryProjectScope,
  clipId: string,
  now: Date,
): Promise<GalleryBindingSnapshot> {
  const clip = await store.clipById(scope, clipId)
  if (!clip) throw new GalleryError('HISTORY_NOT_FOUND')
  if (clip.status === 'deleted') throw new GalleryError('HISTORY_FOOTAGE_DELETED')
  if (!authorizationActive(clip.authorization, now)) throw new GalleryError('HISTORY_UNAUTHORIZED')
  return historyBindingSnapshot(clip)
}

function historyBindingSnapshot(clip: GalleryHistoryClipRecord): GalleryBindingSnapshot {
  return {
    kind: 'history-footage',
    clipId: clip.id,
    title: clip.title,
    version: clip.version,
    authorization: { ...clip.authorization },
  }
}

async function resolveOne(
  store: GalleryStore,
  scope: GalleryProjectScope,
  item: TaskItemInput,
  now: Date,
): Promise<ResolvedTaskItem> {
  const binding = item.binding
  if (binding.kind === 'none') {
    return { itemKey: item.itemKey, label: item.label, binding: { kind: 'none' } }
  }
  if (binding.kind === 'history-footage') {
    const snapshot = await historySnapshot(store, scope, binding.clipId, now)
    return { itemKey: item.itemKey, label: item.label, binding: snapshot }
  }
  const snapshot = await gallerySnapshot(store, scope, binding, now)
  return { itemKey: item.itemKey, label: item.label, binding: snapshot }
}

export async function resolveTaskBindings(
  store: GalleryStore,
  scope: GalleryProjectScope,
  items: readonly TaskItemInput[],
  now: Date,
): Promise<ResolvedTaskItem[]> {
  const resolved: ResolvedTaskItem[] = []
  for (const item of items) resolved.push(await resolveOne(store, scope, item, now))
  return resolved
}
