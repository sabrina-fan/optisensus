import { creationTimeout } from './book-creation-control.js'
import { modelMeterOnly } from './budget-policy.js'
import { METER_RULE } from './model-meter-account.js'
import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError } from './access-policy.js'
import {
  completePlatformWrite,
  issuePlatformWriteGrant,
  type PlatformWriteGrant,
} from './asset-preview-write-platform.js'
import { BookCreationBillingService, type FreeBillingView } from './book-creation-billing.service.js'
import { requireTranscriptionCapability } from './book-studio-capability.js'
import type { BookTranscriptionPolicy } from './book-transcription-policy.js'
import {
  generateGatewayText,
  type GatewayTextInput,
  type GatewayTextResult,
} from './book-studio-gateway-text.js'
import { normalizedContentType } from './book-gateway-support.js'
import { BookError } from './books/errors.js'
import { ModelConfigRejected } from './model-config-rejected.js'
import { ModelSelectionService } from './model-selection.service.js'
import { IdentityService } from './identity.service.js'
import { platformTraceId } from './mp-005-contract.js'
import type { ModelCapabilityView } from './mp-005-views.js'
import { transcribeBookAudio, type BookSpeechInput } from './book-studio-voice-request.js'
import type { SpeechTranscriptionView } from './mp-006-views.js'
import { currentTraceId } from './observability-context.js'
import {
  PlatformAssetsClient,
  type PlatformCaller,
  type PlatformReadGrant,
  type PlatformVersion,
} from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { readBoundedResponseBytes } from './platform-upload.ts'
import { PlatformGatewayService } from './platform-gateway.service.js'

export type BookStudioCaller = PlatformCaller
export type BookStudioScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly userId: string
}

function safeUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function platformFailure(): never {
  throw new BookError('BOOK_PLATFORM_FAILED', '中台服务暂不可用，请稍后重试。')
}

const ideaFailures = [
  [409, 'LEDGER_IDEMPOTENCY_CONFLICT', '选题请求与原单不一致，请核对模型设置和参考范围。'],
  [403, 'MODEL_PROFILE_DISABLED', '模型已停用'],
  [403, 'MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销'],
  [403, 'MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期'],
  [409, 'PRICING_RULE_MISSING', '任务定价或结算规则未配置'],
  [409, 'BUDGET_ACCOUNT_MISSING', '用户预算账户未配置'],
  [409, 'BUDGET_EXCEEDED', '用户预算不足，暂停提交'],
  [503, 'SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未通过中台校验'],
] as const

function mapPlatformError(error: unknown, fallback: 'platform' | 'speech' | 'ai'): never {
  if (error instanceof BookError) throw error
  if (fallback === 'speech') throw new BookError('BOOK_SPEECH_FAILED', '配音对齐失败，请稍后重试。')
  if (fallback === 'ai') throw new BookError('BOOK_AI_FAILED', 'AI 生成稿件失败，请稍后重试。')
  platformFailure()
}

function writeGrantValid(grant: PlatformWriteGrant, bytes: Buffer, contentType: string): boolean {
  return (
    grant.method === 'PUT' &&
    safeUrl(grant.url) !== undefined &&
    grant.maxBytes === bytes.length &&
    normalizedContentType(grant.contentType) === contentType &&
    grant.expiresAt.length > 0
  )
}

function readGrantValid(grant: PlatformReadGrant, versionId: string, purpose: string): boolean {
  return (
    grant.versionId === versionId &&
    grant.purpose === purpose &&
    grant.method === 'GET' &&
    grant.expiresAt.length > 0 &&
    safeUrl(grant.url) !== undefined
  )
}

function uploadVersionValid(
  version: PlatformVersion,
  expected: { sha256: string; byteSize: number; fileName: string; contentType: string },
): boolean {
  return (
    version.status === 'ready' &&
    version.sha256 === expected.sha256 &&
    version.byteSize === expected.byteSize &&
    version.fileName === expected.fileName &&
    normalizedContentType(version.contentType) === expected.contentType
  )
}

async function putUpload(url: string, bytes: Buffer, contentType: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: new Uint8Array(bytes),
      redirect: 'error',
      signal: creationTimeout(60_000),
    })
  } catch {
    platformFailure()
  }
  await response.body?.cancel().catch(() => undefined)
  if (!response.ok) platformFailure()
}

