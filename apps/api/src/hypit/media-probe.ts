import { diagnosticOf, fail, type HypitResult } from './errors.ts'
import { frameTimestamps, inspectMedia, round3, type MediaDeps } from './media-core.ts'

export type ProbeResult = {
  path: string
  duration: number
  hasVideo: boolean
  width: number
  height: number
  frameRate: number
  hasAudio: boolean
}

export type FrameSelection = {
  requestedAt: number
  frameRate: number
  hypit: { frameIndex: number; at: number }
  canvas: { frameIndex: number; at: number }
}

function validateRequestedAt(requestedAt: number): void {
  if (!Number.isFinite(requestedAt) || requestedAt < 0) {
    fail('MEDIA_OUT_OF_RANGE', `取帧时间不合法：${requestedAt}`)
  }
}

export function hypitFrameIndex(times: readonly number[], requestedAt: number): number {
  const index = times.findIndex((value) => value + 1e-6 >= requestedAt)
  if (index < 0) fail('MEDIA_OUT_OF_RANGE', `取帧时间超出媒体范围：${requestedAt}`)
  return index
}

function canvasFrameIndex(requestedAt: number, frameRate: number): number {
  return Math.floor(requestedAt * frameRate + 1e-9)
}

async function probeMediaUnsafe(inputPath: string, deps: MediaDeps): Promise<ProbeResult> {
  const info = await inspectMedia(inputPath, deps)
  return {
    path: inputPath,
    duration: info.durationSeconds,
    hasVideo: true,
    width: info.video.width,
    height: info.video.height,
    frameRate: info.video.frameRate,
    hasAudio: info.audio,
  }
}

export async function probeMedia(inputPath: string, deps: MediaDeps): Promise<HypitResult<ProbeResult>> {
  try {
    return { ok: true, ...(await probeMediaUnsafe(inputPath, deps)) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}

async function compareFrameSelectionUnsafe(
  inputPath: string,
  requestedAt: number,
  deps: MediaDeps,
): Promise<FrameSelection> {
  validateRequestedAt(requestedAt)
  const info = await inspectMedia(inputPath, deps)
  if (requestedAt >= info.durationSeconds) {
    fail('MEDIA_OUT_OF_RANGE', `取帧时间超出媒体范围：${requestedAt}`)
  }
  const times = await frameTimestamps(inputPath, deps)
  const hypitIndex = hypitFrameIndex(times, requestedAt)
  const hypitAt = times[hypitIndex]
  if (hypitAt === undefined) fail('MEDIA_OUT_OF_RANGE', `取帧时间超出媒体范围：${requestedAt}`)
  const canvasIndex = canvasFrameIndex(requestedAt, info.video.frameRate)
  return {
    requestedAt,
    frameRate: info.video.frameRate,
    hypit: { frameIndex: hypitIndex, at: round3(hypitAt) },
    canvas: { frameIndex: canvasIndex, at: round3(canvasIndex / info.video.frameRate) },
  }
}

export async function compareFrameSelection(
  inputPath: string,
  requestedAt: number,
  deps: MediaDeps,
): Promise<HypitResult<FrameSelection>> {
  try {
    return { ok: true, ...(await compareFrameSelectionUnsafe(inputPath, requestedAt, deps)) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}

export async function resolveFrameIndex(
  inputPath: string,
  requestedAt: number,
  deps: MediaDeps,
): Promise<{ info: Awaited<ReturnType<typeof inspectMedia>>; index: number; at: number }> {
  validateRequestedAt(requestedAt)
  const info = await inspectMedia(inputPath, deps)
  if (requestedAt >= info.durationSeconds) {
    fail('MEDIA_OUT_OF_RANGE', `取帧时间超出媒体范围：${requestedAt}`)
  }
  const times = await frameTimestamps(inputPath, deps)
  const index = hypitFrameIndex(times, requestedAt)
  const at = times[index]
  if (at === undefined) fail('MEDIA_OUT_OF_RANGE', `取帧时间超出媒体范围：${requestedAt}`)
  return { info, index, at }
}
