import { diagnosticOf, fail, type HypitResult } from './errors.ts'
import { runFfmpeg, round3, type MediaDeps } from './media-core.ts'

const DEFAULT_RATE = 12
const DEFAULT_THRESHOLD = 0.1
const SAMPLE_SIZE = 32
const SAMPLE_BYTES = SAMPLE_SIZE * SAMPLE_SIZE * 3

export type BoundaryOptions = {
  rate?: number
  threshold?: number
}

type BoundaryCandidate = {
  at: number
  score: number
}

export type BoundariesResult = {
  path: string
  sampleRate: number
  threshold: number
  candidates: BoundaryCandidate[]
}

function validateBoundaryOptions(options: BoundaryOptions): { rate: number; threshold: number } {
  const rate = options.rate ?? DEFAULT_RATE
  const threshold = options.threshold ?? DEFAULT_THRESHOLD
  if (!Number.isFinite(rate) || rate < 1 || rate > 60 || !Number.isInteger(rate)) {
    fail('MEDIA_OUT_OF_RANGE', `采样帧率不合法：${rate}`)
  }
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    fail('MEDIA_OUT_OF_RANGE', `切点阈值不合法：${threshold}`)
  }
  return { rate, threshold }
}

function frameDiffScore(previous: Buffer, next: Buffer): number {
  let total = 0
  for (let index = 0; index < SAMPLE_BYTES; index += 1) {
    total += Math.abs((previous[index] ?? 0) - (next[index] ?? 0))
  }
  return total / (SAMPLE_BYTES * 255)
}

function detectCandidates(raw: Buffer, rate: number, threshold: number): BoundaryCandidate[] {
  const frameCount = Math.floor(raw.length / SAMPLE_BYTES)
  const candidates: BoundaryCandidate[] = []
  for (let index = 1; index < frameCount; index += 1) {
    const previous = raw.subarray((index - 1) * SAMPLE_BYTES, index * SAMPLE_BYTES)
    const next = raw.subarray(index * SAMPLE_BYTES, (index + 1) * SAMPLE_BYTES)
    const score = frameDiffScore(previous, next)
    if (score >= threshold) candidates.push({ at: round3(index / rate), score: round3(score) })
  }
  return candidates
}

async function boundariesUnsafe(
  inputPath: string,
  options: BoundaryOptions,
  deps: MediaDeps,
): Promise<BoundariesResult> {
  const { rate, threshold } = validateBoundaryOptions(options)
  const result = await runFfmpeg(
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-i',
      inputPath,
      '-vf',
      `fps=${rate},scale=${SAMPLE_SIZE}:${SAMPLE_SIZE},format=rgb24`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    deps,
    'ffmpeg 切点采样',
  )
  if (result.stdout.length < SAMPLE_BYTES * 2) fail('MEDIA_INVALID', '媒体帧数不足以检测切点')
  return {
    path: inputPath,
    sampleRate: rate,
    threshold,
    candidates: detectCandidates(result.stdout, rate, threshold),
  }
}

export async function boundaries(
  inputPath: string,
  options: BoundaryOptions,
  deps: MediaDeps,
): Promise<HypitResult<BoundariesResult>> {
  try {
    return { ok: true, ...(await boundariesUnsafe(inputPath, options, deps)) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}
