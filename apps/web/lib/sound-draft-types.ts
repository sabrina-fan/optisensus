import type { SoundActionKind, SoundAssetRef, SoundProfile } from './sound-types.ts'

export type SoundExternalDraft = {
  key: string
  actionId: string
  assetId: string
  versionId: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
  source: string
  license: string
  author: string
}

export type SoundDraft = {
  profile: SoundProfile
  mutedShots: number[]
  externalSounds: SoundExternalDraft[]
}

export type SoundAudioOption = {
  id: string
  versionId: string
  name: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
}

export type SoundSaveRequestBody = {
  expectedRevision: number
  editorRevision: number
  profile: SoundProfile
  mutedShots: number[]
  externalSounds: {
    actionId: string
    assetId: string
    versionId: string
    source: string
    license: string
    author?: string
  }[]
}

export type SoundPreviewCue = {
  actionId: string
  shotIndex: number
  frame: number
  timeSeconds: number
  sampleStart: number
  kind: SoundActionKind
  label: string
  builtin: boolean
  softEligible: boolean
  catalogId: string
  source: string
  author: string
  license: string
  gainDb: number
  durationSeconds: number
  asset?: SoundAssetRef
}
