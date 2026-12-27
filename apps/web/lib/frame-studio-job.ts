import { jobAttachmentOf, type StudioAttachment } from './frame-studio-attachments.ts'
import type { StudioDisplay, StudioSource } from './frame-studio-api.ts'
import type { FrameMapping, FrameMediaTime } from './frame-studio-rational.ts'

export type StudioSourceKind = 'material' | 'sample' | 'final' | 'output'

export const STUDIO_SOURCE_KINDS: readonly { readonly key: StudioSourceKind; readonly label: string }[] = [
  { key: 'material', label: '原始素材' },
  { key: 'sample', label: '当前样片（预览）' },
  { key: 'final', label: '成片' },
  { key: 'output', label: '输出视频' },
]

export const STUDIO_OUTPUT_SPEC = {
  format: 'jpeg',
  sizing: { mode: 'long-edge', maxLongEdge: 1280 },
  quality: 88,
} as const

export function playerMarkerOf(versionId: string): string {
  const suffix = versionId.replace(/[^A-Za-z0-9._:-]/gu, '_')
  return `STUDIO-${suffix}`.slice(0, 64)
}

export function authorizationExpiryIso(nowMs = Date.now(), ttlMs = 10 * 60 * 1000): string {
  return new Date(nowMs + ttlMs).toISOString()
}

export type BuildStudioJobInput = {
  readonly intentKey: string
  readonly projectRevision: number
  readonly source: StudioSource
  readonly sourceKind: StudioSourceKind
  readonly display: StudioDisplay
  readonly mapping: FrameMapping
  readonly point: FrameMediaTime
  readonly attachments: readonly StudioAttachment[]
  readonly authorizationExpiresAt?: string
}

export function buildStudioJobBody(input: BuildStudioJobInput): Record<string, unknown> {
  const { source } = input
  const statics = input.attachments.filter((entry) => entry.kind !== 'current')
  return {
    intentKey: input.intentKey,
    projectRevision: input.projectRevision,
    source: {
      ...(source.assetId === null ? {} : { assetId: source.assetId }),
      versionId: source.versionId,
      fileName: source.fileName,
      kind: input.sourceKind,
      marker: playerMarkerOf(source.versionId),
      sha256: source.sha256,
      byteSize: source.byteSize,
      objectVersion: source.objectVersion,
      authorizationExpiresAt: input.authorizationExpiresAt ?? authorizationExpiryIso(),
      width: input.display.displayWidth,
      height: input.display.displayHeight,
    },
    selection: {
      strategy: 'timestamp',
      point: input.point,
    },
    mapping: input.mapping,
    output: STUDIO_OUTPUT_SPEC,
    attachmentsBefore: statics.length,
    attachments: input.attachments.map(jobAttachmentOf),
  }
}

export function newStudioIntentKey(): string {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  return `cy-studio-${uuid}`
}

export type PendingUploadRecord = {
  readonly direct?: true
  readonly uploadId: string
  readonly fileName: string
  readonly byteSize: number
  readonly contentType: string
  readonly sha256: string
  readonly createdAt: string
}

function uploadStorageKey(workspaceId: string, projectId: string): string {
  return `optisensus:frame-studio:upload:${workspaceId}:${projectId}`
}

export function readPendingUpload(
  storage: Pick<Storage, 'getItem'>,
  workspaceId: string,
  projectId: string,
): PendingUploadRecord | undefined {
  try {
    const raw = storage.getItem(uploadStorageKey(workspaceId, projectId))
    if (raw === null) return undefined
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    const row = parsed as Record<string, unknown>
    const fields = ['uploadId', 'fileName', 'contentType', 'sha256', 'createdAt'] as const
    if (fields.some((key) => typeof row[key] !== 'string')) return undefined
    if (typeof row.byteSize !== 'number' || !Number.isFinite(row.byteSize)) return undefined
    return {
      uploadId: row.uploadId as string,
      fileName: row.fileName as string,
      byteSize: row.byteSize,
      contentType: row.contentType as string,
      sha256: row.sha256 as string,
      createdAt: row.createdAt as string,
      ...(row.direct === true ? { direct: true } : {}),
    }
  } catch {
    return undefined
  }
}

export function writePendingUpload(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  workspaceId: string,
  projectId: string,
  record: PendingUploadRecord | null,
): void {
  const key = uploadStorageKey(workspaceId, projectId)
  try {
    if (record === null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(record))
  } catch {
    // 存储不可用时仅影响刷新后的自动恢复提示。
  }
}

export function missingPartNumbers(upload: {
  readonly partCount: number
  readonly uploadedParts: readonly { readonly partNumber: number }[]
}): number[] {
  const uploaded = new Set(upload.uploadedParts.map((part) => part.partNumber))
  const missing: number[] = []
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    if (!uploaded.has(partNumber)) missing.push(partNumber)
  }
  return missing
}

export function partRange(
  byteSize: number,
  partSizeBytes: number,
  partNumber: number,
): { readonly start: number; readonly end: number } {
  const start = (partNumber - 1) * partSizeBytes
  const end = Math.min(byteSize, start + partSizeBytes)
  return { start, end }
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
