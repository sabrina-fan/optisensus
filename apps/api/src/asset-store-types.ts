export type StoreInput = {
  workspaceId: string
  ownerNamespace: string
}

export type ReferenceKey = StoreInput & {
  referenceId: string
  projectId: string
  assetId: string
}

export type CreateUploadIntentInput = StoreInput & {
  id: string
  projectId: string
  workbench: string
  createdByUserId: string
  fileName: string
  contentType: string
  byteSize: number
}

export type CreateAssetCompleteInput = StoreInput & {
  uploadId: string
  projectId: string
  assetId: string
  name: string
  category: string
  purpose: string
  linkId: string
  platformVersionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  referenceId: string
  holderId: string
}

export type AddVersionCompleteInput = StoreInput & {
  uploadId: string
  projectId: string
  assetId: string
  expectedCurrentLinkId: string | null
  linkId: string
  versionNumber: number
  platformVersionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  releaseOutboxId: string
  oldPlatformVersionId: string
  libraryHolderId: string
}

export type CreateReferenceInput = StoreInput & {
  id: string
  assetId: string
  versionLinkId: string
  platformVersionId: string
  projectId: string
  holderId: string
  state: string
}

export type ReplaceReferenceInput = StoreInput & {
  referenceId: string
  assetId: string
  projectId: string
  expectedPlatformVersionId: string
  versionLinkId: string
  platformVersionId: string
  outboxId: string
  oldPlatformVersionId: string
  holderId: string
}

export type OutboxInput = StoreInput & {
  id: string
  platformVersionId: string
  holderId: string
  operation?: 'release' | 'acquire'
}

export type CreatePendingReferenceInput = CreateReferenceInput & {
  outboxId: string
}

export type RegisterGeneratedArtifactInput = StoreInput & {
  projectId: string
  assetId: string
  linkId: string
  assetName: string
  category: string
  purpose: string
  platformVersionId: string
  digest: string
  byteSize: number
  mediaType: string
  fileName: string
}
