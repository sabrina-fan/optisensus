import { IntegrationError, type JsonRecord } from '../integration/safety.mts'
import { bodyRecord, expectStatus, sourceReadiness, type UploadedAsset } from './business.mts'
import { futureIso } from './state.mts'
import type { DrillState, FrameProbe, MappingView } from './state.mts'
import { check } from './state.mts'
import { assertRecord } from './provider.mts'
import {
  errorCodeOf,
  prepareProviderOutput,
  providerClaim,
  providerComplete,
  providerProgress,
  providerUsageReceipt,
  type ProviderOutputMode,
} from './provider.mts'

export async function readinessEnvelope(state: DrillState, body: JsonRecord): Promise<JsonRecord> {
  const response = await sourceReadiness(state.biz, body)
  expectStatus(response, [200], '源就绪核对')
  const root = bodyRecord(response, '源就绪核对')
  const envelope = assertRecord(root.readiness, '源就绪核对 readiness')
  return envelope
}

export function readinessInner(envelope: JsonRecord): JsonRecord {
  return assertRecord(envelope.readiness, '源就绪核对 inner')
}

function probeOrThrow(state: DrillState, first: JsonRecord): FrameProbe {
  const probeRaw = first.probe ?? readinessInner(first).probe
  const displayRaw = first.display ?? readinessInner(first).display
  if (probeRaw === undefined) {
    const workerTail = state.env.running?.services.platformWorker.tail().slice(-600) ?? ''
    const platformTail = state.env.running?.services.platformApi.tail().slice(-600) ?? ''
    process.stderr.write(`WORKER_TAIL\n${workerTail}\nPLATFORM_TAIL\n${platformTail}\n`)
    throw new IntegrationError('PROBE_MISSING', `就绪响应缺少 probe：${JSON.stringify(first).slice(0, 300)}`)
  }
  return {
    probe: assertRecord(probeRaw, 'probe'),
    display: assertRecord(displayRaw, 'display'),
  }
}

export async function probeSource(
  state: DrillState,
  assetId: string,
  versionId: string,
): Promise<FrameProbe & { readonly envelope: JsonRecord }> {
  const first = await readinessEnvelope(state, { kind: 'version', assetId, versionId })
  return { ...probeOrThrow(state, first), envelope: first }
}

export function mappingFromProbe(probe: JsonRecord): MappingView {
  const firstPts = Number(probe.firstPts)
  const durationPts = Number(probe.durationPts)
  const timeBaseNumerator = Number(probe.timeBaseNumerator)
  const timeBaseDenominator = Number(probe.timeBaseDenominator)
  if (![firstPts, durationPts, timeBaseNumerator, timeBaseDenominator].every(Number.isSafeInteger)) {
    throw new IntegrationError('PROBE_INVALID', '探测结果缺少整数时间信息')
  }
  return {
    version: 'qa-rec-mapping-v1',
    timeBaseNumerator,
    timeBaseDenominator,
    frameIndex: 0,
    frameStartPts: firstPts,
    frameEndPts: firstPts + durationPts,
  }
}

export function savedSecondsOf(point: {
  pts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
}): string {
  const numerator = BigInt(point.pts) * BigInt(point.timeBaseNumerator) * 1000n
  const denominator = BigInt(point.timeBaseDenominator)
  const whole = numerator / denominator
  const remainder = numerator % denominator
  const rounded = remainder * 2n >= denominator ? whole + 1n : whole
  return `${rounded / 1000n}.${String(rounded % 1000n).padStart(3, '0')}`
}

function defaultAttachment(source: UploadedAsset, seconds: string, state: DrillState): JsonRecord {
  return {
    sequence: 1,
    seconds,
    versionId: source.versionId,
    contentType: 'image/jpeg',
    byteSize: state.media.outputJpeg.bytes.length,
    width: state.media.outputJpeg.width,
    height: state.media.outputJpeg.height,
    marker: `[cy-frame seq=1 seconds=${seconds} version=${source.versionId}]`,
  }
}

