import { accessFail, isIdentifier } from './access-policy.js'
import {
  issuePlatformWriteGrant,
  renewPlatformWriteGrant,
  verifyWriteTarget,
  type WriteGrantIdentity,
} from './asset-preview-write-platform.js'
import type { FrameMediaRuntime } from './canvas-frame-job.js'
import type { CanvasDeriveRequest } from './canvas-http-policy.js'
import { issueMediaReadGrant } from './media-primitives.js'
import {
  MP003_V3_CONTRACT,
  MP003_V3_2_CONTRACT,
  type TrimJobRequestV32,
  type AudioExtractJobRequestV3,
  type PlatformContext,
  type LookupRequestV3,
  type ExecutionV3,
  validateMediaOutputForRequest,
} from './mp-003-contract.js'
import { isRecord } from './task-service-shared.js'
import type { DeriveLease } from './canvas-derive-task.js'
import type { TaskRecord } from './task-records.js'

function deriveSpec(body: CanvasDeriveRequest) {
  if (body.operation === 'audio-extract')
    return {
      contractVersion: MP003_V3_CONTRACT.version,
      operation: 'media.audio-extract',
      output: { format: 'wav' },
    } as const
  return {
    contractVersion: MP003_V3_2_CONTRACT.version,
    operation: 'media.trim',
    output: {
      format: body.operation === 'video-trim' ? 'mp4' : 'wav',
      startMs: body.startMs,
      endMs: body.endMs,
    },
  } as const
}

function deriveTarget(body: CanvasDeriveRequest) {
  return {
    contentType: body.operation === 'video-trim' ? 'video/mp4' : 'audio/wav',
    maxBytes: 128 * 1024 * 1024,
  } as const
}

export type DeriveRuntime = FrameMediaRuntime & {
  body: CanvasDeriveRequest
}

export function contextOf(runtime: DeriveRuntime, task: TaskRecord): PlatformContext {
  return { ...runtime.mediaContext, traceId: task.traceId }
}

export function lookupOf(runtime: DeriveRuntime, task: TaskRecord): LookupRequestV3 {
  const { contractVersion, operation } = deriveSpec(runtime.body)
  const base = { context: contextOf(runtime, task), idempotencyKey: task.id }
  if (operation === 'media.trim') return { ...base, contractVersion, operation }
  return { ...base, contractVersion, operation }
}

export function invalidOutput(): never {
  return accessFail(
    'CANVAS_DERIVE_OUTPUT_INVALID',
    '中台派生结果与原单不一致',
    502,
    'canvas_derive_output_invalid',
  )
}

export function writeIdOf(task: TaskRecord) {
  if (!isRecord(task.outputJson) || !isIdentifier(task.outputJson.writeId)) return invalidOutput()
  return task.outputJson.writeId
}

async function originalWrite(lease: DeriveLease, body: CanvasDeriveRequest): Promise<WriteGrantIdentity> {
  const value = await lease.transferRecord()
  if (!isRecord(value)) return invalidOutput()
  const target = deriveTarget(body)
  if (!isIdentifier(value.grantId)) return invalidOutput()
  if (value.writeId !== writeIdOf(lease.task)) return invalidOutput()
  if (value.maxBytes !== target.maxBytes) return invalidOutput()
  if (value.contentType !== target.contentType) return invalidOutput()
  return { writeId: value.writeId, grantId: value.grantId, ...target }
}

async function transferSource(runtime: DeriveRuntime, task: TaskRecord) {
  const { caller, platform } = runtime
  const grant = await issueMediaReadGrant({
    platform,
    caller,
    purpose: 'transfer',
    source: {
      ownerNamespace: caller.ownerNamespace,
      assetVersionId: task.sourceVersionId,
      sha256: task.sourceSha256,
      byteSize: task.sourceByteSize,
    },
  })
  if (grant.kind === 'error')
    return accessFail('CANVAS_DERIVE_SOURCE_UNAVAILABLE', '无法取得来源读取授权', 503, 'derive_read_grant')
  return grant.readGrant
}

export async function prepareJob(runtime: DeriveRuntime, lease: DeriveLease) {
  const { task } = lease
  const { platform, caller, body } = runtime
  const read = await transferSource(runtime, task)
  const target = deriveTarget(body)
  const grant =
    task.outputJson === null
      ? await issuePlatformWriteGrant(platform, caller, { ...target, retentionClass: 'result' })
      : await renewPlatformWriteGrant(platform, caller, await originalWrite(lease, body))
  verifyWriteTarget(grant, target)
  const { grantId, writeId, url, expiresAt } = grant
  const request: AudioExtractJobRequestV3 | TrimJobRequestV32 = {
    ...deriveSpec(body),
    context: contextOf(runtime, task),
    idempotencyKey: task.id,
    assetVersionId: task.sourceVersionId,
    transfer: { readGrants: [read], writeGrant: { url, expiresAt, ...target } },
  }
  return {
    request,
    write: { writeId, grantId, ...target },
    expiresAt: new Date(Math.min(Date.parse(read.expiresAt), Date.parse(expiresAt))),
  }
}

export function verifiedOutput(body: CanvasDeriveRequest, task: TaskRecord, execution: ExecutionV3) {
  const { output } = execution
  if (!output) return invalidOutput()
  const errors = validateMediaOutputForRequest(output, {
    ...deriveSpec(body),
    transfer: { readGrants: [{ objectVersion: task.sourceObjectVersion }], writeGrant: deriveTarget(body) },
  })
  if (errors.length) return invalidOutput()
  return output
}
