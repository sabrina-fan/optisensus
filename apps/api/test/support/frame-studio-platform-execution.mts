import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { MP003_CONTRACT, requestSemanticDigest, validateFrameRequestV2 } from '../../src/mp-003-contract.ts'
import {
  extractFrameJpeg,
  inspectVideo,
  scaledOutputDimensions,
  type VideoProbeData,
} from './frame-studio-ffmpeg.mts'
import {
  appendEvent,
  contextMatches,
  keyOf,
  verifyToken,
  workerUploadJpeg,
} from './frame-studio-platform-auth.mts'
import { sendJson, sendProblem } from './frame-studio-platform-http-utils.mts'
import { normalizedForValidation } from './mp-003-simulator-grants.mts'
import type {
  ExecutionFault,
  ExecutionRecord,
  FrameRequest,
  OutputMutation,
  PlatformState,
} from './frame-studio-platform-state.mts'

function selectFrame(
  data: VideoProbeData,
  request: FrameRequest,
): { index: number; frame: VideoProbeData['frames'][number] } | undefined {
  if (request.selection.strategy !== 'timestamp' || request.selection.point === undefined) return undefined
  const point = request.selection.point
  const pointLeftScale = BigInt(point.timeBaseNumerator) * BigInt(data.timeBaseDenominator)
  const frameLeftScale = BigInt(point.timeBaseDenominator) * BigInt(data.timeBaseNumerator)
  const target = BigInt(point.pts) * pointLeftScale
  for (const [index, frame] of data.frames.entries()) {
    const start = BigInt(frame.pts - data.firstPts) * frameLeftScale
    const end = BigInt(frame.end - data.firstPts) * frameLeftScale
    if (target >= start && target < end) return { index, frame }
  }
  return undefined
}

function displayDimensions(data: VideoProbeData): { width: number; height: number } {
  const swap = data.rotation === 90 || data.rotation === 270
  return swap ? { width: data.height, height: data.width } : { width: data.width, height: data.height }
}

function targetDimensions(
  data: VideoProbeData,
  output: FrameRequest['output'],
): { width: number; height: number } {
  const display = displayDimensions(data)
  if (output.sizing.mode === 'long-edge') {
    return scaledOutputDimensions(display.width, display.height, output.sizing.maxLongEdge ?? 1280)
  }
  if (output.sizing.mode === 'box') {
    return {
      width: Math.min(display.width, output.sizing.maxWidth ?? display.width),
      height: Math.min(display.height, output.sizing.maxHeight ?? display.height),
    }
  }
  return display
}

type MutationFn = (
  output: Record<string, unknown>,
  frameCount: number,
  selectedIndex: number,
) => Record<string, unknown>

const OUTPUT_MUTATIONS: Partial<Record<OutputMutation, MutationFn>> = {
  wrong_frame: (output, frameCount, selectedIndex) => {
    const other = selectedIndex === 0 ? Math.min(1, frameCount - 1) : 0
    const actual = output.actual as { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
    return { ...output, actual: { ...actual, pts: actual.pts + (other === selectedIndex ? 0 : 12500) } }
  },
  wrong_source: (output) => ({
    ...output,
    sourceObjectVersion: `${String(output.sourceObjectVersion)}-other`,
  }),
  unproven_actual: (output) => {
    const { actual: _dropped, ...rest } = output
    return rest
  },
  wrong_sha: (output) => ({ ...output, sha256: '0'.repeat(64) }),
  wrong_size: (output) => ({ ...output, byteSize: Number(output.byteSize) + 1 }),
  wrong_dims: (output) => ({ ...output, width: Number(output.width) + 1 }),
  oversize: (output) => ({ ...output, byteSize: 9 * 1024 * 1024 }),
  format_invalid: (output) => ({ ...output, contentType: 'image/png' }),
}

function mutatedOutput(
  mutation: OutputMutation,
  output: Record<string, unknown>,
  frameCount: number,
  selectedIndex: number,
): Record<string, unknown> | undefined {
  if (mutation === 'missing_output') return undefined
  const mutate = OUTPUT_MUTATIONS[mutation]
  return mutate ? mutate(output, frameCount, selectedIndex) : output
}

export async function completeExecution(
  _state: PlatformState,
  execution: ExecutionRecord,
  output: Record<string, unknown> | undefined,
): Promise<void> {
  if (execution.status === 'succeeded' || execution.status === 'failed' || execution.status === 'cancelled')
    return
  execution.status = 'succeeded'
  execution.progress = 100
  if (output === undefined) delete execution.output
  else execution.output = output
  execution.usageState = 'settled'
  appendEvent(execution, 'succeeded', { progress: 100, ...(output === undefined ? {} : { output }) })
}

export function failRecord(
  _state: PlatformState,
  execution: ExecutionRecord,
  code: string,
  retryable = false,
): void {
  if (execution.status === 'succeeded' || execution.status === 'failed' || execution.status === 'cancelled')
    return
  execution.status = 'failed'
  execution.error = { code, retryable, traceId: randomUUID() }
  execution.usageState = 'released'
  appendEvent(execution, 'failed', { error: execution.error })
}

async function waitExecutionDelay(state: PlatformState, fault: ExecutionFault | undefined): Promise<void> {
  const delay = fault?.delayMs ?? (state.executionDelayMs > 0 ? state.executionDelayMs : 15)
  if (state.executionDelayMs > 0 || fault?.delayMs !== undefined) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, delay)))
  }
}