async function fetchTransfer(url: string, maxBytes: number): Promise<Buffer> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: creationTimeout(60_000),
    })
  } catch {
    platformFailure()
  }
  const declared = Number(response.headers.get('content-length') ?? '0')
  const exceeds = Number.isFinite(declared) && declared > maxBytes
  if (!response.ok || exceeds) {
    await response.body?.cancel().catch(() => undefined)
    platformFailure()
  }
  const bytes = await readBoundedResponseBytes(response, maxBytes)
  if (bytes === undefined) platformFailure()
  return bytes
}

@Injectable()
export class BookStudioPlatformService {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
    @Inject(ModelSelectionService) private readonly selections: ModelSelectionService,
    @Inject(BookCreationBillingService) private readonly billing: BookCreationBillingService,
  ) {}

  freeBilling(
    scope: Pick<BookStudioScope, 'workspaceId' | 'ownerNamespace' | 'userId'>,
    model: string,
  ): Promise<FreeBillingView> {
    return this.billing.billingFor(
      {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: 'cy',
        userId: scope.userId,
      },
      model,
    )
  }

  private config() {
    return resolveApiConfig(process.env).platform
  }

  private platformClient(): PlatformAssetsClient {
    return new PlatformAssetsClient(this.config(), this.identity.serviceJwtConfig())
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  private async transferGrant(
    client: PlatformAssetsClient,
    caller: PlatformCaller,
    versionId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const grant = await client.issueReadGrant(caller, versionId, 'transfer')
    if (!readGrantValid(grant, versionId, 'transfer')) platformFailure()
    const url = safeUrl(grant.url)
    if (!url) platformFailure()
    return { url, expiresAt: grant.expiresAt }
  }

  async upload(
    caller: PlatformCaller,
    input: {
      bytes: Buffer
      fileName: string
      contentType: string
      retentionClass: 'original' | 'result'
    },
  ): Promise<PlatformVersion> {
    const contentType = normalizedContentType(input.contentType)
    const sha256 = createHash('sha256').update(input.bytes).digest('hex')
    try {
      const client = this.platformClient()
      const grant = await issuePlatformWriteGrant(client, caller, {
        contentType,
        maxBytes: input.bytes.length,
        retentionClass: input.retentionClass,
      })
      if (!writeGrantValid(grant, input.bytes, contentType)) platformFailure()
      const url = safeUrl(grant.url)
      if (!url) platformFailure()
      await putUpload(url, input.bytes, contentType)
      const completed = await completePlatformWrite(client, caller, grant.writeId, {
        sha256,
        fileName: input.fileName,
      })
      const expected = {
        sha256,
        byteSize: input.bytes.length,
        fileName: input.fileName,
        contentType,
      }
      if (!uploadVersionValid(completed.version, expected)) platformFailure()
      return completed.version
    } catch (error) {
      mapPlatformError(error, 'platform')
    }
  }

  async acquireHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    try {
      await this.platformClient().acquireHold(caller, versionId, holderId)
    } catch (error) {
      mapPlatformError(error, 'platform')
    }
  }

  async releaseHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    try {
      await this.platformClient().releaseHold(caller, versionId, holderId)
    } catch (error) {
      mapPlatformError(error, 'platform')
    }
  }

  async getVersion(caller: PlatformCaller, versionId: string): Promise<PlatformVersion> {
    try {
      return await this.platformClient().getVersion(caller, versionId)
    } catch (error) {
      mapPlatformError(error, 'platform')
    }
  }

  async previewUrl(caller: PlatformCaller, versionId: string): Promise<string> {
    try {
      const grant = await this.platformClient().issueReadGrant(caller, versionId, 'preview')
      if (!readGrantValid(grant, versionId, 'preview')) platformFailure()
      const url = safeUrl(grant.url)
      if (!url) platformFailure()
      return url
    } catch (error) {
      mapPlatformError(error, 'platform')
    }
  }

  async downloadTransfer(caller: PlatformCaller, versionId: string, maxBytes: number): Promise<Buffer> {
    try {
      const client = this.platformClient()
      const grant = await this.transferGrant(client, caller, versionId)
      return await fetchTransfer(grant.url, maxBytes)
    } catch (error) {
      mapPlatformError(error, 'platform')
    }
  }

  private gatewayScope(scope: BookStudioScope): {
    workspaceId: string
    ownerNamespace: string
    workbench: string
    projectId: string
  } {
    return {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: '',
    }
  }

  async transcribe(
    scope: BookStudioScope,
    input: BookSpeechInput,
  ): Promise<NonNullable<SpeechTranscriptionView['timeline']>> {
    try {
      const caller: BookStudioCaller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
      const client = this.platformClient()
      const grant = await this.transferGrant(client, caller, input.versionId)
      const speech = this.gateway.forSpeech(this.gatewayScope(scope), scope.userId)
      const current = await transcribeBookAudio(speech, caller, input, grant, this.trace())
      if (current.timeline === null) {
        throw new BookError('BOOK_SPEECH_FAILED', '配音对齐失败，请稍后重试。')
      }
      return current.timeline
    } catch (error) {
      mapPlatformError(error, 'speech')
    }
  }

  private capabilities(scope: BookStudioScope, purpose: 'speech.transcribe' | 'book.free') {
    return this.gateway.listCapabilities(this.gatewayScope(scope), scope.userId, { purpose }, this.trace())
  }

  async transcriptionCapability(scope: BookStudioScope, policy: BookTranscriptionPolicy) {
    try {
      const purpose = 'speech.transcribe'
      const [profiles, selection] = await Promise.all([
        this.capabilities(scope, purpose),
        this.selections.selectedFor(scope, purpose),
      ])
      return requireTranscriptionCapability(profiles, selection, policy)
    } catch (error) {
      mapPlatformError(error, 'speech')
    }
  }

  async listFreeCapabilities(scope: BookStudioScope): Promise<ModelCapabilityView[]> {
    try {
      return await this.capabilities(scope, 'book.free')
    } catch (error) {
      mapPlatformError(error, 'platform')
    }
  }

  async generateFreeText(
    scope: BookStudioScope,
    input: Required<GatewayTextInput> & { billing: FreeBillingView },
  ): Promise<GatewayTextResult> {
    try {
      return await generateGatewayText({
        client: this.gateway.forModel(this.gatewayScope(scope), scope.userId, {
          taskKind: input.billing.taskKind,
          // 未启用预算时，展示的参考价目不能授权随后启用的预算扣款。
          pricingRuleId:
            input.billing.status === 'usage_only' && modelMeterOnly(scope.workbench)
              ? (input.billing.pricingRuleId ?? METER_RULE)
              : input.billing.status === 'priced'
                ? input.billing.pricingRuleId
                : null,
        }),
        caller: { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
        traceId: this.trace(),
        purpose: 'book.free',
        input,
        timeoutMessage: '自由创作模型调用超时，请稍后重试。',
        failedMessage: '自由创作模型调用失败，请稍后重试。',
      })
    } catch (error) {
      if (error instanceof AccessError && error.code === 'MODEL_CONFIG_CHANGED') {
        throw new BookError(
          'BOOK_CREATION_CONFIRMATION_INVALID',
          '模型配置已变化，请重新确认模型与计费条件。',
        )
      }
      if (error instanceof AccessError && error.code === 'PRICING_RULE_CHANGED') {
        throw new BookError(
          'BOOK_CREATION_CONFIRMATION_INVALID',
          '计费条件已变化，请重新确认模型与计费条件。',
        )
      }
      mapPlatformError(error, 'ai')
    }
  }

  async generateIdeasText(scope: BookStudioScope, input: GatewayTextInput): Promise<GatewayTextResult> {
    try {
      const result = await generateGatewayText({
        client: this.gateway.forModel(this.gatewayScope(scope), scope.userId),
        caller: { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
        traceId: this.trace(),
        purpose: 'book.ideas',
        input,
        timeoutMessage: 'AI 生成稿件超时，请稍后重试。',
        failedMessage: 'AI 生成稿件失败，请稍后重试。',
      })
      return result
    } catch (error) {
      if (error instanceof ModelConfigRejected) {
        throw new AccessError(
          error.code,
          '选题模型配置无效，请联系管理员检查工作台模型设置。',
          error.status,
          error.reason,
        )
      }
      if (error instanceof AccessError) {
        const failure = ideaFailures.find(([status, code]) => status === error.status && code === error.code)
        if (failure) throw new AccessError(error.code, failure[2], error.status, error.reason)
      }
      mapPlatformError(error, 'ai')
    }
  }
}
