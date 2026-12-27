import { policyFingerprintOf } from './policy-fingerprint.ts'
import { MP006_UNPINNED_VERSION, type SpeechSubmitInput } from './mp-006-contract.ts'
import { STUDIO_FPS, STUDIO_HEIGHT, STUDIO_WIDTH } from './books/studio-constants.ts'
import type { ModelCapabilityView } from './mp-005-views.ts'
import type { BookTranscriptionMode } from './book-transcription-policy.ts'

export type BookCachePolicyScope = {
  readonly userId: string
  readonly workspaceId: string
  readonly workbench: string
  readonly ownerNamespace: string
  readonly role: string
  readonly canWrite: boolean
}

export type BookTimelineAudio = {
  readonly versionId: string
  readonly sha256: string
  readonly byteSize: number
}

export function bookTimelinePolicyFingerprint(input: {
  readonly scope: BookCachePolicyScope
  readonly bookId: string
  readonly draftId: string
  readonly audio: BookTimelineAudio
  readonly capability: ModelCapabilityView
  readonly model: SpeechSubmitInput['model']
  readonly transcription: {
    readonly mode: BookTranscriptionMode
    readonly vocabulary: string | null
  }
}): string {
  const { capability } = input
  return policyFingerprintOf({
    schema: { cache: 'book-timeline-v4', timelineSchema: '1.0' },
    scope: input.scope,
    media: {
      kind: 'audio',
      bookId: input.bookId,
      draftId: input.draftId,
      versionId: input.audio.versionId,
      sha256: input.audio.sha256,
      byteSize: input.audio.byteSize,
    },
    model: {
      purpose: capability.purpose,
      profileKey: capability.profileKey,
      provider: capability.provider,
      modelId: capability.modelId,
      configVersion: capability.configVersion,
      parametersSchema: capability.parameters,
      requestParameters: input.model.parameters,
    },
    transcription: {
      mode: input.transcription.mode,
      vocabulary: input.transcription.vocabulary,
    },
    timeGranularity: {
      unit: 'millisecond',
      contract: MP006_UNPINNED_VERSION,
      timelineSchema: '1.0',
    },
    authorizationBoundary: {
      action: 'book_studio_lock',
      state: capability.authorization.state,
      authorized: capability.authorization.authorized,
      expiresAt: capability.authorization.expiresAt,
    },
    recipe: {
      id: input.model.profileKey,
      parameters: input.model.parameters,
    },
  })
}

export function bookFilmPolicyFingerprint(input: {
  readonly scope: BookCachePolicyScope
  readonly bookId: string
  readonly contentDigest: string
  readonly audio: BookTimelineAudio & { readonly contentType: string }
  readonly paletteOption: number
}): string {
  return policyFingerprintOf({
    schema: { cache: 'book-film-v2', filmCodec: 'studio-film-v1' },
    scope: input.scope,
    media: {
      kind: 'audio',
      bookId: input.bookId,
      versionId: input.audio.versionId,
      sha256: input.audio.sha256,
      byteSize: input.audio.byteSize,
      contentType: input.audio.contentType,
      contentDigest: input.contentDigest,
    },
    model: {
      renderer: 'book-studio-film',
      width: STUDIO_WIDTH,
      height: STUDIO_HEIGHT,
      fps: STUDIO_FPS,
    },
    timeGranularity: {
      unit: 'frame',
      fps: STUDIO_FPS,
      width: STUDIO_WIDTH,
      height: STUDIO_HEIGHT,
    },
    authorizationBoundary: {
      action: 'book_studio_finalize',
      state: 'active',
      authorized: input.scope.canWrite,
      role: input.scope.role,
    },
    recipe: {
      id: 'film-render-v1',
      paletteOption: input.paletteOption,
    },
  })
}
