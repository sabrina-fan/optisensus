import { createHash, randomUUID } from 'node:crypto'
import {
  MP003_CONTRACT,
  validateFrameRequestV1,
  type FrameRequestV2,
  type JobRequestV3,
  type MediaTime,
} from '../../src/mp-003-contract.ts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import type { ProbeFixture, Row, SimulatedExecution, SimulatedRequest } from './mp-003-simulator-types.mts'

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

type SimInterval = {
  readonly index: number
  readonly firstPts: number
  readonly endPts: number
}

type SimTiming = {
  readonly actual: MediaTime
  readonly frameInterval?: SimInterval
}

function safePositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function safeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function safeProbe(probe: ProbeFixture | undefined):
  | {
      firstPts: number
      durationPts: number
      tbNum: number
      tbDen: number
      fpsNum: number
      fpsDen: number
    }
  | undefined {
  if (probe === undefined) return undefined
  const {
    firstPts,
    durationPts,
    timeBaseNumerator,
    timeBaseDenominator,
    frameRateNumerator,
    frameRateDenominator,
  } = probe
  const valid =
    safeNonNegativeInt(firstPts) &&
    safePositiveInt(durationPts) &&
    safePositiveInt(timeBaseNumerator) &&
    safePositiveInt(timeBaseDenominator) &&
    safePositiveInt(frameRateNumerator) &&
    safePositiveInt(frameRateDenominator)
  if (!valid) return undefined
  return {
    firstPts,
    durationPts,
    tbNum: timeBaseNumerator,
    tbDen: timeBaseDenominator,
    fpsNum: frameRateNumerator,
    fpsDen: frameRateDenominator,
  }
}

type SafeProbe = NonNullable<ReturnType<typeof safeProbe>>

type TimingGeometry = {
  readonly probe: SafeProbe
  readonly tb: { readonly timeBaseNumerator: number; readonly timeBaseDenominator: number }
  readonly duration: bigint
  readonly cfr: boolean
  readonly step: bigint
}

function timingGeometry(probe: SafeProbe): TimingGeometry {
  const stepNumerator = BigInt(probe.tbDen) * BigInt(probe.fpsDen)
  const stepDenominator = BigInt(probe.tbNum) * BigInt(probe.fpsNum)
  const cfr = stepNumerator % stepDenominator === 0n
  return {
    probe,
    tb: { timeBaseNumerator: probe.tbNum, timeBaseDenominator: probe.tbDen },
    duration: BigInt(probe.durationPts),
    cfr,
    step: cfr ? stepNumerator / stepDenominator : 0n,
  }
}

function floorDiv(numerator: bigint, denominator: bigint): bigint {
  return numerator / denominator
}

function frameIntervalAt(geometry: TimingGeometry, index: bigint, endRel: bigint): SimInterval {
  return {
    index: Number(index),
    firstPts: geometry.probe.firstPts,
    endPts: geometry.probe.firstPts + Number(endRel),
  }
}

