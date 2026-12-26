import { isDeepStrictEqual } from 'node:util'
import type { AccessResult } from './access-policy.js'
import { AccessError } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import type { SpeechTranscriptionView } from './mp-006-views.js'
import type { ScriptPairingHttpScope } from './script-pairing-http-support.js'
import { scriptPairingScopeOf } from './script-pairing-http-support.js'
import { SCRIPT_PAIRING_FAILURES, ScriptPairingError } from './script-pairing/errors.js'
import { buildTimestampedDraft } from './script-pairing/draft.js'
import type {
  DraftError,
  DraftOriginal,
  DraftStatus,
  ScriptDraftRecord,
  SpeechModelSelection,
} from './script-pairing/types.js'
import { boardView } from './script-pairing/views.js'
import type { ScriptPairingStore } from './script-pairing-store.js'

export type VideoAssetLink = {
  platformVersionId: string
  contentType: string
  sha256: string
  byteSize: number
}

export function invalidInput(): never {
  throw failureOf('SCRIPT_PAIRING_INVALID_INPUT')
}

export function failureOf(code: keyof typeof SCRIPT_PAIRING_FAILURES, message?: string): ScriptPairingError {
  return new ScriptPairingError(code, message ?? SCRIPT_PAIRING_FAILURES[code].message)
}

export async function resolveVideoAsset(
  assets: AssetStore,
  scope: ScriptPairingHttpScope,
  input: { assetId: string; versionId: string },
): Promise<VideoAssetLink> {
  const asset = await assets.assetById(input.assetId, scope.workspaceId, scope.ownerNamespace)
  const accessible = await accessibleAsset(assets, scope, asset)
  if (!accessible) throw failureOf('SCRIPT_PAIRING_ASSET_UNAVAILABLE')
  const link = await assets.versionLinkByPlatformId(input.versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== accessible.id) {
    throw failureOf('SCRIPT_PAIRING_ASSET_VERSION_UNAVAILABLE')
  }
  if (!link.contentType.toLowerCase().startsWith('video/')) {
    throw failureOf('SCRIPT_PAIRING_VIDEO_UNSUPPORTED')
  }
  return link
}

async function accessibleAsset(
  assets: AssetStore,
  scope: ScriptPairingHttpScope,
  asset: Awaited<ReturnType<AssetStore['assetById']>>,
): Promise<{ id: string } | null> {
  if (!asset || asset.status !== 'active') return null
  if (asset.projectId === scope.projectId) return asset
  const reference = await assets.referenceFor(
    scope.projectId,
    asset.id,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  return reference && reference.state === 'active' ? asset : null
}

export function platformFailureOf(error: unknown): { draftError: DraftError; rethrow: unknown } {
  if (error instanceof AccessError) {
    return {
      draftError: { code: error.code, message: error.message, retryable: error.status >= 500 },
      rethrow: error,
    }
  }
  if (error instanceof ScriptPairingError) {
    return {
      draftError: { code: error.code, message: error.message, retryable: false },
      rethrow: error,
    }
  }
  const failure = failureOf('SCRIPT_PAIRING_PLATFORM_RESPONSE_INVALID')
  return {
    draftError: { code: failure.code, message: failure.message, retryable: true },
    rethrow: failure,
  }
}

function viewFailure(error: SpeechTranscriptionView['error']): DraftError {
  if (error) {
    return { code: error.code, message: `转写失败：${error.code}`, retryable: error.retryable }
  }
  return { code: 'SPEECH_FAILED', message: '转写失败，请稍后重试', retryable: true }
}

export function settledView(view: SpeechTranscriptionView): {
  status: DraftStatus
  original: DraftOriginal | null
  error: DraftError | null
} {
  if (view.status === 'succeeded' && view.timeline !== null) {
    return { status: 'ready', original: buildTimestampedDraft(view.timeline), error: null }
  }
  if (view.status === 'succeeded' || view.status === 'failed' || view.status === 'cancelled') {
    return { status: 'failed', original: null, error: viewFailure(view.error) }
  }
  return { status: 'generating', original: null, error: null }
}

export type DraftSeed = {
  id: string
  scope: ScriptPairingHttpScope
  videoId: string
  transcriptionId: string | null
  status: DraftStatus
  model: SpeechModelSelection
  original: DraftOriginal | null
  corrected: ScriptDraftRecord['corrected']
  revision: number
  error: DraftError | null
  now: string
}

export function draftRecordOf(input: DraftSeed): ScriptDraftRecord {
  return {
    id: input.id,
    scope: scriptPairingScopeOf(input.scope),
    videoId: input.videoId,
    transcriptionId: input.transcriptionId,
    status: input.status,
    model: input.model,
    original: input.original,
    corrected: input.corrected,
    revision: input.revision,
    error: input.error,
    createdByUserId: input.scope.userId,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export async function persistDraft(
  store: ScriptPairingStore,
  scope: ScriptPairingHttpScope,
  existing: ScriptDraftRecord | null,
  draft: ScriptDraftRecord,
): Promise<ScriptDraftRecord> {
  if (existing === null) return store.createDraft(draft)
  const updated = await store.updateDraft(scriptPairingScopeOf(scope), draft.videoId, {
    transcriptionId: draft.transcriptionId,
    status: draft.status,
    model: draft.model,
    original: draft.original,
    corrected: draft.corrected,
    revision: draft.revision,
    error: draft.error,
    updatedAt: draft.updatedAt,
  })
  if (!updated) throw new Error('底稿记录更新失败')
  return updated
}

export async function boardResult(
  store: ScriptPairingStore,
  scope: ScriptPairingHttpScope,
  status: number,
): Promise<AccessResult> {
  const pairingScope = scriptPairingScopeOf(scope)
  const [videos, documents, drafts] = await Promise.all([
    store.listVideos(pairingScope),
    store.listDocuments(pairingScope),
    store.listDrafts(pairingScope),
  ])
  return { status, body: { status: 'ok', board: boardView({ videos, documents, drafts }) } }
}

export function reusableDraft(draft: ScriptDraftRecord, model: SpeechModelSelection): boolean {
  if (!draft.original && draft.status !== 'generating') return false
  if (!isDeepStrictEqual(draft.model, model)) throw failureOf('SCRIPT_PAIRING_DRAFT_CONFLICT')
  return true
}
