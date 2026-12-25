import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { inspectVideo, type VideoProbeData } from './frame-studio-ffmpeg.mts'
import { contextMatches, verifyToken } from './frame-studio-platform-auth.mts'
import { isRecord, sendJson, sendProblem } from './frame-studio-platform-http-utils.mts'
import type { PlatformState } from './frame-studio-platform-state.mts'

const PROBE_KEYS = ['contractVersion', 'context', 'assetVersionId', 'source']
const SOURCE_KEYS = ['role', 'url', 'expiresAt', 'sha256', 'byteSize', 'objectVersion']

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function httpUrl(value: unknown): boolean {
  return typeof value === 'string' && /^https?:\/\//u.test(value)
}

function validDate(value: unknown): boolean {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function validSha(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

function positiveSafeInt(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function validProbeSource(source: Record<string, unknown>): boolean {
  const sourceKeys = Object.keys(source)
  if (sourceKeys.some((key) => !SOURCE_KEYS.includes(key)) || sourceKeys.length !== 6) return false
  if (source.role !== 'source') return false
  if (!httpUrl(source.url)) return false
  if (!validDate(source.expiresAt)) return false
  if (!validSha(source.sha256)) return false
  if (!positiveSafeInt(source.byteSize)) return false
  return nonEmptyString(source.objectVersion)
}

function validLocalProbeRequest(body: Record<string, unknown>): boolean {
  const keys = Object.keys(body)
  if (keys.some((key) => !PROBE_KEYS.includes(key))) return false
  if (body.contractVersion !== '0.3.0') return false
  if (!nonEmptyString(body.assetVersionId)) return false
  if (!isRecord(body.context)) return false
  const source = body.source
  if (!isRecord(source)) return false
  return validProbeSource(source)
}

function probePayload(
  state: PlatformState,
  body: Record<string, unknown>,
  data: VideoProbeData,
): Record<string, unknown> {
  const swap = data.rotation === 90 || data.rotation === 270
  const displayWidth = swap ? data.height : data.width
  const displayHeight = swap ? data.width : data.height
  const base: Record<string, unknown> = {
    assetVersionId: body.assetVersionId,
    sourceObjectVersion: (body.source as Record<string, unknown>).objectVersion,
    width: displayWidth,
    height: displayHeight,
    codedWidth: data.codedWidth,
    codedHeight: data.codedHeight,
    rotation: data.rotation,
    firstPts: data.firstPts,
    durationPts: data.durationPts,
    timeBaseNumerator: data.timeBaseNumerator,
    timeBaseDenominator: data.timeBaseDenominator,
    frameRateNumerator: data.frameRateNumerator,
    frameRateDenominator: data.frameRateDenominator,
    endConfirmed: data.endConfirmed,
    hasAudio: data.hasAudio,
    videoCodec: data.videoCodec,
    formatName: data.formatName,
  }
  return { ...base, ...state.probeMutation }
}

async function waitProbeDelay(state: PlatformState): Promise<void> {
  if (state.probeDelayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, state.probeDelayMs))
  }
}

export async function handleProbe(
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
  if (body === undefined || !validLocalProbeRequest(body)) {
    sendProblem(response, 400, 'INVALID_REQUEST')
    return
  }
  if (!contextMatches(claims, body.context as Parameters<typeof contextMatches>[1])) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  const source = body.source as Record<string, unknown>
  const assetVersionId = body.assetVersionId as string
  const registered = state.sources.get(assetVersionId)
  if (registered === undefined) {
    sendProblem(response, 404, 'ASSET_UNAVAILABLE')
    return
  }
  let bytes: Buffer
  try {
    bytes = await readFile(registered.path)
  } catch {
    sendProblem(response, 404, 'ASSET_UNAVAILABLE')
    return
  }
  if (bytes.length !== source.byteSize) {
    sendProblem(response, 422, 'SOURCE_SIZE_MISMATCH')
    return
  }
  if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) {
    sendProblem(response, 422, 'SOURCE_DIGEST_MISMATCH')
    return
  }
  await waitProbeDelay(state)
  let data: VideoProbeData
  try {
    data = await inspectVideo(registered.path)
  } catch {
    sendProblem(response, 422, 'PROBE_FAILED')
    return
  }
  sendJson(response, 200, probePayload(state, body, data))
}
