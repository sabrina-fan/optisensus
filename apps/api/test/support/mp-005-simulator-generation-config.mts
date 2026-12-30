import { invalidRequest, isRecord, validBoundedInt } from './mp-005-simulator-shared.mts'
import type { SimGenerationConfig, SimGenerationKind, SimGenerationRole } from './mp-005-simulator-types.mts'

const KIND_LIST: readonly SimGenerationKind[] = ['image', 'video', 'workflow']
const ROLE_LIST: readonly SimGenerationRole[] = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
  'mask',
]
const RATIO = /^(?:adaptive|[1-9][0-9]{0,2}:[1-9][0-9]{0,2})$/u
const RESOLUTION = /^[1-9][0-9]{0,3}p$/u
const ASSET_URI = /^asset:\/\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const DIGEST = /^[0-9a-f]{64}$/u
const MEDIA = /^(audio|image|video)\/[a-z0-9][a-z0-9.+-]{0,63}$/u

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = new Set([...required, ...optional])
  return (
    Object.keys(value).every((key) => allowed.has(key)) && required.every((key) => Object.hasOwn(value, key))
  )
}

function parseUniqueStrings(
  value: unknown,
  max: number,
  parse: (item: unknown) => string | undefined,
  min = 0,
): string[] | undefined {
  if (!Array.isArray(value) || value.length < min || value.length > max) return undefined
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined || seen.has(parsed)) return undefined
    seen.add(parsed)
    result.push(parsed)
  }
  return result
}

function parseKind(value: unknown): SimGenerationKind | undefined {
  return (KIND_LIST as readonly unknown[]).includes(value) ? (value as SimGenerationKind) : undefined
}

function parseRole(value: unknown): SimGenerationRole | undefined {
  return (ROLE_LIST as readonly unknown[]).includes(value) ? (value as SimGenerationRole) : undefined
}

function parseRatio(value: unknown): string | undefined {
  return typeof value === 'string' && RATIO.test(value) ? value : undefined
}

function parseResolution(value: unknown): string | undefined {
  return typeof value === 'string' && RESOLUTION.test(value) ? value : undefined
}

function parseKey(value: unknown): string | undefined {
  return typeof value === 'string' && KEY.test(value) ? value : undefined
}

function parseWorkflows(value: unknown): { key: string; versions: string[] }[] | undefined {
  if (!Array.isArray(value) || value.length > 16) return undefined
  const seen = new Set<string>()
  const workflows: { key: string; versions: string[] }[] = []
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ['key', 'versions'])) return undefined
    const key = parseKey(item.key)
    const versions = parseUniqueStrings(item.versions, 16, parseKey, 1)
    if (key === undefined || versions === undefined || seen.has(key)) return undefined
    seen.add(key)
    workflows.push({ key, versions })
  }
  return workflows
}

const GENERATION_CONFIG_KEYS = [
  'kinds',
  'aspectRatios',
  'resolutions',
  'maxCount',
  'referenceRoles',
  'maxReferences',
  'workflows',
] as const

function validGenerationConfigKeys(value: Record<string, unknown>): boolean {
  if (!Object.hasOwn(value, 'kinds')) return false
  return Object.keys(value).every((key) => (GENERATION_CONFIG_KEYS as readonly string[]).includes(key))
}

function parseOptionalList(
  value: unknown,
  max: number,
  parse: (item: unknown) => string | undefined,
): string[] | undefined {
  return value === undefined ? [] : parseUniqueStrings(value, max, parse)
}

function parseGenerationParts(value: Record<string, unknown>) {
  return {
    kinds: parseUniqueStrings(value.kinds, 3, parseKind, 1),
    aspectRatios: parseOptionalList(value.aspectRatios, 16, parseRatio),
    resolutions: parseOptionalList(value.resolutions, 16, parseResolution),
    maxCount: value.maxCount === undefined ? 1 : value.maxCount,
    referenceRoles: parseOptionalList(value.referenceRoles, 6, parseRole),
    maxReferences: value.maxReferences === undefined ? 0 : value.maxReferences,
    workflows: value.workflows === undefined ? [] : parseWorkflows(value.workflows),
  }
}

function validGenerationConfigParts(parts: ReturnType<typeof parseGenerationParts>): boolean {
  const listsValid =
    parts.kinds !== undefined &&
    parts.aspectRatios !== undefined &&
    parts.resolutions !== undefined &&
    parts.referenceRoles !== undefined &&
    parts.workflows !== undefined
  if (!listsValid) return false
  return validBoundedInt(parts.maxCount, 1, 10) && validBoundedInt(parts.maxReferences, 0, 8)
}

export function parseGenerationConfigInput(value: unknown): SimGenerationConfig | undefined {
  if (!isRecord(value) || !validGenerationConfigKeys(value)) return undefined
  const parts = parseGenerationParts(value)
  if (!validGenerationConfigParts(parts)) return undefined
  return {
    kinds: parts.kinds as SimGenerationKind[],
    aspectRatios: parts.aspectRatios as string[],
    resolutions: parts.resolutions as string[],
    maxCount: parts.maxCount as number,
    referenceRoles: parts.referenceRoles as SimGenerationRole[],
    maxReferences: parts.maxReferences as number,
    workflows: parts.workflows as { key: string; versions: string[] }[],
  }
}

function validateGenerationSample(value: unknown): void {
  if (!isRecord(value) || !exactKeys(value, ['assetVersionId', 'digest', 'mediaType'])) invalidRequest()
  if (parseKey(value.assetVersionId) === undefined) invalidRequest()
  if (typeof value.digest !== 'string' || !DIGEST.test(value.digest)) invalidRequest()
  if (typeof value.mediaType !== 'string' || !MEDIA.test(value.mediaType)) invalidRequest()
}

function validateGenerationReference(value: unknown): void {
  if (!isRecord(value) || !exactKeys(value, ['role', 'sample'], ['realPerson', 'assetUri'])) invalidRequest()
  if (parseRole(value.role) === undefined) invalidRequest()
  validateGenerationSample(value.sample)
  if (value.realPerson !== undefined && typeof value.realPerson !== 'boolean') invalidRequest()
  if (
    value.assetUri !== undefined &&
    (typeof value.assetUri !== 'string' || !ASSET_URI.test(value.assetUri))
  ) {
    invalidRequest()
  }
}

function validateGenerationWorkflow(value: unknown): void {
  if (!isRecord(value) || !exactKeys(value, ['key', 'version'])) invalidRequest()
  if (parseKey(value.key) === undefined || parseKey(value.version) === undefined) invalidRequest()
}

function validateGenerationReferencesShape(value: unknown): void {
  if (!Array.isArray(value) || value.length > 8) invalidRequest()
  for (const reference of value) validateGenerationReference(reference)
}

function validateGenerationOptions(value: Record<string, unknown>): void {
  if (value.references !== undefined) validateGenerationReferencesShape(value.references)
  if (value.aspectRatio !== undefined && parseRatio(value.aspectRatio) === undefined) invalidRequest()
  if (value.resolution !== undefined && parseResolution(value.resolution) === undefined) invalidRequest()
  if (value.count !== undefined && !validBoundedInt(value.count, 1, 10)) invalidRequest()
  if (value.workflow !== undefined) validateGenerationWorkflow(value.workflow)
}

export function validateGenerationShape(value: unknown): void {
  if (
    !isRecord(value) ||
    !exactKeys(value, ['kind'], ['references', 'aspectRatio', 'resolution', 'count', 'workflow'])
  ) {
    invalidRequest()
  }
  if (parseKind(value.kind) === undefined) invalidRequest()
  validateGenerationOptions(value)
}
