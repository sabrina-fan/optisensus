import {
  LIBRARY_CATEGORIES,
  LIBRARY_CATEGORY_KEYS,
  LIBRARY_PURPOSES,
  LIBRARY_PURPOSE_KEYS,
} from './categories.ts'
import type { LibraryItemRecord, LibraryJobRecord, LibraryShotRecord } from './types.ts'

export type LibraryItemView = {
  id: string
  relativePath: string
  fileName: string
  kind: string
  category: string
  categoryLabel: string
  purpose: string
  purposeLabel: string
  bookId: string | null
  size: number
  sha256: string
  contentType: string
  durationMs: number | null
  width: number | null
  height: number | null
  corrupt: boolean
  createdAt: string
  updatedAt: string
}

export function itemView(item: LibraryItemRecord): LibraryItemView {
  return {
    id: item.id,
    relativePath: item.relativePath,
    fileName: item.fileName,
    kind: item.kind,
    category: item.category,
    categoryLabel: LIBRARY_CATEGORIES[item.category]?.label ?? item.category,
    purpose: item.purpose,
    purposeLabel: LIBRARY_PURPOSES[item.purpose] ?? item.purpose,
    bookId: item.bookId,
    size: item.byteSize,
    sha256: item.sha256,
    contentType: item.contentType,
    durationMs: item.durationMs,
    width: item.width,
    height: item.height,
    corrupt: item.corrupt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}

export function itemOptionsView(): {
  categories: { key: string; label: string }[]
  purposes: { key: string; label: string }[]
} {
  return {
    categories: LIBRARY_CATEGORY_KEYS.map((key) => ({ key, label: LIBRARY_CATEGORIES[key].label })),
    purposes: LIBRARY_PURPOSE_KEYS.map((key) => ({ key, label: LIBRARY_PURPOSES[key] })),
  }
}

function shotView(shot: LibraryShotRecord) {
  return {
    scene: shot.scene,
    itemId: shot.itemId,
    category: shot.category,
    tag: shot.tag,
    label: shot.label,
    startSeconds: shot.startSeconds,
    durationFrames: shot.durationFrames,
    intro: shot.intro,
  }
}

export function jobView(job: LibraryJobRecord) {
  return {
    id: job.id,
    bookId: job.bookId,
    batchId: job.batchId,
    status: job.status,
    shots: job.shots.map(shotView),
    leaseExpiresAt: job.leaseExpiresAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    committedAt: job.committedAt,
    cancelledAt: job.cancelledAt,
  }
}
