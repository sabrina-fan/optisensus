export type DeliveryWorkbench = 'ic' | 'cy' | 'jm'
export type DeliveryStatus = 'archiving' | 'partial_failure' | 'complete'
export type DeliveryItemStatus = 'pending' | 'uploaded' | 'failed'
export type DeliveryItemKind =
  | 'canvas'
  | 'media'
  | 'scene'
  | 'video'
  | 'subtitle'
  | 'project'
  | 'segment'
  | 'final'
  | 'draft'

export type DeliveryScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: DeliveryWorkbench
  projectId: string
}

export const DELIVERY_KINDS: Readonly<Record<DeliveryWorkbench, readonly DeliveryItemKind[]>> = {
  ic: ['canvas', 'media', 'scene'],
  cy: ['video', 'subtitle', 'project'],
  jm: ['segment', 'final', 'draft'],
}

export const DELIVERY_KIND_LABELS: Readonly<
  Record<DeliveryWorkbench, Readonly<Partial<Record<DeliveryItemKind, string>>>>
> = {
  ic: { canvas: '画布', media: '媒体', scene: '可编辑场景' },
  cy: { video: '成片', subtitle: '字幕', project: '剪辑工程' },
  jm: { segment: '分段视频', final: '合成成片', draft: '剪辑草稿' },
}

export type DeliveryItemInput = {
  itemKey: string
  kind: DeliveryItemKind
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  content: Buffer
}

export type DeliveryArchiveItemInput = Omit<DeliveryItemInput, 'content'> & {
  content: Buffer | null
  platformVersionId?: string
}

export type DeliveryArchiveRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: DeliveryWorkbench
  projectId: string
  archiveDate: string
  archiveKey: string | null
  requestHash: string
  status: DeliveryStatus
  createdByUserId: string
  manifest: unknown
  manifestSha256: string | null
  generatedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export type DeliveryItemRecord = {
  id: string
  archiveId: string
  workspaceId: string
  ownerNamespace: string
  workbench: DeliveryWorkbench
  projectId: string
  position: number
  itemKey: string
  kind: DeliveryItemKind
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  content: Buffer | null
  status: DeliveryItemStatus
  platformVersionId: string | null
  attempts: number
  lastErrorCode: string | null
  createdAt: Date
  updatedAt: Date
}

export type DeliveryGrantRecord = {
  id: string
  archiveId: string
  itemId: string
  workspaceId: string
  ownerNamespace: string
  workbench: DeliveryWorkbench
  projectId: string
  platformVersionId: string
  expiresAt: Date
  createdByUserId: string
  renewedFromGrantId: string | null
  createdAt: Date
}

export type DeliveryManifestItem = {
  itemKey: string
  kind: DeliveryItemKind
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  versionId: string
}

export type DeliveryManifest = {
  schema: 'optisensus.delivery-manifest.v1'
  archiveId: string
  workbench: DeliveryWorkbench
  projectId: string
  archiveDate: string
  generatedAt: string
  totalByteSize: number
  items: DeliveryManifestItem[]
}

export type DeliveryItemView = {
  id: string
  itemKey: string
  kind: DeliveryItemKind
  kindLabel: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  status: DeliveryItemStatus
  versionId: string | null
  attempts: number
  lastErrorCode: string | null
  createdAt: string
  updatedAt: string
}

export type DeliveryArchiveSummaryView = {
  id: string
  projectId: string
  workbench: DeliveryWorkbench
  archiveDate: string
  archiveKey: string | null
  status: DeliveryStatus
  manifestSha256: string | null
  generatedAt: string | null
  itemCount: number
  uploadedCount: number
  createdAt: string
  updatedAt: string
}

export type DeliveryArchiveView = DeliveryArchiveSummaryView & {
  manifest: DeliveryManifest | null
  items: DeliveryItemView[]
}

export type DeliveryGrantView = {
  grantId: string
  archiveId: string
  itemId: string
  versionId: string
  url: string
  method: string
  purpose: 'transfer'
  expiresAt: string
  renewedFromGrantId: string | null
}
