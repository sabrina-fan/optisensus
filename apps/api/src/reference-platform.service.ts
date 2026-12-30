import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { completePlatformWrite, issuePlatformWriteGrant } from './asset-preview-write-platform.js'
import { frameMediaRuntime, type FrameMediaRuntime } from './canvas-frame-job.js'
import { IdentityService } from './identity.service.js'
import type { ExecutionV2, FrameRequestV2, ProbeResultV3 } from './mp-003-contract.js'
import { MP003_CONTRACT, validateOutputForRequest } from './mp-003-contract.js'
import type { VersionLinkRecord } from './asset-records.js'
import { probeMediaSource, type MediaPrimitiveFailure } from './media-primitives.js'
import { normalizedContentType } from './animation/values.js'
import { PlatformAssetsClient, type PlatformReadGrant } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { ReferenceError } from './reference-proposals/errors.js'
import { actualSecondsText, validateFrameTiming } from './reference-proposals/interval.js'
import type {
  ReferenceFrame,
  ReferenceFramePlan,
  ReferencePlayback,
  ReferenceScope,
} from './reference-proposals/types.js'

const JPEG_MIME = 'image/jpeg'
const FRAME_MAX_BYTES = 8 * 1024 * 1024
const MAX_LONG_EDGE = 1280
const FRAME_WAIT_MS = 20_000
const POLL_MS = 20

type FrameSource = Pick<VersionLinkRecord, 'platformVersionId' | 'sha256' | 'byteSize'>

