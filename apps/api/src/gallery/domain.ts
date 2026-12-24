import type {
  CoverSource,
  GalleryAuthorization,
  GalleryCover,
  GalleryEntryRecord,
  GalleryHistoryClipRecord,
  GalleryPreview,
  PreviewSource,
  StyleTemplateSnapshot,
} from './types.ts'

const COVER_LABELS: Readonly<Record<CoverSource, string>> = {
  illustration: '示意封面',
  source: '原库封面',
  catalog: '图鉴封面',
  'hub-example': '本地演示封面',
}

const PREVIEW_LABELS: Readonly<Record<PreviewSource, string>> = {
  adapted: '旧版近似演示',
  'hub-example': '本地演示',
  source: '原库样片',
  native: '原生渲染样片',
  official: '官方样片',
  catalog: '图鉴样片',
}

const NON_REFERENCE_PREVIEWS: readonly PreviewSource[] = ['adapted', 'hub-example']

export function authorizationActive(auth: GalleryAuthorization, now: Date): boolean {
  if (auth.status !== 'authorized') return false
  if (auth.expiresAt === null) return true
  const expiresAt = Date.parse(auth.expiresAt)
  return Number.isFinite(expiresAt) && expiresAt > now.getTime()
}

export function entryReferenceAllowed(entry: GalleryEntryRecord, now: Date): boolean {
  if (!authorizationActive(entry.authorization, now)) return false
  if (entry.previewSource === null) return false
  return !NON_REFERENCE_PREVIEWS.includes(entry.previewSource)
}

export function entryStyleBindable(entry: GalleryEntryRecord, now: Date): boolean {
  return authorizationActive(entry.authorization, now)
}

export function clipReferenceAllowed(clip: GalleryHistoryClipRecord, now: Date): boolean {
  return clip.status === 'ready' && authorizationActive(clip.authorization, now)
}

export function coverOf(entry: GalleryEntryRecord): GalleryCover {
  return { source: entry.coverSource, label: COVER_LABELS[entry.coverSource] }
}

export function previewOf(entry: GalleryEntryRecord): GalleryPreview | null {
  if (entry.previewSource === null) return null
  return { source: entry.previewSource, label: PREVIEW_LABELS[entry.previewSource] }
}

export function snapshotFromEntry(entry: GalleryEntryRecord): StyleTemplateSnapshot {
  return {
    style: {
      entryId: entry.entryKey,
      library: entry.library,
      kind: entry.kind,
      name: entry.name,
      family: entry.family,
      note: entry.note,
    },
    cover: coverOf(entry),
    preview: previewOf(entry),
    authorization: { ...entry.authorization },
  }
}
