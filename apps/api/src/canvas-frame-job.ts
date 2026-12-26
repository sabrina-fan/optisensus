import { randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.js'
import { resolvePreviewConfig, type PreviewConfig } from './asset-preview-config.js'
import { completePlatformWrite, issuePlatformWriteGrant } from './asset-preview-write-platform.js'
import { normalizedContentType } from './asset-views.js'
import type { IdentityService } from './identity.service.js'
import { IdentityConfigError } from './identity-config.js'
import { PlatformMediaClient, type MediaCaller, type SubmitOutcome } from './mp-003-client.js'
import {
  MP003_CONTRACT,
  validateOutputForRequest,
  type FrameRequestV2,
  type PlatformContext,
  type SelectionPolicy,
} from './mp-003-contract.js'
import type { ExecutionV2, ProbeResultV3 } from './mp-003-contract.js'
import {
  frameDurationSeconds,
  frameWindowFailure,
  mediaTimeSeconds,
  probeDurationSeconds,
  probeStartSeconds,
  subtractRational,
  validateFrameInterval,
  type FrameInterval,
} from './media-clock.js'
import type { Rational } from './remake-rational.js'
import type { VersionLinkRecord } from './asset-records.js'
import type { PlatformAssetsClient, PlatformCaller, PlatformVersion } from './platform-assets.client.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'
import { createServiceToken } from './service-token.js'
import { sourceReadGrant } from './asset-preview-platform.js'

const PNG_MIME = 'image/png' as const
const FRAME_MAX_BYTES = 32 * 1024 * 1024

export type FrameMediaRuntime = {
  readonly platform: PlatformAssetsClient
  readonly media: PlatformMediaClient
  readonly caller: PlatformCaller
  readonly mediaContext: PlatformContext
  readonly tenantId: string
  readonly config: PreviewConfig
}

type ServiceConfig = NonNullable<ReturnType<IdentityService['serviceJwtConfig']>>

function serviceConfig(identity: IdentityService): ServiceConfig {
  const config = identity.serviceJwtConfig()
  if (!config) throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
  return config
}

function scopesOf(config: ServiceConfig): string {
  return [...new Set([...config.scope.split(/\s+/u), 'media.execute'])]
    .filter((scope) => scope.length > 0)
    .join(' ')
}

export function frameMediaRuntime(input: {
  readonly identity: IdentityService
  readonly platform: PlatformAssetsClient
  readonly scope: { readonly workspaceId: string; readonly userId: string; readonly ownerNamespace: string }
}): FrameMediaRuntime {
  const config = serviceConfig(input.identity)
  const platformConfig = resolveApiConfig(process.env).platform
  const media = new PlatformMediaClient({
    baseUrl: platformConfig.baseUrl,
    timeoutMs: platformRequestTimeoutMs(platformConfig),
    authorization: () =>
      createServiceToken(config, {
        ownerNamespace: input.scope.ownerNamespace,
        actorId: input.scope.userId,
        scope: scopesOf(config),
      }).token,
  })
  return {
    platform: input.platform,
    media,
    caller: { ownerNamespace: input.scope.ownerNamespace, actorId: input.scope.userId },
    mediaContext: {
      clientId: config.clientId,
      environment: config.environment ?? '',
      tenantId: config.tenantId,
      namespace: input.scope.ownerNamespace,
      actorId: input.scope.userId,
      traceId: randomUUID(),
    },
    tenantId: config.tenantId,
    config: resolvePreviewConfig(process.env),
  }
}

function mediaCallerOf(runtime: FrameMediaRuntime): MediaCaller {
  return {
    ownerNamespace: runtime.caller.ownerNamespace,
    actorId: runtime.caller.actorId,
    traceId: runtime.mediaContext.traceId,
  }
}

function submitFailure(outcome: Exclude<SubmitOutcome, { kind: 'accepted' }>): never {
  if (outcome.kind === 'ambiguous') {
    accessFail('CANVAS_FRAME_UNAVAILABLE', '取帧服务暂不可用，请稍后重试', 503, 'frame_submit_ambiguous')
  }
  if (outcome.kind === 'rate_limited') {
    accessFail('CANVAS_FRAME_BUSY', '取帧服务繁忙，请稍后重试', 503, 'frame_rate_limited')
  }
  if (outcome.kind === 'conflict') {
    accessFail('CANVAS_FRAME_CONFLICT', '取帧请求冲突，请重试', 409, outcome.code)
  }
  if (outcome.retryable) {
    accessFail('CANVAS_FRAME_BUSY', '取帧服务繁忙，请稍后重试', 503, outcome.code)
  }
  accessFail('CANVAS_FRAME_REJECTED', `平台拒绝取帧请求：${outcome.code}`, 502, outcome.code)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isTerminal(execution: ExecutionV2): boolean {
  return execution.status === 'succeeded' || execution.status === 'failed' || execution.status === 'cancelled'
}

function failureOfExecution(execution: ExecutionV2): never {
  accessFail(
    'CANVAS_FRAME_FAILED',
    `取帧执行失败：${execution.error?.code ?? execution.status}`,
    502,
    execution.error?.code ?? execution.status,
  )
}

async function pollExecution(
  runtime: FrameMediaRuntime,
  executionId: string,
  waitMs: number,
): Promise<ExecutionV2> {
  const deadline = Date.now() + waitMs
  for (;;) {
    const outcome = await runtime.media.getExecution(executionId, mediaCallerOf(runtime), runtime.tenantId)
    if (outcome.kind === 'found' && isTerminal(outcome.execution)) return outcome.execution
    if (outcome.kind === 'not_found') {
      accessFail('CANVAS_FRAME_FAILED', '取帧执行不存在或已过期', 502, 'execution_not_found')
    }
    if (outcome.kind === 'error' && (!outcome.retryable || Date.now() >= deadline)) {
      if (outcome.retryable) {
        accessFail('CANVAS_FRAME_TIMEOUT', '取帧执行超时，请稍后重试', 504, 'frame_timeout')
      }
      accessFail('CANVAS_FRAME_FAILED', `取帧执行失败：${outcome.code}`, 502, outcome.code)
    }
    if (Date.now() >= deadline) {
      accessFail('CANVAS_FRAME_TIMEOUT', '取帧执行超时，请稍后重试', 504, 'frame_timeout')
    }
    await delay(25)
  }
}

type FrameWriteGrant = {
  readonly writeId: string
  readonly url: string
  readonly expiresAt: string
  readonly maxBytes: number
  readonly contentType: 'image/png'
}

async function writeGrantOf(runtime: FrameMediaRuntime): Promise<FrameWriteGrant> {
  const grant = await issuePlatformWriteGrant(runtime.platform, runtime.caller, {
    contentType: PNG_MIME,
    maxBytes: FRAME_MAX_BYTES,
    retentionClass: 'result',
  })
  const valid =
    grant.method === 'PUT' &&
    grant.url.length > 0 &&
    grant.expiresAt.length > 0 &&
    grant.maxBytes === FRAME_MAX_BYTES &&
    normalizedContentType(grant.contentType) === PNG_MIME
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'frame_write_grant_invalid')
  }
  return {
    writeId: grant.writeId,
    url: grant.url,
    expiresAt: grant.expiresAt,
    maxBytes: grant.maxBytes,
    contentType: PNG_MIME,
  }
}