async function putWriteGrantOutput(
  request: FrameRequest,
  bytes: Buffer,
): Promise<{ versionId: string; byteSize: number; sha256: string } | undefined> {
  try {
    const response = await fetch(request.transfer.writeGrant.url, {
      method: 'PUT',
      headers: { 'Content-Type': request.transfer.writeGrant.contentType },
      body: bytes as unknown as BodyInit,
    })
    if (!response.ok) return undefined
    const payload = (await response.json()) as { writeId?: unknown }
    if (typeof payload.writeId !== 'string' || payload.writeId.length === 0) return undefined
    return {
      versionId: payload.writeId,
      byteSize: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }
  } catch {
    return undefined
  }
}

async function uploadExecutionOutput(
  state: PlatformState,
  request: FrameRequest,
  bytes: Buffer,
): Promise<{ versionId: string; byteSize: number; sha256: string } | undefined> {
  if (state.outputViaWriteGrant) return putWriteGrantOutput(request, bytes)
  try {
    return await workerUploadJpeg(state, String(request.context.namespace), bytes)
  } catch {
    return undefined
  }
}

async function executeWithSource(
  state: PlatformState,
  execution: ExecutionRecord,
  request: FrameRequest,
  sourcePath: string,
): Promise<void> {
  const data = await inspectVideo(sourcePath)
  const selected = selectFrame(data, request)
  if (selected === undefined) {
    failRecord(state, execution, 'FRAME_UNAVAILABLE')
    return
  }
  const dims = targetDimensions(data, request.output)
  const workDir = await mkdtemp(join(tmpdir(), 'frame-studio-out-'))
  const outputPath = join(workDir, 'frame.jpg')
  const bytes = await extractFrameJpeg({
    sourcePath,
    frameIndex: selected.index,
    width: dims.width,
    height: dims.height,
    qualityPercent: request.output.quality ?? 88,
    outputPath,
  })
  const mutation = state.outputMutation
  const outputBytes = mutation === 'undecodable' ? Buffer.from('not-a-jpeg-image') : bytes
  const uploaded = await uploadExecutionOutput(state, request, outputBytes)
  if (uploaded === undefined) {
    failRecord(state, execution, 'DISK_FULL')
    return
  }
  state.uploads.push({ executionId: execution.executionId, versionId: uploaded.versionId })
  execution.progress = 80
  appendEvent(execution, 'progress', { progress: 80 })
  const rawOutput: Record<string, unknown> = {
    byteSize: uploaded.byteSize,
    sha256: uploaded.sha256,
    contentType: 'image/jpeg',
    actual: {
      pts: selected.frame.pts,
      timeBaseNumerator: 1,
      timeBaseDenominator: data.timeBaseDenominator,
    },
    frameInterval: {
      index: selected.index,
      firstPts: data.firstPts,
      endPts: selected.frame.end,
    },
    sourceObjectVersion: request.assetVersionId,
    objectVersion: uploaded.versionId,
    width: dims.width,
    height: dims.height,
  }
  const output = mutatedOutput(mutation, rawOutput, data.frames.length, selected.index)
  await completeExecution(state, execution, output)
  if (state.outputMutation !== 'none') state.outputMutation = 'none'
}

