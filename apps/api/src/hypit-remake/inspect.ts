import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { fail } from '../hypit/errors.ts'
import { issueMediaReadGrant, probeMediaSource } from '../media-primitives.ts'
import { readBoundedResponseBytes } from '../platform-upload.ts'
import type { PlatformMediaClient } from '../mp-003-client.ts'
import type { PlatformAssetsGateway } from '../platform-assets-gateway.ts'
import type { PlatformCaller } from '../platform-assets.client.ts'
import {
  MP003_V3_1_CONTRACT,
  parseFrameBundleV31,
  type LookupRequestV31,
  type ExecutionV31,
  type FrameBundleFrameV31,
  type FrameBundleMediaOutputV31,
  type FrameSampleJobRequestV31,
  type FrameSampleOutputV31,
  type PlatformContext,
  type ProbeResultV3,
  type ReadGrantV3,
} from '../mp-003-contract.ts'
import { isFrameBundleMediaOutputV31 } from '../mp-003-v31-parse.ts'
import { frameBundleMaxBytes } from '../mp-003-contract-v31.ts'

const modes = {
  normal: { windowMs: 4000, minIntervalMs: 1000 },
  detailed: { windowMs: 4000, minIntervalMs: 500 },
  original: { windowMs: 250, minIntervalMs: 250 },
} as const

export type Inspection = {
  beforeSampleSubmit?: (request: FrameSampleJobRequestV31) => Promise<void>
  onSampleReceipt?: (receipt: Pick<ExecutionV31, 'executionId' | 'usageId' | 'status'>) => void
  reuse?: { run: string; projectId: string; samples: SampleCache }
  caller: PlatformCaller
  context: PlatformContext
  source: { versionId: string; sha256: string; byteSize: number }
  assets: Pick<PlatformAssetsGateway, 'issueReadGrant' | 'createWriteGrant' | 'completeWrite'>
  media: Pick<
    PlatformMediaClient,
    'probeMediaV3' | 'submitJobFrameSample' | 'getExecutionV31' | 'lookupJobFrameSample'
  >
}

type Session = Inspection & { probe: ProbeResultV3; readGrant: ReadGrantV3 }
type Mode = keyof typeof modes
type BundleSource = { assetVersionId: string; sha256: string; byteSize: number }
export type SampleCache = Map<string, { expires: number; result: Promise<BundleSource | undefined> }>

export type Frame = { timestampMs: number; jpeg: Buffer; digest: string }
export type Repeat = { timestampMs: number; sameAsMs: number }
export type AnalyzeRange = { startMs: number; endMs: number }
type SampleResult = { frames: Frame[]; repeats: Repeat[] }

export type Evidence = {
  duration: number
  durationMs: number
  width: number
  height: number
  cuts: number[]
  frames: Frame[]
  repeats: Repeat[]
  detailed: boolean
  canReview: boolean
  sample: (ranges: readonly AnalyzeRange[], original: boolean) => Promise<SampleResult>
}

function invalid(): never {
  fail('MEDIA_INVALID', '中台采样帧包与原片或执行回执不一致')
}

export async function probeVideoSize(input: Inspection) {
  const { source, assets, caller, context, media } = input
  const result = await probeMediaSource({
    platform: assets,
    caller,
    context,
    media,
    purpose: 'transfer',
    source: {
      ownerNamespace: caller.ownerNamespace,
      assetVersionId: source.versionId,
      sha256: source.sha256,
      byteSize: source.byteSize,
    },
  })
  if (result.kind === 'error') fail('MEDIA_INVALID', '无法确认原片信息或读取授权')
  const { probe, readGrant } = result
  const duration = (probe.durationPts * probe.timeBaseNumerator) / probe.timeBaseDenominator
  const durationMs = Math.round(duration * 1000)
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) invalid()
  return { probe, readGrant, duration, durationMs }
}

