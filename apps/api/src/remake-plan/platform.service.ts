import { Inject, Injectable } from '@nestjs/common'
import { DepthDatabaseService } from '../depth-database.service.js'
import type { DepthTrajectory } from '../depth/types.ts'
import type { ProbeResultV3 } from '../mp-003-contract.js'
import { IdentityConfigError } from '../identity-config.js'
import { IdentityService } from '../identity.service.js'
import { PlatformMediaClient } from '../mp-003-client.js'
import { probeMediaSource, type MediaPrimitiveFailure } from '../media-primitives.js'
import { ModelGatewayClient } from '../model-gateway.client.js'
import { parseOcrOutput } from '../mp-005-ocr.ts'
import { platformTraceId } from '../mp-006-contract.ts'
import type { SpeechAnalysisView } from '../mp-006-analysis-views.ts'
import { currentTraceId } from '../observability-context.js'
import { PopostPlatformService } from '../popost/platform.service.ts'
import { PlatformAssetsClient, type PlatformCaller } from '../platform-assets.client.js'
import { platformRequestTimeoutMs, resolveApiConfig } from '../platform-readiness.js'
import { createServiceToken } from '../service-token.js'
import { SpeechGatewayClient } from '../speech-gateway.client.js'
import { RemakePlanError } from './errors.ts'
import type { RemakeReferenceRecord } from '../remake-store.js'
import type {
  RemakeOcrLine,
  RemakePlanScope,
  RemakeShotReplacement,
  RemakeSpeechAnalysisSnapshot,
} from './types.ts'

function toSpeechSnapshot(view: SpeechAnalysisView): RemakeSpeechAnalysisSnapshot {
  const analysis = view.analysis
  if (!analysis) {
    return {
      analysisId: view.analysisId,
      status: view.status,
      durationMs: null,
      silence: null,
      voice: null,
      localVoice: null,
      voiceComparison: null,
      speechRate: null,
      review: null,
    }
  }
  return {
    analysisId: view.analysisId,
    status: view.status,
    durationMs: analysis.audio.normalized.durationMs,
    silence: analysis.silence,
    voice: analysis.voice,
    localVoice: analysis.localVoice,
    voiceComparison: analysis.voiceComparison,
    speechRate: analysis.speechRate,
    review: analysis.review,
  }
}

function probeError(failure: MediaPrimitiveFailure): RemakePlanError {
  if (failure.code === 'MEDIA_PROBE_INDETERMINATE') {
    return new RemakePlanError('REMAKE_SOURCE_INDETERMINATE', '参考片结束位置未确认')
  }
  if (
    failure.code === 'MEDIA_PROBE_UNAVAILABLE' ||
    failure.code === 'MEDIA_PROBE_TIMEOUT' ||
    failure.code === 'MEDIA_PROBE_CANCELLED' ||
    failure.code === 'MEDIA_GRANT_UNAVAILABLE' ||
    failure.code === 'MEDIA_GRANT_EXPIRED' ||
    failure.code === 'MEDIA_CONTRACT_UNSUPPORTED'
  ) {
    return new RemakePlanError('REMAKE_PLAN_PLATFORM_FAILED', '参考片探测服务暂不可用，请稍后重试')
  }
  return new RemakePlanError('REMAKE_MEDIA_INVALID', '参考片无法读取或不支持')
}

function replacementMediaType(raw: string): { contentType: string; kind: 'image' | 'video' } {
  const contentType = raw.toLowerCase().split(';')[0]?.trim() ?? ''
  if (contentType.startsWith('video/')) return { contentType, kind: 'video' }
  if (contentType.startsWith('image/')) return { contentType, kind: 'image' }
  throw new RemakePlanError('REMAKE_MEDIA_INVALID', '替换素材必须为图片或视频')
}

