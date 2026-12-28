export const MP005_GENERATION_KINDS = ['image', 'video', 'workflow'] as const
export const MP005_GENERATION_ROLES = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
  'mask',
] as const
export const MP005_GENERATION_ASPECT_RATIO = /^(?:adaptive|[1-9][0-9]{0,2}:[1-9][0-9]{0,2})$/u
export const MP005_GENERATION_RESOLUTION = /^[1-9][0-9]{0,3}p$/u
export const MP005_GENERATION_ASSET_URI = /^asset:\/\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
export const MP005_MEDIA_TYPE = /^(audio|image|video)\/[a-z0-9][a-z0-9.+-]{0,63}$/u
export const MP005_GENERATION_LIMITS = {
  maxCount: 10,
  maxReferences: 8,
  maxArtifactBytes: 10_000_000_000,
  maxDimension: 16_384,
  maxDurationMs: 3_600_000,
} as const

export const MP005_PATTERNS = {
  purpose: /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u,
  profileKey: /^[A-Za-z0-9._:-]{1,128}$/u,
  provider: /^[a-z][a-z0-9-]{0,31}$/u,
  modelId: /^[A-Za-z0-9._:/@-]{1,128}$/u,
  capability: /^[a-z][a-z0-9._-]{0,63}$/u,
  parameterName: /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u,
  digest: /^[0-9a-f]{64}$/u,
  traceId: /^[A-Za-z0-9._:-]{1,64}$/u,
  usageId: /^usage_[A-Za-z0-9._:-]{1,122}$/u,
} as const

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function primitiveJson(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

export function isJsonValue(value: unknown, depth = 0): boolean {
  if (depth > 64) return false
  if (primitiveJson(value)) return true
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1))
  if (!isRecord(value)) return false
  return Object.values(value).every((item) => isJsonValue(item, depth + 1))
}

export function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key))
}

export function matchesPattern(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

const projectOnlyInputs = [
  'ocr',
  'generation',
  'depth',
  'mediaTool',
  'assetVersionId',
  'audioUrl',
  'realtime',
]

// The workspace endpoint has no project identity. Only project-scoped routes can resolve media.
export function acceptsWorkspaceInput(input: Record<string, unknown>): boolean {
  if (projectOnlyInputs.some((key) => Object.hasOwn(input, key))) return false
  if (!Object.hasOwn(input, 'messages')) return true
  return (
    Array.isArray(input.messages) &&
    input.messages.every(
      (message: unknown) =>
        isRecord(message) && (typeof message.content === 'string' || message.content == null),
    )
  )
}

export function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}