function sampleOrder(session: Session, output: FrameSampleOutputV31): LookupRequestV31 {
  const { context, source, reuse } = session
  const { clientId, environment, tenantId, namespace, actorId } = context
  const identity = [
    clientId,
    environment,
    tenantId,
    namespace,
    actorId,
    reuse?.projectId,
    reuse?.run ?? context.traceId,
    source.versionId,
    source.sha256,
    source.byteSize,
    output,
  ]
  return {
    context,
    contractVersion: MP003_V3_1_CONTRACT.version,
    operation: 'media.frame-sample',
    idempotencyKey: 'hypit-' + createHash('sha256').update(JSON.stringify(identity)).digest('hex'),
  }
}

async function lookupSample(session: Session, order: LookupRequestV31) {
  const lookup = await session.media.lookupJobFrameSample(order)
  if (lookup.kind === 'found') {
    if (lookup.execution.assetVersionId !== session.source.versionId) invalid()
    return lookup.execution.executionId
  }
  if (lookup.kind === 'authoritative-not-accepted' && lookup.mayAutoResubmit) return
  fail('MEDIA_TIMEOUT', '采样受理待确认')
}

async function waitForSample(session: Session, id: string): Promise<ExecutionV31> {
  const { tenantId, traceId } = session.context
  const caller = { ...session.caller, traceId }
  const deadline = Date.now() + 60_000
  let interval = 100
  while (Date.now() < deadline) {
    const result = await session.media.getExecutionV31(id, caller, tenantId)
    if (result.kind === 'found') {
      const job = result.execution
      if (job.executionId !== id || job.assetVersionId !== session.source.versionId) invalid()
      if (job.status !== 'queued' && job.status !== 'running') return job
    } else if (result.kind === 'not_found') {
      fail('MEDIA_TIMEOUT', '采样已受理，执行暂时不可查')
    } else if (!result.retryable) invalid()
    await delay(interval)
    interval = Math.min(1000, interval * 2)
  }
  fail('MEDIA_TIMEOUT', '中台采样超时')
}

async function sourceGrant(session: Session) {
  if (Date.parse(session.readGrant.expiresAt) > Date.now() + 5000) return session.readGrant
  const { caller, assets, source } = session
  const refreshed = await issueMediaReadGrant({
    platform: assets,
    caller,
    purpose: 'transfer',
    source: {
      assetVersionId: source.versionId,
      ownerNamespace: caller.ownerNamespace,
      sha256: source.sha256,
      byteSize: source.byteSize,
    },
  })
  if (refreshed.kind !== 'ok') fail('MEDIA_INVALID', '原片读取授权已失效')
  session.readGrant = refreshed.readGrant
  return session.readGrant
}

async function startSample(session: Session, output: FrameSampleOutputV31, order: LookupRequestV31) {
  if (session.reuse) {
    const existing = await lookupSample(session, order)
    if (existing) return existing
  }
  const { assets, caller, source } = session
  const readGrant = await sourceGrant(session)
  const contentType = 'application/octet-stream'
  const maxBytes = frameBundleMaxBytes()
  const grant = await assets.createWriteGrant(caller, { contentType, maxBytes, retentionClass: 'temp' })
  if (grant.contentType !== contentType || grant.maxBytes !== maxBytes || grant.method !== 'PUT') invalid()
  const { url, expiresAt } = grant
  const request: FrameSampleJobRequestV31 = {
    ...order,
    assetVersionId: source.versionId,
    transfer: { readGrants: [readGrant], writeGrant: { url, expiresAt, contentType, maxBytes } },
    output,
  }
  await session.beforeSampleSubmit?.(request)
  const result = await session.media.submitJobFrameSample(request)
  if (result.kind === 'accepted') return result.executionId
  if (result.kind === 'ambiguous') {
    const existing = await lookupSample(session, order)
    if (existing) return existing
    fail('MEDIA_TIMEOUT', '采样尚未受理')
  }
  fail('MEDIA_INVALID', '中台拒绝采样请求')
}