export async function sourceFrameBody(input: {
  readonly state: DrillState
  readonly intentKey: string
  readonly uploaded: UploadedAsset
  readonly authorizationExpiresAt?: string
  readonly width: number
  readonly height: number
  readonly mapping?: MappingView
  readonly requestPoint?: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  readonly attachments?: readonly JsonRecord[]
}): Promise<JsonRecord> {
  const source = input.uploaded
  const mapping = input.mapping ?? input.state.mapping
  const requestPoint = input.requestPoint ?? input.state.requestPoint
  const seconds = savedSecondsOf(requestPoint)
  const attachments = input.attachments ?? [defaultAttachment(source, seconds, input.state)]
  return {
    intentKey: input.intentKey,
    projectRevision: 1,
    source: {
      assetId: source.asset.id,
      versionId: source.versionId,
      fileName: source.fileName,
      kind: 'sample',
      marker: 'QA-REC-SOURCE-V2',
      sha256: source.sha256,
      byteSize: source.byteSize,
      objectVersion: source.versionId,
      authorizationExpiresAt: input.authorizationExpiresAt ?? futureIso(),
      width: input.width,
      height: input.height,
    },
    selection: {
      strategy: 'timestamp',
      point: { ...requestPoint },
    },
    mapping,
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
    attachmentsBefore: 0,
    attachments,
  }
}

export function outputPayloadOf(input: {
  readonly output: Awaited<ReturnType<typeof prepareProviderOutput>>
  readonly sourceObjectVersion: string
  readonly actual: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  readonly width: number
  readonly height: number
}): JsonRecord {
  return {
    byteSize: input.output.byteSize,
    sha256: input.output.sha256,
    contentType: 'image/jpeg',
    actual: input.actual,
    sourceObjectVersion: input.sourceObjectVersion,
    objectVersion: input.output.objectVersion,
    width: input.width,
    height: input.height,
  }
}

export async function completeFrameJobWithProvider(
  state: DrillState,
  input: {
    readonly jobId: string
    readonly executionId: string
    readonly attempt: NonNullable<Awaited<ReturnType<typeof providerClaim>>['attempt']>
    readonly outputMode?: ProviderOutputMode
    readonly leaseOwner: string
  },
): Promise<{ readonly output: JsonRecord; readonly completedResponse: JsonRecord }> {
  const mode = input.outputMode ?? 'write-grant'
  const prepared = await prepareProviderOutput({
    env: state.env,
    caller: state.caller,
    bytes: state.media.outputJpeg.bytes,
    mode,
    fileName: `qa-rec-output-${input.jobId}.jpg`,
  })
  const progress = await providerProgress({
    env: state.env,
    caller: state.caller,
    executionId: input.executionId,
    attempt: input.attempt,
    progress: 50,
  })
  check(state, `执行进度上报 ${input.jobId}`, progress.status === 200, `status=${progress.status}`)
  const receipt = await providerUsageReceipt({
    env: state.env,
    caller: state.caller,
    executionId: input.executionId,
    attempt: input.attempt,
  })
  check(state, `用量回执 ${input.jobId}`, receipt.status === 200, `status=${receipt.status}`)
  const output = outputPayloadOf({
    output: prepared,
    sourceObjectVersion: state.source.v2.versionId,
    actual: { ...state.requestPoint },
    width: state.media.outputJpeg.width,
    height: state.media.outputJpeg.height,
  })
  const completed = await providerComplete({
    env: state.env,
    caller: state.caller,
    executionId: input.executionId,
    attempt: input.attempt,
    output,
  })
  const completedBody = completed.status === 200 ? assertRecord(completed.json, '执行完成响应') : {}
  check(
    state,
    `模拟供应商完成执行 ${input.jobId}`,
    completed.status === 200 && completedBody.status === 'succeeded',
    `status=${completed.status} code=${errorCodeOf(completed) ?? ''}`,
  )
  return { output, completedResponse: completedBody }
}
