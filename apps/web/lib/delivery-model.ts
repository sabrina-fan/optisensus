import type { WorkbenchDetail, WorkbenchKind } from './workbench-model.ts'

export type DeliveryWorkbenchKind = WorkbenchKind
export type DeliveryKind =
  | 'canvas'
  | 'media'
  | 'scene'
  | 'video'
  | 'subtitle'
  | 'project'
  | 'segment'
  | 'final'
  | 'draft'
export type DeliveryItemStatus = 'pending' | 'uploaded' | 'failed'
export type DeliveryStatus = 'archiving' | 'partial_failure' | 'complete'

type DeliveryKindOption = { kind: DeliveryKind; label: string }

export type DeliveryWorkbenchConfig = {
  eyebrow: string
  title: string
  description: string
  kinds: readonly DeliveryKindOption[]
  primaryKind: DeliveryKind
}

export const DELIVERY_WORKBENCH_CONFIG: Readonly<Record<DeliveryWorkbenchKind, DeliveryWorkbenchConfig>> = {
  ic: {
    eyebrow: 'DELIVERY · 画布归档',
    title: '画布作品交付',
    description: '按日期将当前项目的画布、媒体与可编辑场景归档到云端，生成清单摘要并通过浏览器显式下载。',
    kinds: [
      { kind: 'canvas', label: '画布' },
      { kind: 'media', label: '媒体' },
      { kind: 'scene', label: '可编辑场景' },
    ],
    primaryKind: 'canvas',
  },
  cy: {
    eyebrow: 'DELIVERY · 成片归档',
    title: '成片作品交付',
    description: '按日期将成片、字幕与剪辑工程归档到云端，生成清单摘要并通过浏览器显式下载。',
    kinds: [
      { kind: 'video', label: '成片' },
      { kind: 'subtitle', label: '字幕' },
      { kind: 'project', label: '剪辑工程' },
    ],
    primaryKind: 'video',
  },
  jm: {
    eyebrow: 'DELIVERY · 成片归档',
    title: '成片作品交付',
    description: '按日期将分段视频、合成成片与剪辑草稿归档到云端，生成清单摘要并通过浏览器显式下载。',
    kinds: [
      { kind: 'segment', label: '分段视频' },
      { kind: 'final', label: '合成成片' },
      { kind: 'draft', label: '剪辑草稿' },
    ],
    primaryKind: 'final',
  },
}

export const MAX_DELIVERY_ITEM_BYTES = 262_144
export const MAX_DELIVERY_TOTAL_BYTES = 524_288
export const MAX_DELIVERY_ITEMS = 32

export type DeliveryItemView = {
  id: string
  itemKey: string
  kind: DeliveryKind
  kindLabel: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  status: DeliveryItemStatus
  versionId: string | null
  attempts: number
  lastErrorCode: string | null
  updatedAt: string
}

export type DeliveryManifestItemView = {
  itemKey: string
  kind: DeliveryKind
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  versionId: string
}

export type DeliveryManifestView = {
  schema: string
  archiveId: string
  workbench: DeliveryWorkbenchKind
  projectId: string
  archiveDate: string
  generatedAt: string
  totalByteSize: number
  items: DeliveryManifestItemView[]
}

export type DeliveryArchiveView = {
  id: string
  projectId: string
  workbench: DeliveryWorkbenchKind
  archiveDate: string
  archiveKey: string | null
  status: DeliveryStatus
  manifestSha256: string | null
  generatedAt: string | null
  itemCount: number
  uploadedCount: number
  createdAt: string
  updatedAt: string
  manifest: DeliveryManifestView | null
  items: DeliveryItemView[]
}

export type DeliveryArchiveSummaryView = Omit<DeliveryArchiveView, 'manifest' | 'items'>

export type DeliveryGrantView = {
  grantId: string
  archiveId: string
  itemId: string
  versionId: string
  url: string
  method: string
  purpose: string
  expiresAt: string
  renewedFromGrantId: string | null
}

export type DeliveryItemPayload = {
  itemKey: string
  kind: DeliveryKind
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  contentBase64: string
}