function frameRequestOf(input: {
  readonly runtime: FrameMediaRuntime
  readonly link: VersionLinkRecord
  readonly readGrant: FrameRequestV2['transfer']['readGrants'][0]
  readonly writeGrant: FrameWriteGrant
  readonly selection: SelectionPolicy
}): FrameRequestV2 {
  return {
    contractVersion: MP003_CONTRACT.version,
    operation: 'media.frame',
    context: input.runtime.mediaContext,
    idempotencyKey: `canvas-frame-${randomUUID()}`,
    assetVersionId: input.link.platformVersionId,
    transfer: {
      readGrants: [input.readGrant],
      writeGrant: {
        url: input.writeGrant.url,
        expiresAt: input.writeGrant.expiresAt,
        maxBytes: input.writeGrant.maxBytes,
        contentType: PNG_MIME,
      },
    },
    selection: input.selection,
    output: { format: 'png', sizing: { mode: 'source' } },
  }
}

function validateOutput(
  execution: ExecutionV2,
  request: FrameRequestV2,
  sourceSize: { readonly width: number; readonly height: number },
): NonNullable<ExecutionV2['output']> {
  if (execution.status !== 'succeeded') failureOfExecution(execution)
  const output = execution.output
  if (!output) {
    accessFail('CANVAS_FRAME_OUTPUT_INVALID', '取帧结果缺少输出信息', 502, 'frame_output_missing')
  }
  const { frameInterval: _frameInterval, ...protocolOutput } = output
  const errors = validateOutputForRequest(protocolOutput, request, sourceSize)
  if (errors.length > 0) {
    accessFail('CANVAS_FRAME_OUTPUT_INVALID', '取帧输出不符合要求', 502, errors.join(','))
  }
  if (normalizedContentType(output.contentType) !== PNG_MIME) {
    accessFail('CANVAS_FRAME_OUTPUT_INVALID', '取帧输出必须是 PNG', 502, 'frame_output_not_png')
  }
  if (output.width !== sourceSize.width || output.height !== sourceSize.height) {
    accessFail(
      'CANVAS_FRAME_OUTPUT_INVALID',
      '取帧输出尺寸必须与源视频一致',
      502,
      'frame_output_size_mismatch',
    )
  }
  return output
}