async function runExecution(state: PlatformState, execution: ExecutionRecord): Promise<void> {
  const fault = state.executionFaults.shift()
  const gate = state.executionGates.get(execution.idempotencyKey)
  if (gate) await gate
  await waitExecutionDelay(state, fault)
  if (execution.status === 'cancelled' || execution.cancelRequested) return
  if (fault !== undefined) {
    failRecord(state, execution, fault.code, fault.retryable ?? false)
    return
  }
  const request = execution.request
  const registered = state.sources.get(request.assetVersionId)
  if (registered === undefined) {
    failRecord(state, execution, 'SOURCE_UNAVAILABLE')
    return
  }
  execution.status = 'running'
  execution.progress = 20
  appendEvent(execution, 'progress', { progress: 20 })
  try {
    await executeWithSource(state, execution, request, registered.path)
  } catch {
    failRecord(state, execution, 'DECODE_FAILED')
  }
}

function newExecution(frameRequest: FrameRequest, digest: string): ExecutionRecord {
  const executionId = `exe_${randomUUID()}`
  const usageId = `usage_${randomUUID()}`
  return {
    executionId,
    usageId,
    assetVersionId: frameRequest.assetVersionId,
    idempotencyKey: frameRequest.idempotencyKey,
    requestDigest: digest,
    request: frameRequest,
    status: 'queued',
    progress: 0,
    cancelRequested: false,
    usageState: 'reserved',
    usageTotals: [
      { unit: 'provider_fee_micros', measured: 360, estimated: null, unknownCount: 0 },
      { unit: 'compute_ms', measured: 1200, estimated: null, unknownCount: 0 },
    ],
    events: [],
    createdAt: new Date().toISOString(),
  }
}

async function submitFault(
  state: PlatformState,
  request: IncomingMessage,
): Promise<'before-persist' | 'after-persist' | undefined> {
  const drop = state.submitDrops.shift()
  if (typeof drop !== 'object') return drop
  if (drop.disconnect) request.socket.destroy()
  await drop.hold()
  return drop.disconnect ? 'after-persist' : undefined
}

export async function handleSubmit(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  body: Record<string, unknown> | undefined,
): Promise<void> {
  const claims = verifyToken(state, request, 'media.execute')
  if (claims === null) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  if (
    body === undefined ||
    body.contractVersion !== MP003_CONTRACT.version ||
    validateFrameRequestV2(normalizedForValidation(body, true)).length > 0
  ) {
    sendProblem(response, 400, 'INVALID_REQUEST')
    return
  }
  const frameRequest = body as unknown as FrameRequest
  if (!contextMatches(claims, frameRequest.context)) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  const digest = requestSemanticDigest(frameRequest as unknown as Parameters<typeof requestSemanticDigest>[0])
  const key = keyOf(claims, frameRequest.context, frameRequest.idempotencyKey, frameRequest.operation)
  state.submittedKeys.push(frameRequest.idempotencyKey)
  const drop = await submitFault(state, request)
  const existingId = state.byKey.get(key)
  if (existingId !== undefined) {
    const existing = state.executions.get(existingId)!
    if (existing.requestDigest !== digest) {
      sendProblem(response, 409, 'IDEMPOTENCY_CONFLICT')
      return
    }
    sendJson(response, 202, { executionId: existing.executionId })
    return
  }
  if (drop === 'before-persist') {
    request.socket.destroy()
    return
  }
  const execution = newExecution(frameRequest, digest)
  appendEvent(execution, 'accepted', { status: 'queued', traceId: frameRequest.context.traceId })
  state.executions.set(execution.executionId, execution)
  state.byKey.set(key, execution.executionId)
  if (drop === 'after-persist') {
    request.socket.destroy()
    return
  }
  sendJson(response, 202, { executionId: execution.executionId })
  void runExecution(state, execution)
}
