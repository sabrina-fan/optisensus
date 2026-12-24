import {
  authorizationActive,
  clipReferenceAllowed,
  coverOf,
  entryReferenceAllowed,
  entryStyleBindable,
  previewOf,
} from './domain.ts'
import type {
  GalleryEntryRecord,
  GalleryEntryView,
  GalleryHistoryClipRecord,
  GalleryHistoryClipView,
  GalleryTaskItemRecord,
  GalleryTaskRecord,
  GalleryTaskView,
  StyleTemplateFrozen,
  StyleTemplateView,
} from './types.ts'

export function entryView(entry: GalleryEntryRecord, now: Date): GalleryEntryView {
  return {
    entryId: entry.entryKey,
    library: entry.library,
    kind: entry.kind,
    name: entry.name,
    family: entry.family,
    note: entry.note,
    cover: coverOf(entry),
    preview: previewOf(entry),
    coverSource: entry.coverSource,
    previewSource: entry.previewSource,
    authorization: entry.authorization,
    authorizationActive: authorizationActive(entry.authorization, now),
    referenceAllowed: entryReferenceAllowed(entry, now),
    styleBindable: entryStyleBindable(entry, now),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  }
}

export function clipView(clip: GalleryHistoryClipRecord, now: Date): GalleryHistoryClipView {
  return {
    clipId: clip.id,
    projectId: clip.projectId,
    title: clip.title,
    version: clip.version,
    status: clip.status,
    authorization: clip.authorization,
    authorizationActive: authorizationActive(clip.authorization, now),
    referenceAllowed: clipReferenceAllowed(clip, now),
    createdAt: clip.createdAt,
    updatedAt: clip.updatedAt,
  }
}

export function templateView(
  frozen: StyleTemplateFrozen,
  status: 'active' | 'retired',
  latestVersion: number,
): StyleTemplateView {
  return { ...frozen, status, latestVersion }
}

export function taskView(task: GalleryTaskRecord, items: readonly GalleryTaskItemRecord[]): GalleryTaskView {
  return {
    taskId: task.id,
    projectId: task.projectId,
    title: task.title,
    template: task.templateFrozen,
    items: items.map((item) => ({
      position: item.position,
      itemKey: item.itemKey,
      label: item.label,
      binding: item.binding,
    })),
    createdAt: task.createdAt,
  }
}