function legacyTiming(selection: FrameRequestV2['selection']): SimTiming {
  if (selection.strategy === 'timestamp') return { actual: selection.point }
  return {
    actual:
      selection.strategy === 'tail'
        ? { pts: 999, timeBaseNumerator: 1, timeBaseDenominator: 1000 }
        : { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
  }
}

function headTiming(geometry: TimingGeometry): SimTiming {
  const { probe, tb, duration, cfr, step } = geometry
  const fixedRate = cfr && step > 0n
  const endRel = fixedRate && step < duration ? step : duration
  return {
    actual: { pts: probe.firstPts, ...tb },
    ...(fixedRate ? { frameInterval: frameIntervalAt(geometry, 0n, endRel) } : {}),
  }
}

function tailTiming(geometry: TimingGeometry): SimTiming {
  const { probe, tb, duration, cfr, step } = geometry
  if (cfr && step > 0n) {
    const full = duration / step
    const index = full >= 1n ? full - 1n : 0n
    return {
      actual: { pts: probe.firstPts + Number(index * step), ...tb },
      frameInterval: frameIntervalAt(geometry, index, duration),
    }
  }
  return { actual: { pts: probe.firstPts + Number(duration - 1n), ...tb } }
}

function outOfRangeRel(geometry: TimingGeometry, relNumerator: bigint, relDenominator: bigint): boolean {
  return relNumerator < 0n || relDenominator <= 0n || relNumerator >= geometry.duration * relDenominator
}

function outOfRangeTiming(geometry: TimingGeometry, relNumerator: bigint, relDenominator: bigint): SimTiming {
  const floor = floorDiv(relNumerator, relDenominator)
  const pts = geometry.probe.firstPts + Number(floor > 0n ? floor : 0n)
  return { actual: { pts, ...geometry.tb } }
}

function fixedRateTimestampTiming(
  geometry: TimingGeometry,
  relNumerator: bigint,
  relDenominator: bigint,
): SimTiming {
  const { probe, tb, duration, step } = geometry
  const index = relNumerator / (relDenominator * step)
  const startRel = index * step
  const endRel = (index + 1n) * step < duration ? (index + 1n) * step : duration
  const exactTicks = relNumerator % relDenominator === 0n
  const actualRel = exactTicks ? relNumerator / relDenominator : startRel
  return {
    actual: { pts: probe.firstPts + Number(actualRel), ...tb },
    frameInterval: frameIntervalAt(geometry, index, endRel),
  }
}

function timestampTiming(
  geometry: TimingGeometry,
  selection: Extract<FrameRequestV2['selection'], { strategy: 'timestamp' }>,
): SimTiming {
  const { probe, tb, cfr, step } = geometry
  const point = selection.point
  const relNumerator = BigInt(point.pts) * BigInt(point.timeBaseNumerator) * BigInt(probe.tbDen)
  const relDenominator = BigInt(point.timeBaseDenominator) * BigInt(probe.tbNum)
  if (outOfRangeRel(geometry, relNumerator, relDenominator)) {
    return outOfRangeTiming(geometry, relNumerator, relDenominator)
  }
  if (!(cfr && step > 0n)) {
    const absTicks = BigInt(probe.firstPts) + floorDiv(relNumerator, relDenominator)
    return { actual: { pts: Number(absTicks), ...tb } }
  }
  return fixedRateTimestampTiming(geometry, relNumerator, relDenominator)
}

export function syntheticFrameTiming(
  probeInput: ProbeFixture | undefined,
  selection: FrameRequestV2['selection'],
): SimTiming {
  const probe = safeProbe(probeInput)
  if (probe === undefined) return legacyTiming(selection)
  const geometry = timingGeometry(probe)
  if (selection.strategy === 'head') return headTiming(geometry)
  if (selection.strategy === 'tail') return tailTiming(geometry)
  return timestampTiming(geometry, selection)
}

function synthesizeFrameOutput(
  execution: SimulatedExecution,
  request: FrameRequestV2,
  probe?: ProbeFixture,
): Row {
  const { width, height } = outputDimensions(request)
  const timing = syntheticFrameTiming(probe, request.selection)
  return {
    byteSize: 128,
    sha256: createHash('sha256').update(`${execution.executionId}:${request.idempotencyKey}`).digest('hex'),
    contentType: request.transfer.writeGrant.contentType,
    actual: timing.actual,
    ...(timing.frameInterval === undefined ? {} : { frameInterval: timing.frameInterval }),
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

export function synthesizeOutput(execution: SimulatedExecution, probe?: ProbeFixture): Row {
  const request = execution.request
  if (request.operation === 'media.trim') throw new Error('裁剪需要预制产物与写入回执')
  return request.operation === 'media.frame'
    ? synthesizeFrameOutput(execution, request, probe)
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

export function earliestExpiry(request: SimulatedRequest): string {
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
