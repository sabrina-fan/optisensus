import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import type { SpeechSubmitInput } from './mp-006-contract.js'
import type { SpeechTranscriptionView } from './mp-006-views.js'
import { requestDigestOf } from './observability-records.js'
import { ScriptPairingContextService } from './script-pairing-context.service.js'
import type { ScriptPairingHttpScope, ScriptPairingRoute } from './script-pairing-http-support.js'
import { scriptPairingScopeOf } from './script-pairing-http-support.js'
import { parseCorrectionsBody, parseTranscribeBody } from './script-pairing/policy.js'
import { resolvePairing } from './script-pairing/matching.js'
import type {
  ScriptDraftRecord,
  ScriptPairingScope,
  ScriptPairingVideoRecord,
  SpeechModelSelection,
} from './script-pairing/types.js'
import type { ScriptPairingStore } from './script-pairing-store.js'
import {
  boardResult,
  draftRecordOf,
  failureOf,
  invalidInput,
  persistDraft,
  platformFailureOf,
  reusableDraft,
  settledView,
} from './script-pairing-service-shared.js'

type DraftAttempt = {
  scope: ScriptPairingHttpScope
  videoId: string
  existing: ScriptDraftRecord | null
  model: SpeechModelSelection
}

@Injectable()
export class ScriptPairingDraftService {
  private readonly pending = new Map<string, { signature: string; result: Promise<AccessResult> }>()

  constructor(@Inject(ScriptPairingContextService) private readonly context: ScriptPairingContextService) {}

