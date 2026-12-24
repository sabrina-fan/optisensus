import { createHash, randomUUID } from 'node:crypto'
import {
  MP003_CONTRACT,
  validateFrameRequestV1,
  type FrameRequestV2,
  type JobRequestV3,
} from '../../src/mp-003-contract.ts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import type { Row, SimulatedExecution, SimulatedRequest } from './mp-003-simulator-types.mts'

export function v2View(execution: SimulatedExecution): Row {
  return {
    executionId: execution.executionId,
    status: execution.status,
    progress: execution.progress,
    usageId: execution.usageId,
    assetVersionId: execution.assetVersionId,
    ...(execution.status === 'succeeded' && execution.output !== undefined
      ? { output: execution.output }
      : {}),
    ...(execution.status === 'failed' && execution.error !== undefined ? { error: execution.error } : {}),
  }
}

export function v3View(execution: SimulatedExecution): Row {
  return v2View(execution)
}

export function viewOf(execution: SimulatedExecution): Row {
  return execution.request.operation === 'media.frame' ? v2View(execution) : v3View(execution)
}

export function settleSuccess(state: SimulatorState, execution: SimulatedExecution, output: Row): Row {
  execution.status = 'succeeded'
  execution.progress = 100
  execution.output = output
  execution.usageState = 'settled'
  state.appendEvent(execution, 'succeeded', { progress: 100, output })
  return viewOf(execution)
}

export function markFailed(
  state: SimulatorState,
  execution: SimulatedExecution,
  code: string,
  retryable = false,
): Row {
  execution.status = 'failed'
  execution.error = { code, traceId: 'sim-trace', retryable }
  execution.usageState = 'released'
  state.appendEvent(execution, 'failed', { error: execution.error })
  return viewOf(execution)
}

export function v1View(execution: SimulatedExecution): Row {
  const output = execution.output
  return {
    executionId: execution.executionId,
    status: execution.status,
    progress: execution.progress,
    ...(execution.status === 'succeeded' && output !== undefined
      ? {
          output: {
            byteSize: output.byteSize,
            sha256: output.sha256,
            contentType: output.contentType,
          },
        }
      : {}),
    ...(execution.status === 'failed' && execution.error !== undefined ? { error: execution.error } : {}),
  }
}

function outputDimensions(request: FrameRequestV2): { width: number; height: number } {
  const sizing = request.output.sizing
  if (sizing.mode === 'long-edge') {
    return {
      width: sizing.maxLongEdge,
      height: Math.max(1, Math.min(sizing.maxLongEdge, Math.floor((sizing.maxLongEdge * 9) / 16))),
    }
  }
  if (sizing.mode === 'box') return { width: sizing.maxWidth, height: sizing.maxHeight }
  return { width: 1920, height: 1080 }
}