function selectionPointSeconds(selection: SelectionPolicy): Rational | undefined {
  if (selection.strategy === 'timestamp') return mediaTimeSeconds(selection.point)
  if (selection.strategy === 'head') return { n: 0n, d: 1n }
  return undefined
}

function validateCanvasFrameClock(
  output: NonNullable<ExecutionV2['output']>,
  selection: SelectionPolicy,
  probe: ProbeResultV3,
):
  | { readonly ok: true; readonly frameInterval?: FrameInterval }
  | { readonly ok: false; readonly reason: string } {
  const point = selectionPointSeconds(selection)
  if (output.frameInterval !== undefined) {
    const checked = validateFrameInterval({
      interval: output.frameInterval,
      actual: output.actual,
      probe,
      ...(point === undefined ? {} : { point }),
    })
    return checked.ok ? { ok: true, frameInterval: checked.interval } : { ok: false, reason: checked.reason }
  }
  const displayActual = subtractRational(mediaTimeSeconds(output.actual), probeStartSeconds(probe))
  if (point === undefined) {
    if (displayActual.n < 0n || compareDisplayEnd(displayActual, probe)) {
      return { ok: false, reason: 'actual_frame_not_covering_point' }
    }
    return { ok: true }
  }
  const failure = frameWindowFailure(displayActual, point, frameDurationSeconds(probe))
  return failure === undefined ? { ok: true } : { ok: false, reason: failure }
}

function compareDisplayEnd(displayActual: Rational, probe: ProbeResultV3): boolean {
  return displayActual.n * probeDurationSeconds(probe).d >= probeDurationSeconds(probe).n * displayActual.d
}

async function completeWrite(
  runtime: FrameMediaRuntime,
  writeId: string,
  output: NonNullable<ExecutionV2['output']>,
  fileName: string,
): Promise<PlatformVersion> {
  const completed = await completePlatformWrite(runtime.platform, runtime.caller, writeId, {
    sha256: output.sha256,
    fileName,
  })
  const version = completed.version
  const valid =
    version.versionId.length > 0 &&
    version.sha256 === output.sha256 &&
    version.byteSize === output.byteSize &&
    normalizedContentType(version.contentType) === PNG_MIME
  if (!valid) {
    accessFail('CANVAS_FRAME_OUTPUT_INVALID', '取帧版本校验失败', 502, 'frame_version_mismatch')
  }
  return version
}

export type FrameJobResult = {
  readonly output: NonNullable<ExecutionV2['output']>
  readonly version: PlatformVersion
}

export async function runFrameJob(input: {
  readonly runtime: FrameMediaRuntime
  readonly link: VersionLinkRecord
  readonly selection: SelectionPolicy
  readonly sourceSize: { readonly width: number; readonly height: number }
  readonly fileName: string
  readonly waitMs: number
  readonly probe: ProbeResultV3
}): Promise<FrameJobResult> {
  const readGrant = await sourceReadGrant(input.runtime.platform, input.runtime.caller, input.link)
  const writeGrant = await writeGrantOf(input.runtime)
  const request = frameRequestOf({
    runtime: input.runtime,
    link: input.link,
    readGrant,
    writeGrant,
    selection: input.selection,
  })
  const submitted = await input.runtime.media.submit(request)
  if (submitted.kind !== 'accepted') submitFailure(submitted)
  const execution = await pollExecution(input.runtime, submitted.executionId, input.waitMs)
  const output = validateOutput(execution, request, input.sourceSize)
  const clock = validateCanvasFrameClock(output, request.selection, input.probe)
  if (!clock.ok) {
    accessFail('CANVAS_FRAME_UNLOCATABLE', '无法定位目标帧：平台返回时间点与请求帧不一致', 422, clock.reason)
  }
  const version = await completeWrite(input.runtime, writeGrant.writeId, output, input.fileName)
  return { output, version }
}
