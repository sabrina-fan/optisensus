import { createHash, randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AssetDatabaseService } from './asset-database.service.js'
import { EditorDeliveryPlatformService } from './editor-delivery-platform.service.js'
import { analyzePauseSource } from './editor-pause-source.js'
import { EditorError } from './editor/errors.js'
import {
  EDITOR_PAUSE_MIN_DURATION_MS,
  EDITOR_PAUSE_NOISE_DB,
  EDITOR_PAUSE_PROFILE_KEY,
  type EditorPauseTrimEvidence,
} from './editor/pause-types.js'
import type { EditorAssetRef } from './editor/types.js'
import { BudgetedCallService } from './budgeted-call.service.js'
import type { SpeechAnalysisView } from './mp-006-analysis-views.js'
import type { SpeechAnalysisLookupInput } from './speech-gateway.client.js'
import type { PlatformCaller, PlatformReadGrant } from './platform-assets.client.js'
import { PlatformGatewayService, type SpeechGatewayApi } from './platform-gateway.service.js'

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

export function pauseOrder(actor: PauseTrimActor, source: EditorAssetRef, redoOf?: string) {
  const request = {
    source: {
      readGrant: { sha256: source.sha256, byteSize: source.byteSize, objectVersion: source.versionId },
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
  } satisfies Omit<SpeechAnalysisLookupInput, 'idempotencyKey'>
  // 一次开启操作绑定本人、工程、原片版本和分析策略。短期签名与追踪号不参与重放。
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        actor.workspaceId,
        actor.ownerNamespace,
        actor.workbench,
        actor.projectId,
        actor.userId,
        source.assetId,
        request,
        redoOf,
      ]),
    )
    .digest('hex')
  return { id: 'pta_' + digest, input: { ...request, idempotencyKey: 'editor-pause-' + digest } }
}

async function waitForAnalysis(
  submitted: SpeechAnalysisView,
  read: () => Promise<SpeechAnalysisView>,
): Promise<SpeechAnalysisView> {
  let view = submitted
  const attempts = Math.max(1, Math.ceil(waitMs() / POLL_INTERVAL_MS))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (TERMINAL.has(view.status)) return view
    await sleep(POLL_INTERVAL_MS)
    view = await read()
    if (view.analysisId !== submitted.analysisId) throw failure()
  }
  if (TERMINAL.has(view.status)) return view
  throw failure()
}

@Injectable()
export class EditorPauseTrimPlatformService {
  constructor(
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(EditorDeliveryPlatformService) private readonly media: EditorDeliveryPlatformService,
    @Inject(BudgetedCallService) private readonly budget: BudgetedCallService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}

  private async submit(
    speech: SpeechGatewayApi,
    caller: PlatformCaller,
    input: SpeechAnalysisLookupInput,
    traceId: string,
  ) {
    const { readGrant } = input.source
    const grant = await this.gateway.forAssets().issueReadGrant(caller, readGrant.objectVersion, 'transfer')
    if (!grantValid(grant, readGrant.objectVersion)) throw failure()
    return speech.submitAnalysis(
      caller,
      {
        ...input,
        source: { readGrant: { ...readGrant, url: grant.url, expiresAt: grant.expiresAt } },
      },
      traceId,
    )
  }

  async analyzeSource(
    actor: PauseTrimActor,
    { id, input }: ReturnType<typeof pauseOrder>,
    source: EditorAssetRef,
    signal?: AbortSignal,
  ): Promise<PauseTrimAnalysisResult> {
    const { userId, ...scope } = actor
    const caller = { ownerNamespace: scope.ownerNamespace, actorId: userId }
    const traceId = `editor-pause-${randomUUID()}`
    try {
      // 切换引擎不改变原单键。已有语音预留只能查回，不能改作本地成功。
      const prior = await this.budget.speechReplay({
        scope,
        userId,
        kind: 'speech_analysis',
        input,
        operation: 'lookup',
      })
      if (!prior.rows.length && process.env.OPTISENSUS_CY_PAUSE_ENGINE === 'ffmpeg') {
        const evidence = await analyzePauseSource(
          await this.assets.store(),
          this.media,
          actor,
          source,
          signal,
        )
        return { speechAnalysisId: 'ffmpeg:' + id, evidence }
      }
      const speech = this.gateway.forSpeech(scope, userId)
      const lookup = () => speech.lookupAnalysis(caller, input, traceId)
      const submitted = prior.rows.length ? await lookup() : await this.submit(speech, caller, input, traceId)
      // 查单不推进任务。按号刷新时由网关在授权推进和结算前分别核对原始请求。
      const read = () => speech.getAnalysis(caller, submitted.analysisId, traceId, input)
      const view = await prior.read(prior.rows, () => waitForAnalysis(submitted, read))
      if (view.status !== 'succeeded' || !view.analysis) throw failure()
      const evidence: EditorPauseTrimEvidence = view.analysis
      return { speechAnalysisId: view.analysisId, evidence }
    } catch (error) {
      if (error instanceof EditorError) throw error
      throw failure()
    }
  }
}
