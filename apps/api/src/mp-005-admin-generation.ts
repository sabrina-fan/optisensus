import { parseVideoControls, type VideoControls } from './mp-005-video-controls.ts'
import {
  MP005_GENERATION_ASPECT_RATIO,
  MP005_GENERATION_KINDS,
  MP005_GENERATION_RESOLUTION,
  MP005_GENERATION_ROLES,
  MP005_PATTERNS,
  hasExactKeys,
  isRecord,
  matchesPattern,
} from './mp-005-contract-base.ts'

type ModelGenerationKind = (typeof MP005_GENERATION_KINDS)[number]
type ModelGenerationRole = (typeof MP005_GENERATION_ROLES)[number]

type ModelGenerationWorkflowConfigInput = {
  readonly key: string
  readonly versions: readonly string[]
}

export type ModelGenerationConfigInput = {
  readonly videoControls?: VideoControls
  readonly kinds: readonly ModelGenerationKind[]
  readonly aspectRatios: readonly string[]
  readonly resolutions: readonly string[]
  readonly maxCount: number
  readonly referenceRoles: readonly ModelGenerationRole[]
  readonly maxReferences: number
  readonly workflows: readonly ModelGenerationWorkflowConfigInput[]
}

const GENERATION_CONFIG_ALLOWED = new Set([
  'kinds',
  'aspectRatios',
  'resolutions',
  'maxCount',
  'referenceRoles',
  'maxReferences',
  'workflows',
  'videoControls',
])

export function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function parseUniqueArray<T extends string>(
  value: unknown,
  maxItems: number,
  parse: (item: unknown) => T | undefined,
  minItems = 0,
): T[] | undefined {
  if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) return undefined
  const seen = new Set<string>()
  const items: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined || seen.has(parsed)) return undefined
    seen.add(parsed)
    items.push(parsed)
  }
  return items
}

function parseGenerationKind(value: unknown): ModelGenerationKind | undefined {
  return (MP005_GENERATION_KINDS as readonly unknown[]).includes(value)
    ? (value as ModelGenerationKind)
    : undefined
}

function parseGenerationRole(value: unknown): ModelGenerationRole | undefined {
  return (MP005_GENERATION_ROLES as readonly unknown[]).includes(value)
    ? (value as ModelGenerationRole)
    : undefined
}

function parseGenerationRatio(value: unknown): string | undefined {
  return typeof value === 'string' && MP005_GENERATION_ASPECT_RATIO.test(value) ? value : undefined
}

function parseGenerationResolution(value: unknown): string | undefined {
  return typeof value === 'string' && MP005_GENERATION_RESOLUTION.test(value) ? value : undefined
}

function parseWorkflowKey(value: unknown): string | undefined {
  return matchesPattern(value, MP005_PATTERNS.profileKey) ? value : undefined
}

function parseGenerationWorkflows(value: unknown): ModelGenerationWorkflowConfigInput[] | undefined {
  if (!Array.isArray(value) || value.length > 16) return undefined
  const seen = new Set<string>()
  const workflows: ModelGenerationWorkflowConfigInput[] = []
  for (const item of value) {
    if (!isRecord(item) || !hasExactKeys(item, ['key', 'versions'])) return undefined
    const key = parseWorkflowKey(item.key)
    const versions = parseUniqueArray(item.versions, 16, parseWorkflowKey, 1)
    if (key === undefined || seen.has(key) || versions === undefined) return undefined
    seen.add(key)
    workflows.push({ key, versions })
  }
  return workflows
}

function isGenerationConfigShape(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !Object.hasOwn(value, 'kinds')) return false
  return Object.keys(value).every((key) => GENERATION_CONFIG_ALLOWED.has(key))
}

function parseGenerationConfigParts(value: Record<string, unknown>) {
  return {
    kinds: parseUniqueArray(value.kinds, 3, parseGenerationKind, 1),
    aspectRatios:
      value.aspectRatios === undefined ? [] : parseUniqueArray(value.aspectRatios, 16, parseGenerationRatio),
    resolutions:
      value.resolutions === undefined
        ? []
        : parseUniqueArray(value.resolutions, 16, parseGenerationResolution),
    maxCount: value.maxCount === undefined ? 1 : value.maxCount,
    referenceRoles:
      value.referenceRoles === undefined
        ? []
        : parseUniqueArray(value.referenceRoles, 6, parseGenerationRole),
    maxReferences: value.maxReferences === undefined ? 0 : value.maxReferences,
    workflows: value.workflows === undefined ? [] : parseGenerationWorkflows(value.workflows),
  }
}

export function parseGenerationConfigInput(
  value: unknown,
  provider?: unknown,
): ModelGenerationConfigInput | undefined {
  if (!isGenerationConfigShape(value)) return undefined
  const parts = parseGenerationConfigParts(value)
  const videoControls = parseVideoControls(value.videoControls, parts.kinds)
  if (value.videoControls !== undefined && !videoControls) return
  const lists = [parts.kinds, parts.aspectRatios, parts.resolutions, parts.referenceRoles, parts.workflows]
  if (lists.some((item) => item === undefined)) return undefined
  if (
    !isIntInRange(parts.maxCount, 1, 10) ||
    !isIntInRange(parts.maxReferences, 0, provider === 'jimeng' ? 12 : 8)
  )
    return undefined
  return {
    ...(videoControls && { videoControls }),
    kinds: parts.kinds as ModelGenerationKind[],
    aspectRatios: parts.aspectRatios as string[],
    resolutions: parts.resolutions as string[],
    maxCount: parts.maxCount,
    referenceRoles: parts.referenceRoles as ModelGenerationRole[],
    maxReferences: parts.maxReferences,
    workflows: parts.workflows as ModelGenerationWorkflowConfigInput[],
  }
}
