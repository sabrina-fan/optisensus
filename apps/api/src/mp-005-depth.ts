import { accessFail } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { MP005_DEPTH_LIMITS, isRecord, type ModelDepthSubmission } from './mp-005-contract.js'
import { resolveAuthorizedSample, type SampleScope } from './mp-005-sample.js'

type DepthSample = {
  readonly assetVersionId: string
  readonly digest: string
  readonly mediaType: string
}

type ModelDepthFrame = {
  readonly index: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly depth: readonly number[]
}

export type ModelDepthOutput = {
  readonly sample: DepthSample
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly frames: readonly ModelDepthFrame[]
}

export type ModelDepthPlatformInput = {
  readonly depth: {
    readonly sample: DepthSample
    readonly frameCount: number
    readonly frameIntervalMs: number
  }
}

function invalidInput(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

export async function resolveDepthInput(
  store: AssetStore,
  scope: SampleScope,
  submission: ModelDepthSubmission,
): Promise<ModelDepthPlatformInput> {
  const sample = await resolveAuthorizedSample(store, scope, submission.assetId, submission.versionId)
  if (!sample.mediaType.startsWith('video/')) invalidInput()
  return {
    depth: {
      sample,
      frameCount: submission.frameCount,
      frameIntervalMs: submission.frameIntervalMs,
    },
  }
}

function validDimension(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MP005_DEPTH_LIMITS.maxDimension
  )
}

function validDepthValues(value: unknown, expectedLength: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === expectedLength &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item) && item >= 0 && item <= 1)
  )
}

type Dimensions = { readonly width: number; readonly height: number }

function resolveDimensions(value: Record<string, unknown>): Dimensions | undefined {
  const width = value.width
  const height = value.height
  if (!validDimension(width)) return undefined
  if (!validDimension(height)) return undefined
  if (width * height > MP005_DEPTH_LIMITS.maxPixels) return undefined
  return { width, height }
}

function sameDimensions(expected: Dimensions | undefined, actual: Dimensions): boolean {
  if (expected === undefined) return true
  return expected.width === actual.width && expected.height === actual.height
}

function parseFrame(
  value: unknown,
  index: number,
  intervalMs: number,
  dimensions: Dimensions | undefined,
): { readonly frame?: ModelDepthFrame; readonly dimensions?: Dimensions } {
  if (!isRecord(value)) return {}
  if (value.index !== index || value.timeMs !== index * intervalMs) return {}
  const dims = resolveDimensions(value)
  if (dims === undefined) return {}
  if (!sameDimensions(dimensions, dims)) return {}
  if (!validDepthValues(value.depth, dims.width * dims.height)) return {}
  return {
    frame: {
      index,
      timeMs: index * intervalMs,
      width: dims.width,
      height: dims.height,
      depth: [...value.depth],
    },
    dimensions: dimensions ?? dims,
  }
}

function parseOutputSample(value: unknown, expected: DepthSample): DepthSample | undefined {
  if (!isRecord(value)) return undefined
  if (
    value.assetVersionId !== expected.assetVersionId ||
    value.digest !== expected.digest ||
    value.mediaType !== expected.mediaType
  ) {
    return undefined
  }
  return { ...expected }
}

export function parseDepthOutput(
  value: unknown,
  expected: ModelDepthPlatformInput['depth'],
): ModelDepthOutput | undefined {
  if (!isRecord(value)) return undefined
  const sample = parseOutputSample(value.sample, expected.sample)
  if (sample === undefined) return undefined
  if (value.frameCount !== expected.frameCount || value.frameIntervalMs !== expected.frameIntervalMs) {
    return undefined
  }
  if (!Array.isArray(value.frames) || value.frames.length !== expected.frameCount) return undefined
  const frames: ModelDepthFrame[] = []
  let dimensions: Dimensions | undefined
  for (let index = 0; index < expected.frameCount; index += 1) {
    const parsed = parseFrame(value.frames[index], index, expected.frameIntervalMs, dimensions)
    if (parsed.frame === undefined || parsed.dimensions === undefined) return undefined
    dimensions = parsed.dimensions
    frames.push(parsed.frame)
  }
  return {
    sample,
    frameCount: expected.frameCount,
    frameIntervalMs: expected.frameIntervalMs,
    frames,
  }
}
