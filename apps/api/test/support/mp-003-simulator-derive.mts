import { createHash } from 'node:crypto'
import type { MediaTransferSpecV3 } from '../../src/mp-003-contract.ts'
import { localGrant } from './mp-003-simulator-grants.mts'
import { markFailed, settleSuccess, viewOf } from './mp-003-simulator-model.mts'
import { checkContext, isRecord, isTerminalStatus } from './mp-003-simulator-shared.mts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import type {
  SimulatorClaims,
  SimulatedExecution,
  DeriveFixture,
  ProbeFixture,
  SimulatedRequest,
  Row,
} from './mp-003-simulator-types.mts'

function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function readSource(read: MediaTransferSpecV3['readGrants'][number], options: RequestInit) {
  const source = await fetch(localGrant(read.url), options)
  if (!source.ok) {
    await source.body?.cancel()
    return false
  }
  const input = Buffer.from(await source.arrayBuffer())
  return input.length === read.byteSize && digest(input) === read.sha256
}

function verifiedWrite(result: unknown, bytes: Buffer, sha256: string) {
  if (!isRecord(result) || typeof result.writeId !== 'string' || !result.writeId) return
  if (result.byteSize === bytes.length && result.sha256 === sha256) return result.writeId
  return undefined
}

async function transferBytes(transfer: MediaTransferSpecV3, bytes: Buffer, active: () => boolean) {
  const read = transfer.readGrants[0]!
  const write = transfer.writeGrant
  const sha256 = digest(bytes)
  if (!bytes.length || bytes.length > write.maxBytes || sha256 === read.sha256) return
  const options = { signal: AbortSignal.timeout(3000), redirect: 'error' as const }
  if (!(await readSource(read, options)) || !active()) return
  const response = await fetch(localGrant(write.url), {
    ...options,
    method: 'PUT',
    headers: { 'Content-Type': write.contentType },
    body: new Uint8Array(bytes),
  })
  if (!response.ok) {
    await response.body?.cancel()
    return
  }
  const result: unknown = await response.json()
  const objectVersion = verifiedWrite(result, bytes, sha256)
  if (!objectVersion) return
  return {
    byteSize: bytes.length,
    sha256,
    contentType: write.contentType,
    objectVersion,
    sourceObjectVersions: [read.objectVersion],
  }
}

export function deriveKey(id: string, output: DeriveFixture['output']) {
  return JSON.stringify('startMs' in output ? [id, output.format, output.startMs, output.endMs] : [id, 'wav'])
}

export function requiresDerivedWrite(
  state: SimulatorState,
  request: SimulatedRequest,
): request is Extract<SimulatedRequest, { operation: 'media.trim' | 'media.audio-extract' }> {
  return (
    request.operation === 'media.trim' ||
    (state.allowLoopbackHttpGrants &&
      request.operation === 'media.audio-extract' &&
      request.output.format === 'wav')
  )
}

export function authorizedJob(
  state: SimulatorState,
  request: SimulatedRequest,
  claims: SimulatorClaims | null,
) {
  if (requiresDerivedWrite(state, request) && !claims) return false
  return checkContext(request.context, claims)
}

function validTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function missingTrack(probe: ProbeFixture, format: DeriveFixture['output']['format']) {
  if (format === 'wav' && !probe.hasAudio) return 'SIMULATED_AUDIO_MISSING'
  if (format === 'mp4' && (!probe.width || !probe.height || !probe.videoCodec))
    return 'SIMULATED_VIDEO_MISSING'
  return undefined
}

function metadata(probe: ProbeFixture | undefined, output: DeriveFixture['output']) {
  if (!probe) return 'SIMULATED_PROBE_MISSING'
  const { durationPts, timeBaseNumerator, timeBaseDenominator, width, height } = probe
  if (!validTime(durationPts) || !validTime(timeBaseNumerator) || !validTime(timeBaseDenominator))
    return 'SIMULATED_PROBE_MISSING'
  const missing = missingTrack(probe, output.format)
  if (missing) return missing
  if (!('startMs' in output)) return { durationPts, timeBaseNumerator, timeBaseDenominator }
  if (
    BigInt(output.endMs) * BigInt(timeBaseDenominator) >
    BigInt(durationPts) * BigInt(timeBaseNumerator) * 1000n
  )
    return 'SIMULATED_RANGE_EXCEEDED'
  return {
    durationPts: output.endMs - output.startMs,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    ...(output.format === 'mp4' ? { width, height } : {}),
  }
}

const pending = new WeakMap<SimulatedExecution, Promise<Row>>()

async function publish(
  state: SimulatorState,
  execution: SimulatedExecution,
  transfer: MediaTransferSpecV3,
  bytes: Buffer,
  details: Row,
) {
  const active = () =>
    !isTerminalStatus(execution.status) &&
    !state.lostGrants.has(execution.executionId) &&
    execution.request.transfer === transfer &&
    Date.parse(execution.authorizationExpiresAt) > Date.now()
  if (!active()) return viewOf(execution)
  const uploaded = await transferBytes(transfer, bytes, active).catch(() => undefined)
  if (!active()) return viewOf(execution)
  if (!uploaded) return markFailed(state, execution, 'SIMULATED_TRANSFER_FAILED')
  return settleSuccess(state, execution, { ...uploaded, ...details })
}

export async function applyDeriveFixture(
  state: SimulatorState,
  execution: SimulatedExecution,
  resume = false,
) {
  const { request, assetVersionId } = execution
  if (!requiresDerivedWrite(state, request)) return
  const output = request.operation === 'media.trim' ? request.output : { format: 'wav' as const }
  const fixture = state.deriveFixtures.get(deriveKey(assetVersionId, output))
  if (!resume && fixture?.hold) return viewOf(execution)
  const details = metadata(state.probes.get(assetVersionId), output)
  if (typeof details === 'string') return markFailed(state, execution, details)
  if (!state.allowLoopbackHttpGrants || !fixture)
    return markFailed(state, execution, 'SIMULATED_FIXTURE_MISSING')
  return publishOnce(execution, () =>
    publish(state, execution, request.transfer, fixture.bytes, { format: output.format, ...details }),
  )
}

async function publishOnce(execution: SimulatedExecution, run: () => Promise<Row>) {
  const existing = pending.get(execution)
  if (existing) return existing
  const task = run()
  pending.set(execution, task)
  try {
    return await task
  } finally {
    pending.delete(execution)
  }
}
