import { AccessError, accessFail } from '../access-policy.js'
import type { SpeechAnalysisLookupInput } from '../speech-gateway.client.js'
import { BudgetedCallService } from '../budgeted-call.service.js'
import { Inject, Injectable } from '@nestjs/common'
import { DepthDatabaseService } from '../depth-database.service.js'
import type { DepthTrajectory } from '../depth/types.ts'
import type { ProbeResultV3 } from '../mp-003-contract.js'
import { IdentityConfigError } from '../identity-config.js'
import { IdentityService } from '../identity.service.js'
import { PlatformMediaClient } from '../mp-003-client.js'
import { probeMediaSource, type MediaPrimitiveFailure } from '../media-primitives.js'
import { recognizeFrame, type OcrFrame } from './ocr-dispatch.ts'
import { platformTraceId } from '../mp-006-contract.ts'
import type { ModelCapabilityView } from '../mp-005-views.js'
import type { SpeechAnalysisView } from '../mp-006-analysis-views.ts'
import { currentTraceId } from '../observability-context.js'
import { PopostPlatformService } from '../popost/platform.service.ts'
import { PlatformAssetsClient, type PlatformCaller } from '../platform-assets.client.js'
import { platformRequestTimeoutMs, resolveApiConfig } from '../platform-readiness.js'
import { createServiceToken } from '../service-token.js'
import { PlatformGatewayService } from '../platform-gateway.service.js'
import { RemakePlanError } from './errors.ts'
import type { RemakeReferenceRecord } from '../remake-store.js'
import type { RemakePlanScope, RemakeShotReplacement, RemakeSpeechAnalysisSnapshot } from './types.ts'

function matchesSpeechProfile(profile: ModelCapabilityView, frozenPurpose?: string) {
  const { purpose, capabilities, provider, modelId } = profile
  if (frozenPurpose !== undefined && purpose !== frozenPurpose) return false
  if (purpose === 'speech.vad') {
    return (
      provider === 'volcengine-mediakit' &&
      modelId === 'detect-voice-activity' &&
      capabilities.includes('speech.vad')
    )
  }
  return (
    (purpose === 'speech.analyze' || purpose === 'speech.analysis') &&
    capabilities.includes('speech.analysis')
  )
}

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
    @Inject(BudgetedCallService) private readonly budget: BudgetedCallService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
    @Inject(PopostPlatformService) readonly assets: PopostPlatformService,
    @Inject(DepthDatabaseService) private readonly depthDb: DepthDatabaseService,
  ) {}

  private speechApi(actor: RemakePlanScope & { userId: string }) {
    return this.gateway.forSpeech(actor, actor.userId)
  }

  private modelApi(actor: RemakePlanScope & { userId: string }) {
    return this.gateway.forModel(actor, actor.userId)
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
    actor: RemakePlanScope & { userId: string },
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

  async submitSpeechAnalysis(
    actor: RemakePlanScope & { userId: string },
    draft: Omit<SpeechAnalysisLookupInput, 'model'> & { profileKey: string },
    checkpoint: (request: SpeechAnalysisLookupInput) => Promise<void>,
  ): Promise<RemakeSpeechAnalysisSnapshot> {
    const caller = this.assets.callerOf(actor)
    const { profileKey, ...input } = draft
    const profile = await this.requireSpeechAccess(actor, profileKey)
    if (!profile.available)
      accessFail('SPEECH_ACCESS_DENIED', '语音分析模型不可用', 403, 'speech_access_denied')
    const request = { ...input, model: { profileKey, purpose: profile.purpose, parameters: {} } }
    const source = request.source.readGrant
    const { url, expiresAt } = await this.assets.transferGrant(caller, source.objectVersion)
    if (!(Date.parse(expiresAt) > Date.now()))
      throw new RemakePlanError('REMAKE_PLAN_PLATFORM_FAILED', '参考片读取授权已过期')
    await checkpoint(request)
    const view = await this.speechApi(actor).submitAnalysis(
      caller,
      { ...request, source: { readGrant: { ...source, url, expiresAt } } },
      this.trace(),
    )
    return toSpeechSnapshot(view)
  }

  private async requireSpeechAccess(
    actor: RemakePlanScope & { userId: string },
    profileKey: string,
    frozenPurpose?: string,
  ) {
    const profiles = await this.gateway.listCapabilities(actor, actor.userId, {}, this.trace())
    const matches = profiles.filter((p) => p.profileKey === profileKey)
    const [profile] = matches
    if (
      matches.length !== 1 ||
      !profile ||
      !matchesSpeechProfile(profile, frozenPurpose) ||
      !profile.authorization.authorized ||
      profile.authorization.state !== 'active' ||
      (profile.authorization.expiresAt !== null &&
        !(Date.parse(profile.authorization.expiresAt) > Date.now()))
    )
      accessFail('SPEECH_ACCESS_DENIED', '无权访问语音任务', 403, 'speech_access_denied')
    return profile
  }

  async recoverSpeechAnalysis(
    actor: RemakePlanScope & { userId: string },
    request: SpeechAnalysisLookupInput,
    analysisId?: string,
  ): Promise<RemakeSpeechAnalysisSnapshot | null> {
    const profile = await this.requireSpeechAccess(actor, request.model.profileKey, request.model.purpose)
    if (analysisId) return this.getSpeechAnalysis(actor, analysisId)
    const caller = this.assets.callerOf(actor)
    try {
      return toSpeechSnapshot(await this.speechApi(actor).lookupAnalysis(caller, request, this.trace()))
    } catch (error) {
      if (!(error instanceof AccessError) || error.status !== 404 || error.code !== 'SPEECH_NOT_FOUND')
        throw error
      // 网关可能依据预算关联改用按号 GET。已有预留或关联时，不能将 404 视为未受理。
      const replay = await this.budget.speechReplay({
        operation: 'lookup',
        scope: actor,
        userId: actor.userId,
        kind: 'speech_analysis',
        input: request,
      })
      if (replay.rows.length) throw error
      if (!profile.available)
        accessFail('SPEECH_ACCESS_DENIED', '语音分析模型不可用', 403, 'speech_access_denied')
      return null
    }
  }

  async getSpeechAnalysis(
    actor: RemakePlanScope & { userId: string },
    analysisId: string,
  ): Promise<RemakeSpeechAnalysisSnapshot> {
    const caller = this.assets.callerOf(actor)
    const view = await this.speechApi(actor).getAnalysis(caller, analysisId, this.trace())
    return toSpeechSnapshot(view)
  }

  async cancelSpeechAnalysis(
    actor: RemakePlanScope & { userId: string },
    analysisId: string,
  ): Promise<RemakeSpeechAnalysisSnapshot> {
    const caller = this.assets.callerOf(actor)
    const view = await this.speechApi(actor).cancelAnalysis(caller, analysisId, this.trace())
    return toSpeechSnapshot(view)
  }

  async runOcrOnFrame(input: OcrFrame) {
    return recognizeFrame(input, this.assetsClient(), {
      model: this.modelApi(input.actor),
      caller: this.assets.callerOf(input.actor),
      trace: this.trace(),
      budget: this.budget,
    })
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