export function deliveryBasePath(workspaceId: string, workbench: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/projects/${encodeURIComponent(projectId)}/deliveries`
}

export function archivePath(basePath: string, archiveId: string): string {
  return `${basePath}/${encodeURIComponent(archiveId)}`
}

export function todayArchiveDate(now = new Date()): string {
  return now.toISOString().slice(0, 10)
}

export function deliveryItemKey(index: number, fileName: string): string {
  const stem = fileName
    .replace(/\.[^.]*$/u, '')
    .replace(/[^A-Za-z0-9._:-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 32)
  return `item-${index + 1}-${stem || 'file'}`.slice(0, 64)
}

const CONTENT_TYPE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9.+-]*$/u

export function deliveryContentType(fileName: string, reportedType: string): string {
  const normalized = reportedType.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  if (normalized.length <= 127 && CONTENT_TYPE_PATTERN.test(normalized)) return normalized
  const extension = fileName.toLowerCase().split('.').pop() ?? ''
  const fallback: Readonly<Record<string, string>> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    srt: 'text/plain',
    txt: 'text/plain',
    json: 'application/json',
    zip: 'application/zip',
  }
  return fallback[extension] ?? 'application/octet-stream'
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

export function buildDeliveryItemPayload(input: {
  index: number
  kind: DeliveryKind
  fileName: string
  contentType: string
  bytes: Uint8Array
  sha256: string
}): DeliveryItemPayload {
  return {
    itemKey: deliveryItemKey(input.index, input.fileName),
    kind: input.kind,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.bytes.length,
    sha256: input.sha256,
    contentBase64: bytesToBase64(input.bytes),
  }
}

export function validateDeliverySelection(
  files: readonly { fileName: string; byteSize: number; kind: DeliveryKind }[],
  workbench: DeliveryWorkbenchKind,
): string | undefined {
  if (files.length === 0) return '请先选择要归档的作品文件'
  if (files.length > MAX_DELIVERY_ITEMS) return `一次最多归档 ${MAX_DELIVERY_ITEMS} 个文件`
  const allowed = new Set(DELIVERY_WORKBENCH_CONFIG[workbench].kinds.map((entry) => entry.kind))
  let total = 0
  for (const file of files) {
    if (!allowed.has(file.kind)) return '交付项类型与当前工作台不匹配'
    if (file.byteSize <= 0) return `文件 ${file.fileName} 为空`
    if (file.byteSize > MAX_DELIVERY_ITEM_BYTES) {
      return `文件 ${file.fileName} 超过单文件 ${formatBytes(MAX_DELIVERY_ITEM_BYTES)} 上限`
    }
    total += file.byteSize
  }
  if (total > MAX_DELIVERY_TOTAL_BYTES) {
    return `归档文件总大小超过 ${formatBytes(MAX_DELIVERY_TOTAL_BYTES)}`
  }
  return undefined
}

export function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

export function shortDigest(value: string | null | undefined): string {
  if (!value) return '—'
  return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-8)}` : value
}

export function statusLabel(status: DeliveryStatus): string {
  if (status === 'complete') return '已归档'
  if (status === 'partial_failure') return '部分失败，可补传'
  return '归档中'
}

export function itemStatusLabel(status: DeliveryItemStatus): string {
  if (status === 'uploaded') return '已上传'
  if (status === 'failed') return '上传失败'
  return '排队中'
}

export function grantExpired(grant: Pick<DeliveryGrantView, 'expiresAt'>, nowMs = Date.now()): boolean {
  const expires = Date.parse(grant.expiresAt)
  return !Number.isFinite(expires) || expires <= nowMs
}

export function deliveryConfigFor(detail: WorkbenchDetail): DeliveryWorkbenchConfig {
  return DELIVERY_WORKBENCH_CONFIG[detail.workbench]
}

export function archiveSummaryOf(archive: DeliveryArchiveView): DeliveryArchiveSummaryView {
  return {
    id: archive.id,
    projectId: archive.projectId,
    workbench: archive.workbench,
    archiveDate: archive.archiveDate,
    archiveKey: archive.archiveKey,
    status: archive.status,
    manifestSha256: archive.manifestSha256,
    generatedAt: archive.generatedAt,
    itemCount: archive.itemCount,
    uploadedCount: archive.uploadedCount,
    createdAt: archive.createdAt,
    updatedAt: archive.updatedAt,
  }
}
