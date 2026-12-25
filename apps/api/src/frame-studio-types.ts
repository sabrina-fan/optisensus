import { isIdentifier } from './access-policy.js'
import type { FrameMappingContext } from './frame-context.js'
import type { MediaTime } from './mp-003-contract.js'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function intInRange(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

export function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = [...required, ...optional]
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    required.every((key) => Object.hasOwn(value, key))
  )
}

export function nonEmptyString(value: unknown, max = 512): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

const MAPPING_KEYS = [
  'version',
  'timeBaseNumerator',
  'timeBaseDenominator',
  'frameIndex',
  'frameStartPts',
  'frameEndPts',
]
const POINT_KEYS = ['pts', 'timeBaseNumerator', 'timeBaseDenominator']

export function parseStudioMapping(value: unknown): FrameMappingContext | undefined {
  if (!isRecord(value) || !exactKeys(value, MAPPING_KEYS)) return undefined
  if (!isIdentifier(value.version)) return undefined
  if (!intInRange(value.timeBaseNumerator, 1) || !intInRange(value.timeBaseDenominator, 1)) return undefined
  if (!intInRange(value.frameIndex, 0)) return undefined
  if (!intInRange(value.frameStartPts, 0) || !intInRange(value.frameEndPts, 1)) return undefined
  if (value.frameEndPts <= value.frameStartPts) return undefined
  return {
    version: value.version,
    timeBaseNumerator: value.timeBaseNumerator,
    timeBaseDenominator: value.timeBaseDenominator,
    frameIndex: value.frameIndex,
    frameStartPts: value.frameStartPts,
    frameEndPts: value.frameEndPts,
  }
}

export function parseStudioPoint(value: unknown): MediaTime | undefined {
  if (!isRecord(value) || !exactKeys(value, POINT_KEYS)) return undefined
  if (!intInRange(value.pts, 0)) return undefined
  if (!intInRange(value.timeBaseNumerator, 1) || !intInRange(value.timeBaseDenominator, 1)) return undefined
  return {
    pts: value.pts,
    timeBaseNumerator: value.timeBaseNumerator,
    timeBaseDenominator: value.timeBaseDenominator,
  }
}

export type ReadinessBody =
  | {
      readonly kind: 'upload'
      readonly uploadId: string
      readonly mapping?: FrameMappingContext
      readonly requestPoint?: MediaTime
    }
  | {
      readonly kind: 'version'
      readonly assetId: string
      readonly versionId: string
      readonly mapping?: FrameMappingContext
      readonly requestPoint?: MediaTime
    }

function parseOptionalTiming(
  body: Record<string, unknown>,
):
  | { readonly ok: true; readonly mapping?: FrameMappingContext; readonly requestPoint?: MediaTime }
  | { readonly ok: false } {
  const mapping = body.mapping === undefined ? undefined : parseStudioMapping(body.mapping)
  if (body.mapping !== undefined && mapping === undefined) return { ok: false }
  const requestPoint = body.requestPoint === undefined ? undefined : parseStudioPoint(body.requestPoint)
  if (body.requestPoint !== undefined && requestPoint === undefined) return { ok: false }
  return {
    ok: true,
    ...(mapping === undefined ? {} : { mapping }),
    ...(requestPoint === undefined ? {} : { requestPoint }),
  }
}

type OptionalTiming = Extract<ReturnType<typeof parseOptionalTiming>, { readonly ok: true }>

function parseUploadReadiness(
  rest: Record<string, unknown>,
  timing: OptionalTiming,
): ReadinessBody | undefined {
  if (!exactKeys(rest, ['uploadId'], ['mapping', 'requestPoint'])) return undefined
  if (!isIdentifier(rest.uploadId)) return undefined
  return { kind: 'upload', uploadId: rest.uploadId, ...timing }
}

function parseVersionReadiness(
  rest: Record<string, unknown>,
  timing: OptionalTiming,
): ReadinessBody | undefined {
  if (!exactKeys(rest, ['assetId', 'versionId'], ['mapping', 'requestPoint'])) return undefined
  if (!isIdentifier(rest.assetId) || !isIdentifier(rest.versionId)) return undefined
  return { kind: 'version', assetId: rest.assetId, versionId: rest.versionId, ...timing }
}

export function parseReadinessBody(value: unknown): ReadinessBody | undefined {
  if (!isRecord(value)) return undefined
  const explicitKind = value.kind
  if (explicitKind !== undefined && explicitKind !== 'upload' && explicitKind !== 'version') return undefined
  const rest: Record<string, unknown> = { ...value }
  delete rest.kind
  const timing = parseOptionalTiming(rest)
  if (!timing.ok) return undefined
  if (explicitKind !== 'version') {
    const upload = parseUploadReadiness(rest, timing)
    if (upload !== undefined) return upload
  }
  if (explicitKind !== 'upload') return parseVersionReadiness(rest, timing)
  return undefined
}

export function resolvePreviewSecret(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dedicated = env.OPTISENSUS_PREVIEW_TOKEN_SECRET?.trim()
  if (dedicated !== undefined && dedicated.length >= 16) return dedicated
  const session = env.OPTISENSUS_SESSION_SECRET?.trim()
  return session !== undefined && session.length >= 16 ? session : undefined
}