async function sampleJob(session: Session, output: FrameSampleOutputV31, order: LookupRequestV31) {
  const id = await startSample(session, output, order)
  const job = await waitForSample(session, id)
  session.onSampleReceipt?.({ executionId: job.executionId, usageId: job.usageId, status: job.status })
  if (job.status === 'failed' && job.error?.code === 'POINT_OUT_OF_RANGE') return
  const receipt = job.output
  if (
    job.status !== 'succeeded' ||
    !isFrameBundleMediaOutputV31(receipt) ||
    receipt.sourceObjectVersions[0] !== session.source.versionId
  )
    invalid()
  if (!sameClock(session.probe, receipt) || receipt.durationPts !== session.probe.durationPts) invalid()
  // MP-002 PUT 返回的 writeId 随执行回执持久化。并发提交或进程重启后也按实际写入的原授权归档。
  return registerBundle(session, receipt.objectVersion, receipt)
}

async function registerBundle(session: Session, writeId: string, receipt: FrameBundleMediaOutputV31) {
  const { assets, caller, source } = session
  const { version } = await assets.completeWrite(caller, writeId, {
    sha256: receipt.sha256,
    fileName: 'frames.bin',
  })
  if (
    version.status !== 'ready' ||
    version.versionId === source.versionId ||
    version.contentType !== receipt.contentType ||
    version.sha256 !== receipt.sha256 ||
    version.byteSize !== receipt.byteSize
  )
    invalid()
  return { assetVersionId: version.versionId, sha256: receipt.sha256, byteSize: receipt.byteSize }
}

function sameClock(
  probe: ProbeResultV3,
  value: Pick<ProbeResultV3, 'timeBaseNumerator' | 'timeBaseDenominator'>,
) {
  return (
    probe.timeBaseNumerator === value.timeBaseNumerator &&
    probe.timeBaseDenominator === value.timeBaseDenominator
  )
}

// 继续查单时复用临时版本号，不缓存原片、帧数据或签名 URL。每次仍须重新探测和授权。
async function loadSample(session: Session, output: FrameSampleOutputV31) {
  const order = sampleOrder(session, output)
  const { reuse } = session
  if (!reuse) return sampleJob(session, output, order)
  const key = order.idempotencyKey
  const { samples } = reuse
  const existing = samples.get(key)
  if (existing && existing.expires > Date.now()) return existing.result
  if (samples.size >= 256) samples.delete(samples.keys().next().value!)
  const result = sampleJob(session, output, order)
  samples.set(key, { expires: Date.now() + 300_000, result })
  try {
    return await result
  } catch (error) {
    if (samples.get(key)?.result === result) samples.delete(key)
    throw error
  }
}

