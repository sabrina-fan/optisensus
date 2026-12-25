import type { JmWorkbench } from './types.ts'

export type JmFinalCompositionSource = {
  index: number
  versionId: string
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  hasAudio: boolean
}

export type JmFinalCompositionRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  versionNumber: number
  sourceSegments: JmFinalCompositionSource[]
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  videoCodec: string
  pixelFormat: string
  audioCodec: string
  audioChannels: number
  audioSampleRate: number
  platformVersionId: string
  holderId: string
  assetId: string
  assetLinkId: string
  assetName: string
  archiveId: string
  archiveItemId: string
  archiveKey: string
  archiveDate: string
  archiveManifestSha256: string
  licenseProvider: string
  licenseAuthorized: boolean
  watermarkErase: boolean
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmFinalCompositionStoreScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
}

export type JmCreateFinalCompositionStoreInput = {
  id: string
  taskId: string
  scope: JmFinalCompositionStoreScope
  expectedVersion: number
  versionNumber: number
  sourceSegments: readonly JmFinalCompositionSource[]
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  videoCodec: string
  pixelFormat: string
  audioCodec: string
  audioChannels: number
  audioSampleRate: number
  platformVersionId: string
  holderId: string
  assetId: string
  assetLinkId: string
  assetName: string
  archiveId: string
  archiveItemId: string
  archiveKey: string
  archiveDate: string
  archiveManifestSha256: string
  licenseProvider: string
  licenseAuthorized: boolean
  watermarkErase: boolean
  createdByUserId: string
  now: Date
}
