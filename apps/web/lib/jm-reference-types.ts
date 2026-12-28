import type { Cny } from './cny.ts'
export type ReferenceRole = 'person' | 'product' | 'location' | 'wardrobe' | 'scene_image'
export type ReferenceStatus = 'active' | 'removed'
export type ReferenceHistoryEvent = 'bound' | 'replaced' | 'removed' | 'copied_from'
export type ReferenceMediaKind = 'image' | 'video'

export type ReferenceCrop = { x: number; y: number; width: number; height: number }
export type ReferenceTrim = { start: number; duration: number }

export type ReferenceSource = {
  kind: 'upload' | 'attach'
  platformVersionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  width: number | null
  height: number | null
}

export type ReferenceProcessed = {
  kind: ReferenceMediaKind
  platformVersionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  width: number | null
  height: number | null
  audio: boolean | null
  version: string
  crop: ReferenceCrop | null
  trim: ReferenceTrim | null
}

export type ReferenceHistoryEntry = {
  event: ReferenceHistoryEvent
  revision: number
  platformVersionId: string
  at: string
  previousRevision: number | null
  staleSegmentIndexes: number[]
  sourceTaskId: string | null
  sourceRevision: number | null
}

export type ReferenceView = {
  role: ReferenceRole
  revision: number
  status: ReferenceStatus
  source: ReferenceSource
  processed: ReferenceProcessed
  history: ReferenceHistoryEntry[]
}

export type WardrobeSource = {
  platformVersionId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number
  height: number
  boundAt: string
}

export type WardrobeQuality = {
  frameWidth: number
  frameHeight: number
  outputWidth: number
  outputHeight: number
  scale: number
}

export type WardrobeExtraction = {
  id: string
  cacheKey: string
  sourceVersionId: string
  sourceSha256: string
  cropVersion: string
  cropRegion: ReferenceCrop
  platformVersionId: string
  imageSha256: string
  byteSize: number
  width: number
  height: number
  executionId: string
  extractedAt: string
  quality: WardrobeQuality
}

export type WardrobeUsage = {
  index: number
  outfitMode: string
  outfitCustom: string
  outfitKey: string
  sameOutfit: boolean
  usesFirstSegmentWardrobe: boolean
  stale: boolean
  staleReason: string | null
  extractionId: string | null
}

export type FirstSegmentWardrobe = {
  enabled: boolean
  ready: boolean
  stale: boolean
  staleReason: string | null
  source: WardrobeSource | null
  extraction: WardrobeExtraction | null
  usages: WardrobeUsage[]
}

export type AppearancePromptHistory = {
  version: number
  segmentIndex: number
  previousOverride: string | null
  previousPrompt: string | null
  nextOverride: string | null
  reason: 'edit' | 'reset'
  at: string
}

export type AppearanceBudget = {
  sourceBudgetCny?: Cny | null
  sourceSpentCny?: Cny | null
  targetBudgetCny?: Cny | null
  targetSpentCny?: Cny | null
  sourceBudget: number
  sourceSpent: number
  targetBudget: number
  targetSpent: number
  relation: 'copied_without_charge'
}

export type AppearanceSegmentMapEntry = {
  sourceIndex: number
  targetIndex: number
  outfitChanged: boolean
}

export type AppearanceCopy = {
  copyId: string
  sourceTaskId: string
  targetTaskId: string
  sourceReferences: ReferenceView[]
  targetReferences: ReferenceView[]
  promptHistory: AppearancePromptHistory[]
  budget: AppearanceBudget
  segmentMap: AppearanceSegmentMapEntry[]
  createdAt: string
}

export type ReferenceState = {
  locked: boolean
  taskId: string
  taskVersion: number
  references: {
    person: ReferenceView | null
    product: ReferenceView | null
    scene_image: ReferenceView | null
    location: ReferenceView | null
    wardrobe: ReferenceView | null
  }
  firstSegmentWardrobe: FirstSegmentWardrobe
  pendingReconfirmSegmentIndexes: number[]
  appearanceCopies: AppearanceCopy[]
}

export type ReferenceMutationResult = {
  changed: boolean
  replaced: boolean
  taskVersion: number
  staleSegmentIndexes: number[]
  blockedSegmentIndexes: number[]
  unchangedSegmentIndexes: number[]
  reference: ReferenceView
  state: ReferenceState
}

export type ReferenceReconfirmResult = {
  changed: boolean
  taskVersion: number
  confirmedSegmentIndexes: number[]
  unchangedSegmentIndexes: number[]
  state: ReferenceState
}

export type ReferenceUploadGrant = { url: string; method: string; expiresAt: string }

export type ReferenceUploadTicket = {
  role: ReferenceRole
  uploadId: string
  status: string
  fileName: string
  contentType: string
  byteSize: number
  partSizeBytes: number
  partCount: number
  uploadedParts: Record<string, unknown>[]
  expiresAt: string
  graceUntil: string
  uploadGrant?: ReferenceUploadGrant
}

export type WardrobeExtractionResult = {
  taskId: string
  taskVersion: number
  cacheHit: boolean
  extraction: WardrobeExtraction
  firstSegmentWardrobe: FirstSegmentWardrobe
  usedSegmentIndexes: number[]
  frozenAffectedIndexes: number[]
  staleSegmentIndexes: number[]
  unchangedSegmentIndexes: number[]
}

export type ReferenceCropDraft = { x: string; y: string; width: string; height: string }
export type ReferenceTrimDraft = { start: string; duration: string }

export type AppearanceCopyMode = 'keep' | 'base' | 'custom' | 'pool'
export type AppearanceCopyRow = { segmentNumber: number; mode: string; custom: string }
export type AppearanceCopyRequest = {
  name: string | null
  segmentOutfits: { index: number; outfitMode: 'base' | 'custom' | 'pool'; outfitCustom: string }[]
}