async function downloadBundle(session: Session, source: BundleSource) {
  const { caller, assets } = session
  const grant = await issueMediaReadGrant({
    caller,
    platform: assets,
    purpose: 'transfer',
    source: { ...source, ownerNamespace: caller.ownerNamespace },
  })
  if (grant.kind !== 'ok' || grant.readGrant.url === session.readGrant.url) invalid()
  const response = await fetch(grant.readGrant.url, {
    signal: AbortSignal.timeout(30_000),
    redirect: 'error',
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    invalid()
  }
  const bytes = await readBoundedResponseBytes(response, source.byteSize)
  if (
    !bytes ||
    bytes.length !== source.byteSize ||
    createHash('sha256').update(bytes).digest('hex') !== source.sha256
  )
    invalid()
  return bytes
}

async function readBundle(session: Session, source: BundleSource) {
  const { probe } = session
  const bytes = await downloadBundle(session, source)
  const parsed = parseFrameBundleV31(bytes)
  if (!parsed || parsed.manifest.firstPts !== probe.firstPts || !sameClock(probe, parsed.manifest)) invalid()
  return parsed
}

function* sampleRequests(
  ranges: readonly AnalyzeRange[],
  policy: (typeof modes)[Mode],
  clock: { durationMs: number; originMs: number },
  initial: boolean,
  maxFrames: number,
): Generator<FrameSampleOutputV31> {
  const { durationMs, originMs } = clock
  const span = maxFrames * policy.minIntervalMs
  for (const range of ranges) {
    const start = Math.max(0, originMs + Math.max(0, Math.trunc(range.startMs)))
    const end = originMs + Math.min(durationMs, Math.trunc(range.endMs))
    for (let startMs = start; startMs < end; startMs += span) {
      yield {
        format: 'frame-bundle',
        startMs,
        endMs: Math.min(end, startMs + span),
        ...policy,
        maxFrames,
        maxEdge: 640,
        quality: 90,
        ...(initial && durationMs >= 300 ? { cutDetection: { rate: 5, size: 32, threshold: 0.22 } } : {}),
      }
    }
  }
}

export function createSampler(session: Session, mode: Mode, durationMs: number, maxFrames: 8 | 90 = 90) {
  const { firstPts, timeBaseNumerator, timeBaseDenominator } = session.probe
  const originMs = Math.round((firstPts * timeBaseNumerator * 1000) / timeBaseDenominator)
  if (!Number.isSafeInteger(originMs + durationMs)) invalid()
  const seen = new Map<string, number>()
  const visited = new Set<number>()
  const cuts = new Set<number>()
  const completed = new Set<string>()

  async function sample(ranges: readonly AnalyzeRange[], original: boolean, initial = false) {
    const policy = modes[original ? 'original' : mode]
    const frames: Frame[] = []
    const repeats: Repeat[] = []
    for (const output of sampleRequests(ranges, policy, { durationMs, originMs }, initial, maxFrames)) {
      const key = JSON.stringify(output)
      if (completed.has(key)) continue
      const source = await loadSample(session, output)
      if (!source) continue
      const { manifest, jpegs } = await readBundle(session, source)
      if (manifest.frames.length > output.maxFrames) invalid()
      if (initial) for (const cut of manifest.cuts) cuts.add(cut.at)
      collectFrames({ frames, repeats }, output, manifest.frames, jpegs)
      completed.add(key)
    }
    return { frames, repeats }
  }

  function collectFrames(
    result: SampleResult,
    output: FrameSampleOutputV31,
    records: readonly FrameBundleFrameV31[],
    jpegs: readonly Buffer[],
  ) {
    let previous = -1
    for (const [index, frame] of records.entries()) {
      const { frameNumber, sha256: digest } = frame
      if (frame.timestampMs < output.startMs || frame.timestampMs >= output.endMs || frameNumber <= previous)
        invalid()
      const timestampMs = frame.timestampMs - originMs
      previous = frameNumber
      if (visited.has(frameNumber)) continue
      visited.add(frameNumber)
      const sameAsMs = seen.get(digest)
      if (sameAsMs === undefined) {
        result.frames.push({ timestampMs, digest, jpeg: jpegs[index]! })
        seen.set(digest, timestampMs)
      } else result.repeats.push({ timestampMs, sameAsMs })
    }
  }
  return { cuts, sample }
}

export async function inspectVideo<T>(
  input: Inspection,
  mode: Mode,
  processEvidence: (e: Evidence) => Promise<T>,
): Promise<T> {
  const { probe, duration, durationMs, readGrant } = await probeVideoSize(input)
  const sampling = createSampler({ ...input, probe, readGrant }, mode, durationMs)
  const initial = await sampling.sample([{ startMs: 0, endMs: durationMs }], false, true)
  if (!initial.frames.length) fail('MEDIA_INVALID', '原片未采到有效画面')
  return processEvidence({
    duration,
    durationMs,
    width: probe.width,
    height: probe.height,
    ...initial,
    cuts: [...sampling.cuts].sort((a, b) => a - b),
    detailed: mode === 'detailed',
    canReview: mode !== 'original',
    sample: sampling.sample,
  })
}
