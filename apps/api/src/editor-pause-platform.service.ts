import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { EditorError } from './editor/errors.js'
import {
  EDITOR_PAUSE_MIN_DURATION_MS,
  EDITOR_PAUSE_NOISE_DB,
  EDITOR_PAUSE_PROFILE_KEY,
  type EditorPauseTrimEvidence,
} from './editor/pause-types.js'
import type { EditorAssetRef } from './editor/types.js'
import { IdentityService } from './identity.service.js'
import type { SpeechAnalysisView } from './mp-006-analysis-views.js'
import type { SpeechAnalysisSubmitInput } from './mp-006-contract.js'
import {
  PlatformAssetsClient,
  type PlatformCaller,
  type PlatformReadGrant,
} from './platform-assets.client.js'
import { logBudgetReconcileFailure } from './model-gateway-budget.ts'
import { PlatformGatewayService, type SpeechGatewayApi } from './platform-gateway.service.js'
import { resolveApiConfig } from './platform-readiness.js'

const DEFAULT_WAIT_MS = 15_000
const POLL_INTERVAL_MS = 100
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled'])

export type PauseTrimActor = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
  userId: string
}

export type PauseTrimAnalysisResult = {
  speechAnalysisId: string
  evidence: EditorPauseTrimEvidence
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function safeUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function grantValid(grant: PlatformReadGrant, versionId: string): boolean {
  return (
    grant.versionId === versionId &&
    grant.purpose === 'transfer' &&
    grant.method === 'GET' &&
    grant.expiresAt.length > 0 &&
    safeUrl(grant.url) !== undefined
  )
}

function waitMs(): number {
  const raw = Number(process.env.OPTISENSUS_EDITOR_PAUSE_WAIT_MS ?? DEFAULT_WAIT_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_WAIT_MS
}

function failure(): EditorError {
  return new EditorError('EDITOR_PAUSE_ANALYSIS_FAILED', '停顿分析未完成，请稍后重试。')
}

function submitInput(source: EditorAssetRef, grant: PlatformReadGrant): SpeechAnalysisSubmitInput {
  return {
    idempotencyKey: `editor-pause-${randomUUID()}`,
    source: {
      readGrant: {
        url: grant.url,
        expiresAt: grant.expiresAt,
        sha256: source.sha256,
        byteSize: source.byteSize,
        objectVersion: source.versionId,
      },
    },
    normalization: { sampleRate: 16000, channels: 1 },
    model: {
      purpose: 'speech.analyze',
      profileKey: EDITOR_PAUSE_PROFILE_KEY,
      parameters: { language_hints: ['zh'] },
    },
    analysis: {
      silence: {
        noiseDb: EDITOR_PAUSE_NOISE_DB,
        minDurationMs: EDITOR_PAUSE_MIN_DURATION_MS,
      },
    },
  }
}

async function waitForAnalysis(
  speech: Pick<SpeechGatewayApi, 'getAnalysis' | 'cancelAnalysis'>,
  caller: PlatformCaller,
  submitted: SpeechAnalysisView,
  traceId: string,
): Promise<SpeechAnalysisView> {
  let view = submitted
  const attempts = Math.max(1, Math.ceil(waitMs() / POLL_INTERVAL_MS))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (TERMINAL.has(view.status)) return view
    await sleep(POLL_INTERVAL_MS)
    try {
      view = await speech.getAnalysis(caller, view.analysisId, traceId)
    } catch (error) {
      await speech.cancelAnalysis(caller, view.analysisId, traceId).catch((cancelError: unknown) => {
        logBudgetReconcileFailure('budget.pause_analysis_cancel_failed', cancelError)
      })
      throw error
    }
  }
  if (TERMINAL.has(view.status)) return view
  await speech.cancelAnalysis(caller, view.analysisId, traceId).catch((cancelError: unknown) => {
    logBudgetReconcileFailure('budget.pause_analysis_cancel_failed', cancelError)
  })
  throw failure()
}

@Injectable()
export class EditorPauseTrimPlatformService {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}

  private clients(actor: PauseTrimActor): { assets: PlatformAssetsClient; speech: SpeechGatewayApi } {
    const platform = resolveApiConfig(process.env).platform
    const token = this.identity.serviceJwtConfig()
    return {
      assets: new PlatformAssetsClient(platform, token),
      speech: this.gateway.forSpeech(
        {
          workspaceId: actor.workspaceId,
          ownerNamespace: actor.ownerNamespace,
          workbench: actor.workbench,
          projectId: actor.projectId,
        },
        actor.userId,
      ),
    }
  }

  private callerOf(actor: PauseTrimActor): PlatformCaller {
    return { ownerNamespace: actor.ownerNamespace, actorId: actor.userId }
  }

  async analyzeSource(actor: PauseTrimActor, source: EditorAssetRef): Promise<PauseTrimAnalysisResult> {
    const caller = this.callerOf(actor)
    const traceId = `editor-pause-${randomUUID()}`
    const { assets, speech } = this.clients(actor)
    try {
      const grant = await assets.issueReadGrant(caller, source.versionId, 'transfer')
      if (!grantValid(grant, source.versionId)) throw failure()
      const submitted = await speech.submitAnalysis(caller, submitInput(source, grant), traceId)
      const view = await waitForAnalysis(speech, caller, submitted, traceId)
      if (view.status !== 'succeeded' || !view.analysis) throw failure()
      const evidence: EditorPauseTrimEvidence = view.analysis
      return { speechAnalysisId: view.analysisId, evidence }
    } catch (error) {
      if (error instanceof EditorError) throw error
      throw failure()
    }
  }
}