type SourceGrant = {
  role: 'source'
  url: string
  expiresAt: string
  sha256: string
  byteSize: number
  objectVersion: string
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function frameFileName(index: number): string {
  return `reference-keyframe-${index + 1}.jpg`
}

function isTerminal(execution: ExecutionV2): boolean {
  return execution.status === 'succeeded' || execution.status === 'failed' || execution.status === 'cancelled'
}

function submitFailure(
  outcome: Exclude<Awaited<ReturnType<FrameMediaRuntime['media']['submit']>>, { kind: 'accepted' }>,
): never {
  if (outcome.kind === 'conflict') {
    throw new ReferenceError('CY_REFERENCE_FRAME_CONFLICT', `关键帧提取请求冲突：${outcome.code}`)
  }
  if (outcome.kind === 'rate_limited' || outcome.kind === 'ambiguous') {
    throw new ReferenceError('CY_REFERENCE_FRAME_BUSY', '关键帧提取服务繁忙，请稍后重试')
  }
  if (outcome.retryable) {
    throw new ReferenceError('CY_REFERENCE_FRAME_BUSY', `关键帧提取服务繁忙：${outcome.code}`)
  }
  throw new ReferenceError('CY_REFERENCE_FRAME_FAILED', `平台拒绝关键帧提取：${outcome.code}`)
}

const UNAVAILABLE_PROBE_FAILURES = new Set<MediaPrimitiveFailure['code']>([
  'MEDIA_GRANT_UNAVAILABLE',
  'MEDIA_GRANT_EXPIRED',
  'MEDIA_PROBE_UNAVAILABLE',
  'MEDIA_PROBE_TIMEOUT',
])

type ExtractedFrameOutput = NonNullable<ExecutionV2['output']>

function validateExtractedFrame(
  probe: ProbeResultV3,
  plan: ReferenceFramePlan,
  request: Parameters<typeof validateOutputForRequest>[1],
  output: ExtractedFrameOutput,
): void {
  const { frameInterval: _frameInterval, ...protocolOutput } = output
  const errors = validateOutputForRequest(protocolOutput, request, {
    width: probe.width,
    height: probe.height,
  })
  if (errors.length > 0) {
    throw new ReferenceError('CY_REFERENCE_FRAME_OUTPUT_INVALID', `关键帧输出不符合要求：${errors.join(',')}`)
  }
  if (normalizedContentType(output.contentType) !== JPEG_MIME) {
    throw new ReferenceError('CY_REFERENCE_FRAME_OUTPUT_INVALID', '关键帧输出必须是 JPEG')
  }
  if (request.output.sizing.mode === 'box' && (output.byteSize <= 100 || output.byteSize >= 700000)) {
    throw new ReferenceError('CY_REFERENCE_FRAME_OUTPUT_INVALID', '视觉帧大小不合法')
  }
  const timing = validateFrameTiming(probe, plan, output.actual, output.frameInterval)
  if (timing !== undefined) {
    throw new ReferenceError('CY_REFERENCE_FRAME_OUTPUT_INVALID', `关键帧时间不符：${timing}`)
  }
}

@Injectable()
export class ReferencePlatformService {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private assetsClient(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private runtime(
    scope: Pick<ReferenceScope, 'workspaceId' | 'ownerNamespace'> & { userId: string },
  ): FrameMediaRuntime {
    return frameMediaRuntime({
      identity: this.identity,
      platform: this.assetsClient(),
      scope: {
        workspaceId: scope.workspaceId,
        userId: scope.userId,
        ownerNamespace: scope.ownerNamespace,
      },
    })
  }

  private probeFailure(failure: MediaPrimitiveFailure): never {
    if (UNAVAILABLE_PROBE_FAILURES.has(failure.code)) {
      throw new ReferenceError('CY_REFERENCE_PROBE_UNAVAILABLE', '参考片探测服务暂不可用，请稍后重试')
    }
    if (failure.code === 'MEDIA_PROBE_INVALID' || failure.code === 'MEDIA_PROBE_INDETERMINATE') {
      throw new ReferenceError('CY_REFERENCE_PROBE_INVALID', '参考片探测结果与来源不一致')
    }
    if (failure.code === 'MEDIA_PROBE_CANCELLED') {
      throw new ReferenceError('CY_REFERENCE_PROBE_FAILED', '参考片探测已取消')
    }
    if (failure.code === 'MEDIA_PROBE_REJECTED') {
      throw new ReferenceError(
        'CY_REFERENCE_PROBE_FAILED',
        `参考片探测失败：${failure.platformCode ?? failure.reason}`,
      )
    }
    if (failure.code === 'MEDIA_PROBE_MISMATCH') {
      throw new ReferenceError(
        'CY_REFERENCE_PROBE_INVALID',
        failure.reason === 'probe_object_version_mismatch'
          ? '参考片对象版本与来源不一致'
          : '参考片探测结果与来源不一致',
      )
    }
    throw new ReferenceError('CY_REFERENCE_PROBE_FAILED', '中台读取授权无效')
  }

  async probe(
    scope: Pick<ReferenceScope, 'workspaceId' | 'ownerNamespace'> & { userId: string },
    link: FrameSource,
  ): Promise<ProbeResultV3> {
    const runtime = this.runtime(scope)
    const result = await probeMediaSource({
      platform: runtime.platform,
      media: runtime.media,
      caller: runtime.caller,
      context: runtime.mediaContext,
      source: {
        assetVersionId: link.platformVersionId,
        ownerNamespace: scope.ownerNamespace,
        sha256: link.sha256,
        byteSize: link.byteSize,
        objectVersion: link.platformVersionId,
      },
      purpose: 'preview',
    })
    if (result.kind === 'error') this.probeFailure(result)
    return result.probe
  }

  private sourceGrant(
    grant: PlatformReadGrant,
    link: FrameSource,
    code: 'CY_REFERENCE_PROBE_FAILED' | 'CY_REFERENCE_FRAME_FAILED',
  ): SourceGrant {
    const valid =
      grant.versionId === link.platformVersionId &&
      grant.method === 'GET' &&
      grant.url.length > 0 &&
      grant.expiresAt.length > 0
    if (!valid) throw new ReferenceError(code, '中台读取授权无效')
    return {
      role: 'source',
      url: grant.url,
      expiresAt: grant.expiresAt,
      sha256: link.sha256,
      byteSize: link.byteSize,
      objectVersion: link.platformVersionId,
    }
  }

  private async pollExecution(runtime: FrameMediaRuntime, executionId: string): Promise<ExecutionV2> {
    const deadline = Date.now() + FRAME_WAIT_MS
    const mediaCaller = {
      ownerNamespace: runtime.caller.ownerNamespace,
      actorId: runtime.caller.actorId,
      traceId: runtime.mediaContext.traceId,
    }
    for (;;) {
      const outcome = await runtime.media.getExecution(executionId, mediaCaller, runtime.tenantId)
      if (outcome.kind === 'found' && isTerminal(outcome.execution)) return outcome.execution
      if (outcome.kind === 'not_found') {
        throw new ReferenceError('CY_REFERENCE_FRAME_FAILED', '关键帧提取执行不存在或已过期')
      }
      if (outcome.kind === 'error' && (!outcome.retryable || Date.now() >= deadline)) {
        if (outcome.retryable) {
          throw new ReferenceError('CY_REFERENCE_FRAME_TIMEOUT', '关键帧提取超时，请稍后重试')
        }
        throw new ReferenceError('CY_REFERENCE_FRAME_FAILED', `关键帧提取执行失败：${outcome.code}`)
      }
      if (Date.now() >= deadline) {
        throw new ReferenceError('CY_REFERENCE_FRAME_TIMEOUT', '关键帧提取超时，请稍后重试')
      }
      await sleep(POLL_MS)
    }
  }

  private frameRequest(
    runtime: FrameMediaRuntime,
    link: FrameSource,
    readGrant: SourceGrant,
    writeGrant: { writeId: string; url: string; expiresAt: string; maxBytes: number },
    { selection, vision }: { selection: FrameRequestV2['selection']; vision: boolean },
  ): FrameRequestV2 {
    return {
      contractVersion: MP003_CONTRACT.version,
      operation: 'media.frame',
      context: runtime.mediaContext,
      idempotencyKey: `cyref-frame-${randomUUID()}`,
      assetVersionId: link.platformVersionId,
      transfer: {
        readGrants: [readGrant],
        writeGrant: {
          url: writeGrant.url,
          expiresAt: writeGrant.expiresAt,
          maxBytes: writeGrant.maxBytes,
          contentType: JPEG_MIME,
        },
      },
      selection,
      output: {
        format: 'jpeg',
        sizing: vision
          ? { mode: 'box', maxWidth: 640, maxHeight: 960 }
          : { mode: 'long-edge', maxLongEdge: MAX_LONG_EDGE },
      },
    }
  }

  private async writeGrantOf(
    runtime: FrameMediaRuntime,
  ): Promise<{ writeId: string; url: string; expiresAt: string; maxBytes: number }> {
    const grant = await issuePlatformWriteGrant(runtime.platform, runtime.caller, {
      contentType: JPEG_MIME,
      maxBytes: FRAME_MAX_BYTES,
      retentionClass: 'result',
    })
    const valid =
      grant.method === 'PUT' &&
      grant.url.length > 0 &&
      grant.expiresAt.length > 0 &&
      grant.maxBytes === FRAME_MAX_BYTES &&
      normalizedContentType(grant.contentType) === JPEG_MIME
    if (!valid) throw new ReferenceError('CY_REFERENCE_FRAME_FAILED', '中台写入授权无效')
    return { writeId: grant.writeId, url: grant.url, expiresAt: grant.expiresAt, maxBytes: grant.maxBytes }
  }

  async extractFrame(
    scope: Pick<ReferenceScope, 'workspaceId' | 'ownerNamespace'> & { userId: string },
    link: FrameSource,
    probe: ProbeResultV3,
    plan: ReferenceFramePlan,
    vision = false,
  ): Promise<ReferenceFrame> {
    const runtime = this.runtime(scope)
    const readGrant = this.sourceGrant(
      await runtime.platform.issueReadGrant(runtime.caller, link.platformVersionId, 'preview'),
      link,
      'CY_REFERENCE_FRAME_FAILED',
    )
    const writeGrant = await this.writeGrantOf(runtime)
    const request = this.frameRequest(runtime, link, readGrant, writeGrant, {
      selection: plan.selection,
      vision,
    })
    const submitted = await runtime.media.submit(request)
    if (submitted.kind !== 'accepted') submitFailure(submitted)
    const execution = await this.pollExecution(runtime, submitted.executionId)
    if (execution.status !== 'succeeded') {
      throw new ReferenceError(
        'CY_REFERENCE_FRAME_FAILED',
        `关键帧提取失败：${execution.error?.code ?? execution.status}`,
      )
    }
    const output = execution.output
    if (!output) throw new ReferenceError('CY_REFERENCE_FRAME_OUTPUT_INVALID', '关键帧结果缺少输出信息')
    validateExtractedFrame(probe, plan, request, output)
    const fileName = frameFileName(plan.index)
    const completed = await completeWrite(runtime, writeGrant.writeId, output, fileName)
    return {
      ...plan,
      actual: output.actual,
      actualSeconds: actualSecondsText(output.actual),
      ...(output.frameInterval === undefined
        ? {}
        : { frameInterval: output.frameInterval, frameIndex: output.frameInterval.index }),
      output: {
        sha256: output.sha256,
        byteSize: output.byteSize,
        contentType: JPEG_MIME,
        objectVersion: output.objectVersion,
        sourceObjectVersion: output.sourceObjectVersion,
        width: output.width,
        height: output.height,
      },
      versionId: completed.versionId,
      fileName,
      executionId: execution.executionId,
    }
  }

  async framePlaybacks(actor: ReferenceScope & { userId: string }, frames: ReferenceFrame[]) {
    const playbacks = new Map<number, ReferencePlayback>()
    for (const frame of frames) {
      playbacks.set(frame.index, await this.playback(actor, frame.versionId))
    }
    return playbacks
  }

  async playback(scope: ReferenceScope & { userId: string }, versionId: string): Promise<ReferencePlayback> {
    const runtime = this.runtime(scope)
    const grant = await runtime.platform.issueReadGrant(runtime.caller, versionId, 'preview')
    const valid =
      grant.versionId === versionId &&
      grant.purpose === 'preview' &&
      grant.method === 'GET' &&
      grant.url.length > 0 &&
      grant.expiresAt.length > 0
    if (!valid) {
      throw new ReferenceError('CY_REFERENCE_PLAYBACK_UNAVAILABLE', '关键帧播放授权不可用')
    }
    return {
      url: grant.url,
      method: grant.method,
      expiresAt: grant.expiresAt,
      purpose: grant.purpose,
      versionId: grant.versionId,
    }
  }
}

async function completeWrite(
  runtime: FrameMediaRuntime,
  writeId: string,
  output: NonNullable<ExecutionV2['output']>,
  fileName: string,
): Promise<{ versionId: string }> {
  const completed = await completePlatformWrite(runtime.platform, runtime.caller, writeId, {
    sha256: output.sha256,
    fileName,
  })
  const version = completed.version
  const valid =
    version.versionId.length > 0 &&
    version.sha256 === output.sha256 &&
    version.byteSize === output.byteSize &&
    normalizedContentType(version.contentType) === JPEG_MIME
  if (!valid) throw new ReferenceError('CY_REFERENCE_FRAME_OUTPUT_INVALID', '关键帧版本校验失败')
  return { versionId: version.versionId }
}