function synthesizeFrameOutput(execution: SimulatedExecution, request: FrameRequestV2): Row {
  const { width, height } = outputDimensions(request)
  const point = request.selection.strategy === 'timestamp' ? request.selection.point : undefined
  return {
    byteSize: 128,
    sha256: createHash('sha256').update(`${execution.executionId}:${request.idempotencyKey}`).digest('hex'),
    contentType: request.transfer.writeGrant.contentType,
    actual: point ?? { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
    sourceObjectVersion: request.transfer.readGrants[0].objectVersion,
    objectVersion: `out-${execution.executionId}`,
    width,
    height,
  }
}

function v3Dimensions(request: JobRequestV3): { width: number; height: number } | undefined {
  if (request.operation === 'media.audio-extract') return undefined
  if (request.operation === 'media.crop') {
    return { width: request.output.region.width, height: request.output.region.height }
  }
  if (request.operation === 'media.transcode') {
    return { width: request.output.width, height: request.output.height }
  }
  return request.output.mode === 'transcode'
    ? { width: request.output.width, height: request.output.height }
    : { width: 1920, height: 1080 }
}

function synthesizeV3Output(execution: SimulatedExecution, request: JobRequestV3): Row {
  const format = request.operation === 'media.audio-extract' ? request.output.format : 'mp4'
  const dimensions = v3Dimensions(request)
  const durationPts = request.operation === 'media.concat' ? 2000 : 1000
  return {
    byteSize: 256,
    sha256: createHash('sha256').update(`${execution.executionId}:${request.idempotencyKey}`).digest('hex'),
    contentType: request.transfer.writeGrant.contentType,
    objectVersion: `out-${execution.executionId}`,
    sourceObjectVersions: request.transfer.readGrants.map((grant) => grant.objectVersion),
    format,
    durationPts,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    ...(dimensions === undefined ? {} : { width: dimensions.width, height: dimensions.height }),
  }
}

export function synthesizeOutput(execution: SimulatedExecution): Row {
  const request = execution.request
  return request.operation === 'media.frame'
    ? synthesizeFrameOutput(execution, request)
    : synthesizeV3Output(execution, request)
}

type V1Grant = {
  readonly role: string
  readonly url: string
  readonly expiresAt: string
  readonly sha256: string
  readonly byteSize: number
}

function normalizeV1ReadGrant(
  grant: V1Grant,
  assetVersionId: string,
): FrameRequestV2['transfer']['readGrants'][0] {
  return {
    role: 'source',
    url: grant.url,
    expiresAt: grant.expiresAt,
    sha256: grant.sha256,
    byteSize: grant.byteSize,
    objectVersion: assetVersionId,
  }
}

function v1Selection(mode: 'timestamp' | 'tail', timeMs: unknown): FrameRequestV2['selection'] {
  if (mode === 'timestamp') {
    return {
      strategy: 'timestamp',
      point: { pts: timeMs as number, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
    }
  }
  return { strategy: 'tail' }
}

function v1Output(contentType: 'image/jpeg' | 'image/png'): FrameRequestV2['output'] {
  if (contentType === 'image/png') return { format: 'png', sizing: { mode: 'source' } }
  return {
    format: 'jpeg',
    sizing: { mode: 'long-edge', maxLongEdge: 1280 },
    quality: 85,
  }
}

export function normalizeV1Request(body: Row): FrameRequestV2 | undefined {
  if (validateFrameRequestV1(body).length > 0) return undefined
  const assetVersionId = body.assetVersionId as string
  const transfer = body.transfer as {
    readonly readGrants: readonly [V1Grant]
    readonly writeGrant: FrameRequestV2['transfer']['writeGrant']
  }
  const mode = body.mode as 'timestamp' | 'tail'
  return {
    contractVersion: MP003_CONTRACT.version,
    operation: 'media.frame',
    context: body.context as FrameRequestV2['context'],
    idempotencyKey: body.idempotencyKey as string,
    assetVersionId,
    transfer: {
      readGrants: [normalizeV1ReadGrant(transfer.readGrants[0], assetVersionId)],
      writeGrant: transfer.writeGrant,
    },
    selection: v1Selection(mode, body.timeMs),
    output: v1Output(transfer.writeGrant.contentType),
  }
}

function earliestExpiry(request: SimulatedRequest): string {
  const expiries = [
    ...request.transfer.readGrants.map((grant) => grant.expiresAt),
    request.transfer.writeGrant.expiresAt,
  ]
  return expiries.reduce((earliest, expiry) =>
    Date.parse(expiry) < Date.parse(earliest) ? expiry : earliest,
  )
}

export function createExecutionRecord(
  normalized: SimulatedRequest,
  digest: string,
  createdAt: string,
): SimulatedExecution {
  const executionId = `sim_${randomUUID().replaceAll('-', '')}`
  return {
    executionId,
    usageId: `simusage_${randomUUID().replaceAll('-', '')}`,
    assetVersionId: normalized.assetVersionId,
    idempotencyKey: normalized.idempotencyKey,
    requestDigest: digest,
    request: normalized,
    status: 'queued',
    progress: 0,
    cancelRequested: false,
    authorizationExpiresAt: earliestExpiry(normalized),
    usageState: 'reserved',
    usageTotals: [
      { unit: 'provider_fee_micros', measured: 360, estimated: null, unknownCount: 0 },
      { unit: 'compute_ms', measured: 1200, estimated: null, unknownCount: 0 },
    ],
    events: [],
    createdAt,
  }
}