  transcribe(route: ScriptPairingRoute, videoId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'transcribe_script_pairing_video', true, async (scope) => {
      const parsed = parseTranscribeBody(body)
      if (!parsed.ok) invalidInput()
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      const video = await store.findVideo(pairingScope, videoId)
      if (!video) throw failureOf('SCRIPT_PAIRING_VIDEO_NOT_FOUND')
      await this.assertTranscribable(store, pairingScope, video, parsed.value.pairedScriptId)
      const signature = requestDigestOf([scope.userId, parsed.value])
      const pending = this.pending.get(video.id)
      if (pending) {
        if (signature !== pending.signature) throw failureOf('SCRIPT_PAIRING_DRAFT_CONFLICT')
        return pending.result
      }
      const result = this.transcribeVideo(store, scope, video, parsed.value.model, body)
      this.pending.set(video.id, { signature, result })
      try {
        return await result
      } finally {
        this.pending.delete(video.id)
      }
    })
  }

  private async transcribeVideo(
    store: ScriptPairingStore,
    scope: ScriptPairingHttpScope,
    video: ScriptPairingVideoRecord,
    model: SpeechModelSelection,
    body: unknown,
  ): Promise<AccessResult> {
    const started = Date.now()
    const pairingScope = scriptPairingScopeOf(scope)
    const existing = await store.findDraftByVideo(pairingScope, video.id)
    const platform = this.context.platformService()
    if (existing && reusableDraft(existing, model)) return boardResult(store, scope, 202)
    if (existing?.transcriptionId) {
      // 查单中断时先核对旧单，避免把仍在运行的任务再提交一次。
      const prior = await platform.getTranscription(scope, existing.transcriptionId, platform.traceId())
      if (prior.status !== 'failed' && prior.status !== 'cancelled') {
        const updated = await this.applyRefresh(store, pairingScope, existing, prior)
        reusableDraft(updated, model)
        return boardResult(store, scope, 202)
      }
    }
    const attempt: DraftAttempt = { scope, videoId: video.id, existing, model }
    let view: SpeechTranscriptionView
    try {
      view = await this.submit(attempt, video, platform)
    } catch (error) {
      return this.recordFailure(store, attempt, error)
    }
    const stored = await this.storeDraft(store, attempt, view)
    await this.auditTranscribe(scope, stored, body, started)
    await this.context.event(scope, 'script_pairing_transcription_submitted', {
      videoId: video.id,
      transcriptionId: stored.transcriptionId,
      purpose: attempt.model.purpose,
      profileKey: attempt.model.profileKey,
    })
    return boardResult(store, scope, 202)
  }

  private async assertTranscribable(
    store: ScriptPairingStore,
    pairingScope: ScriptPairingScope,
    video: ScriptPairingVideoRecord,
    pairedScriptId?: string,
  ): Promise<void> {
    const [videos, documents] = await Promise.all([
      store.listVideos(pairingScope),
      store.listDocuments(pairingScope),
    ])
    const pairing = resolvePairing(video, documents, videos)
    if (pairing.status === 'ambiguous') throw failureOf('SCRIPT_PAIRING_CHOICE_AMBIGUOUS')
    if (pairedScriptId !== undefined) {
      if (pairing.scriptId !== pairedScriptId) throw failureOf('SCRIPT_PAIRING_CHOICE_SCRIPT_UNAVAILABLE')
    } else if (pairing.status === 'auto_matched' || pairing.status === 'selected') {
      throw failureOf('SCRIPT_PAIRING_HAS_SCRIPT')
    }
  }

  private submit(
    attempt: DraftAttempt,
    video: ScriptPairingVideoRecord,
    platform: ReturnType<ScriptPairingContextService['platformService']>,
  ): Promise<SpeechTranscriptionView> {
    const { scope, model, existing } = attempt
    const key = requestDigestOf([
      scope.ownerNamespace,
      scope.projectId,
      scope.userId,
      video.id,
      video.versionId,
      video.sha256,
      model,
      existing?.transcriptionId,
    ])
    return platform.transferGrant(platform.callerOf(scope), video.versionId).then((grant) => {
      const input: SpeechSubmitInput = {
        idempotencyKey: `pairing-${key.slice(0, 36)}`,
        source: {
          readGrant: {
            url: grant.url,
            expiresAt: grant.expiresAt,
            sha256: video.sha256,
            byteSize: video.byteSize,
            objectVersion: video.versionId,
          },
        },
        model,
      }
      return platform.submitTranscription(scope, input, platform.traceId())
    })
  }

  private async recordFailure(
    store: ScriptPairingStore,
    attempt: DraftAttempt,
    error: unknown,
  ): Promise<never> {
    const { draftError, rethrow } = platformFailureOf(error)
    const failed = draftRecordOf({
      id: attempt.existing?.id ?? `sdr_${randomUUID()}`,
      scope: attempt.scope,
      videoId: attempt.videoId,
      transcriptionId: attempt.existing?.transcriptionId ?? null,
      status: 'failed',
      model: attempt.model,
      original: null,
      corrected: null,
      revision: 0,
      error: draftError,
      now: new Date().toISOString(),
    })
    await persistDraft(store, attempt.scope, attempt.existing, failed)
    throw rethrow
  }

  private storeDraft(
    store: ScriptPairingStore,
    attempt: DraftAttempt,
    view: SpeechTranscriptionView,
  ): Promise<ScriptDraftRecord> {
    const settled = settledView(view)
    const draft = draftRecordOf({
      id: attempt.existing?.id ?? `sdr_${randomUUID()}`,
      scope: attempt.scope,
      videoId: attempt.videoId,
      transcriptionId: view.transcriptionId,
      status: settled.status,
      model: attempt.model,
      original: settled.original,
      corrected: null,
      revision: 0,
      error: settled.error,
      now: new Date().toISOString(),
    })
    return persistDraft(store, attempt.scope, attempt.existing, draft)
  }

  private auditTranscribe(
    scope: ScriptPairingHttpScope,
    stored: ScriptDraftRecord,
    body: unknown,
    started: number,
  ): Promise<void> {
    return this.context.audit(scope, 'transcribe_script_pairing_video', {
      resourceType: 'script_pairing_draft',
      resourceId: stored.id,
      requestDigest: requestDigestOf(body),
      resultSummary: {
        videoId: stored.videoId,
        transcriptionId: stored.transcriptionId,
        status: stored.status,
        purpose: stored.model.purpose,
        profileKey: stored.model.profileKey,
      },
      durationMs: Date.now() - started,
    })
  }

  refreshDraft(route: ScriptPairingRoute, videoId: string): Promise<AccessResult> {
    return this.context.run(route, 'refresh_script_pairing_draft', true, async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      const video = await store.findVideo(pairingScope, videoId)
      if (!video) throw failureOf('SCRIPT_PAIRING_VIDEO_NOT_FOUND')
      const draft = await store.findDraftByVideo(pairingScope, video.id)
      if (!draft) throw failureOf('SCRIPT_PAIRING_DRAFT_NOT_FOUND')
      if (!draft.transcriptionId) throw failureOf('SCRIPT_PAIRING_DRAFT_NOT_READY')
      const platform = this.context.platformService()
      let view: SpeechTranscriptionView
      try {
        view = await platform.getTranscription(scope, draft.transcriptionId, platform.traceId())
      } catch (error) {
        return this.recordRefreshFailure(store, scope, draft, error)
      }
      const updated = await this.applyRefresh(store, pairingScope, draft, view)
      await this.context.audit(scope, 'refresh_script_pairing_draft', {
        resourceType: 'script_pairing_draft',
        resourceId: updated.id,
        resultSummary: {
          videoId: updated.videoId,
          transcriptionId: updated.transcriptionId,
          status: updated.status,
          reviewRequired: updated.original?.reviewRequired ?? false,
        },
        durationMs: Date.now() - started,
      })
      return boardResult(store, scope, 200)
    })
  }

  private async recordRefreshFailure(
    store: ScriptPairingStore,
    scope: ScriptPairingHttpScope,
    draft: ScriptDraftRecord,
    error: unknown,
  ): Promise<never> {
    const { draftError, rethrow } = platformFailureOf(error)
    await store.updateDraft(scriptPairingScopeOf(scope), draft.videoId, {
      status: 'failed',
      error: draftError,
      updatedAt: new Date().toISOString(),
    })
    throw rethrow
  }

  private async applyRefresh(
    store: ScriptPairingStore,
    pairingScope: ScriptPairingScope,
    draft: ScriptDraftRecord,
    view: SpeechTranscriptionView,
  ): Promise<ScriptDraftRecord> {
    const settled = settledView(view)
    if (view.transcriptionId !== draft.transcriptionId)
      throw failureOf('SCRIPT_PAIRING_PLATFORM_RESPONSE_INVALID')
    const updated = await store.updateDraft(pairingScope, draft.videoId, {
      transcriptionId: view.transcriptionId,
      status: settled.status,
      // 同一转写的原始时间证据只写一次，刷新不能覆盖校订。
      original: draft.original ?? settled.original,
      error: settled.error,
      updatedAt: new Date().toISOString(),
    })
    if (!updated) throw failureOf('SCRIPT_PAIRING_DRAFT_NOT_FOUND')
    return updated
  }

  saveCorrections(route: ScriptPairingRoute, videoId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'correct_script_pairing_draft', true, async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      const video = await store.findVideo(pairingScope, videoId)
      if (!video) throw failureOf('SCRIPT_PAIRING_VIDEO_NOT_FOUND')
      const draft = await store.findDraftByVideo(pairingScope, video.id)
      if (!draft) throw failureOf('SCRIPT_PAIRING_DRAFT_NOT_FOUND')
      if (!draft.original) throw failureOf('SCRIPT_PAIRING_DRAFT_NOT_READY')
      const parsed = parseCorrectionsBody(body, draft.original.sentences.length)
      if (!parsed.ok) throw failureOf('SCRIPT_PAIRING_CORRECTION_INVALID')
      const now = new Date().toISOString()
      const revision = draft.revision + 1
      const corrected = {
        revision,
        sentences: parsed.value.sentences,
        updatedAt: now,
        updatedByUserId: scope.userId,
      }
      const updated = await store.updateDraft(pairingScope, video.id, {
        corrected,
        revision,
        updatedAt: now,
      })
      if (!updated) throw failureOf('SCRIPT_PAIRING_DRAFT_NOT_FOUND')
      await this.context.audit(scope, 'correct_script_pairing_draft', {
        resourceType: 'script_pairing_draft',
        resourceId: updated.id,
        requestDigest: requestDigestOf(body),
        resultSummary: {
          videoId: video.id,
          revision,
          sentenceCount: corrected.sentences.length,
          reviewRequired: draft.original.reviewRequired,
        },
        durationMs: Date.now() - started,
      })
      return boardResult(store, scope, 200)
    })
  }
}