@Injectable()
export class RemakePlanPlatformService {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(PopostPlatformService) readonly assets: PopostPlatformService,
    @Inject(DepthDatabaseService) private readonly depthDb: DepthDatabaseService,
  ) {}

  private speechClient(): SpeechGatewayClient {
    return new SpeechGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private modelClient(): ModelGatewayClient {
    return new ModelGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private assetsClient(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }
  private mediaClient(caller: PlatformCaller): PlatformMediaClient {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    const platform = resolveApiConfig(process.env).platform
    const scopes = [...new Set([...config.scope.split(/\s+/u), 'media.execute'])].filter(
      (scope) => scope.length > 0,
    )
    return new PlatformMediaClient({
      baseUrl: platform.baseUrl,
      timeoutMs: platformRequestTimeoutMs(platform),
      authorization: () =>
        createServiceToken(config, {
          ownerNamespace: caller.ownerNamespace,
          actorId: caller.actorId,
          scope: scopes.join(' '),
        }).token,
    })
  }

  async probeSource(
    actor: { ownerNamespace: string; userId: string },
    reference: RemakeReferenceRecord,
  ): Promise<ProbeResultV3> {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    const caller = this.assets.callerOf(actor)
    const result = await probeMediaSource({
      platform: this.assetsClient(),
      media: this.mediaClient(caller),
      caller,
      context: {
        clientId: config.clientId,
        environment: config.environment ?? '',
        tenantId: config.tenantId,
        namespace: caller.ownerNamespace,
        actorId: caller.actorId,
        traceId: this.trace(),
      },
      source: {
        assetVersionId: reference.sourceVersionId,
        ownerNamespace: caller.ownerNamespace,
        sha256: reference.sha256,
        byteSize: reference.byteSize,
        objectVersion: reference.sourceObjectVersion,
      },
      purpose: 'transfer',
      requireEndConfirmed: true,
    })
    if (result.kind === 'error') throw probeError(result)
    return result.probe
  }

  async verifyReplacement(
    actor: { ownerNamespace: string; userId: string },
    replacement: RemakeShotReplacement,
  ): Promise<RemakeShotReplacement> {
    const caller = this.assets.callerOf(actor)
    let version
    try {
      version = await this.assetsClient().getVersion(caller, replacement.versionId)
    } catch {
      throw new RemakePlanError('REMAKE_MEDIA_INVALID', '替换素材版本不存在或不可用')
    }
    if (version.status !== 'ready') {
      throw new RemakePlanError('REMAKE_MEDIA_INVALID', '替换素材版本尚未就绪')
    }
    const { contentType, kind } = replacementMediaType(version.contentType)
    if (replacement.sha256.length > 0 && replacement.sha256 !== version.sha256) {
      throw new RemakePlanError('REMAKE_MEDIA_INVALID', '替换素材摘要与存储版本不一致')
    }
    return {
      assetId: replacement.assetId,
      versionId: version.versionId,
      objectVersion: version.versionId,
      sha256: version.sha256,
      contentType,
      fileName: version.fileName || replacement.fileName,
      kind,
    }
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  async submitSpeechAnalysis(input: {
    actor: { ownerNamespace: string; userId: string }
    sourceVersionId: string
    sha256: string
    byteSize: number
    profileKey: string
    idempotencyKey: string
    analysisOptions?: Record<string, unknown>
  }): Promise<RemakeSpeechAnalysisSnapshot> {
    const caller = this.assets.callerOf(input.actor)
    const grant = await this.assets.transferGrant(caller, input.sourceVersionId)
    const view = await this.speechClient().submitAnalysis(
      caller,
      {
        idempotencyKey: input.idempotencyKey,
        source: {
          readGrant: {
            url: grant.url,
            expiresAt: grant.expiresAt,
            sha256: input.sha256,
            byteSize: input.byteSize,
            objectVersion: input.sourceVersionId,
          },
        },
        normalization: { sampleRate: 16000, channels: 1 },
        model: { purpose: 'speech.analysis', profileKey: input.profileKey, parameters: {} },
        ...(input.analysisOptions === undefined ? {} : { analysis: input.analysisOptions }),
      },
      this.trace(),
    )
    return toSpeechSnapshot(view)
  }

  async getSpeechAnalysis(
    actor: { ownerNamespace: string; userId: string },
    analysisId: string,
  ): Promise<RemakeSpeechAnalysisSnapshot> {
    const caller = this.assets.callerOf(actor)
    const view = await this.speechClient().getAnalysis(caller, analysisId, this.trace())
    return toSpeechSnapshot(view)
  }

  async cancelSpeechAnalysis(
    actor: { ownerNamespace: string; userId: string },
    analysisId: string,
  ): Promise<RemakeSpeechAnalysisSnapshot> {
    const caller = this.assets.callerOf(actor)
    const view = await this.speechClient().cancelAnalysis(caller, analysisId, this.trace())
    return toSpeechSnapshot(view)
  }

  async runOcrOnFrame(input: {
    actor: { ownerNamespace: string; userId: string }
    pngBytes: Buffer
    fileName: string
    frameTimeMs: number
    profileKey: string
    idempotencyKey: string
  }): Promise<{ lines: RemakeOcrLine[]; blocked: string | null }> {
    const caller = this.assets.callerOf(input.actor)
    const uploaded = await this.assets.uploadOutput(caller, input.pngBytes, input.fileName, 'image/png')
    const submitted = await this.modelClient().submitInvocation(
      caller,
      {
        purpose: 'vision.ocr',
        profileKey: input.profileKey,
        idempotencyKey: input.idempotencyKey,
        parameters: {},
        input: {
          ocr: {
            sample: {
              assetVersionId: uploaded.version.versionId,
              digest: uploaded.version.sha256,
              mediaType: 'image/png',
            },
            frameTimeMs: input.frameTimeMs,
            minConfidence: 0.65,
          },
        },
      },
      this.trace(),
    )
    if (submitted.invocation.status !== 'succeeded') {
      return {
        lines: [],
        blocked: submitted.invocation.error?.code ?? 'MODEL_OCR_BLOCKED',
      }
    }
    const parsed = parseOcrOutput(submitted.invocation.output, input.frameTimeMs)
    if (parsed === undefined) return { lines: [], blocked: 'MODEL_OCR_OUTPUT_INVALID' }
    return { lines: [...parsed.lines], blocked: null }
  }

  async loadDepthTrajectory(
    scope: RemakePlanScope,
    referenceId: string,
    depthJobId: string,
  ): Promise<{ jobId: string; frameCount: number; trajectory: DepthTrajectory }> {
    const store = await this.depthDb.store()
    const job = await store.findJob(scope, depthJobId)
    if (!job || job.status !== 'succeeded' || job.result === null) {
      throw new RemakePlanError('REMAKE_DEPTH_REQUIRED', '深度任务不存在或尚未成功')
    }
    if (job.referenceId !== referenceId) {
      throw new RemakePlanError('REMAKE_DEPTH_MISMATCH', '深度任务不属于当前参考片')
    }
    return {
      jobId: job.id,
      frameCount: job.result.frameCount,
      trajectory: job.result.trajectory,
    }
  }
}
