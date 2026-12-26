import { asRecord, type JsonRecord } from './identity-client.ts'
import { isNonEmptyText, isNonNegativeInt, isPositiveInt } from './narration-parse-primitives.ts'
import type {
  JmGenerationReference,
  JmGenerationReferenceLabel,
  JmGenerationReferenceRole,
} from './jm-generation-types.ts'

const REFERENCE_ROLES: readonly JmGenerationReferenceRole[] = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
]
const REFERENCE_LABELS: readonly JmGenerationReferenceLabel[] = [
  'person',
  'voice',
  'tail_frame',
  'previous_segment',
  'product',
  'location',
  'wardrobe',
  'first_segment_wardrobe',
]
const REFERENCE_TEXT_META = [
  ['referenceId', 128],
  ['extractionId', 128],
  ['holderId', 256],
  ['sourceVersionId', 128],
  ['cropVersion', 128],
] as const

type TextMetaKey = (typeof REFERENCE_TEXT_META)[number][0]
type ReferenceBase = Pick<
  JmGenerationReference,
  'role' | 'label' | 'platformVersionId' | 'digest' | 'mediaType'
>
type ReferenceMeta = Pick<
  JmGenerationReference,
  'referenceId' | 'referenceRevision' | 'extractionId' | 'holderId' | 'sourceVersionId' | 'cropVersion'
>
type OptionalResult<T> = { ok: true; value: T | null } | { ok: false }

function oneOf<T extends string>(value: unknown, values: readonly T[]): T | undefined {
  return values.find((item) => item === value)
}

function optionalText(record: JsonRecord, key: TextMetaKey, max: number): OptionalResult<string> {
  if (record[key] === undefined) return { ok: true, value: null }
  return isNonEmptyText(record[key], max) ? { ok: true, value: record[key] as string } : { ok: false }
}

function optionalPositiveInt(record: JsonRecord, key: string): OptionalResult<number> {
  if (record[key] === undefined) return { ok: true, value: null }
  return isPositiveInt(record[key]) ? { ok: true, value: record[key] as number } : { ok: false }
}

function optionalSegmentIndex(value: unknown): OptionalResult<number> {
  if (value === undefined) return { ok: true, value: null }
  return isNonNegativeInt(value) ? { ok: true, value: value as number } : { ok: false }
}

function parseReferenceMeta(record: JsonRecord): ReferenceMeta | undefined {
  const meta: ReferenceMeta = {}
  for (const [key, max] of REFERENCE_TEXT_META) {
    const parsed = optionalText(record, key, max)
    if (!parsed.ok) return undefined
    if (parsed.value !== null) meta[key] = parsed.value
  }
  const revision = optionalPositiveInt(record, 'referenceRevision')
  if (!revision.ok) return undefined
  if (revision.value !== null) meta.referenceRevision = revision.value
  return meta
}

function parseReferenceBase(record: JsonRecord): ReferenceBase | undefined {
  const role = oneOf(record.role, REFERENCE_ROLES)
  const label = oneOf(record.label, REFERENCE_LABELS)
  if (
    !role ||
    !label ||
    !isNonEmptyText(record.platformVersionId, 128) ||
    !isNonEmptyText(record.digest, 256) ||
    !isNonEmptyText(record.mediaType, 128)
  ) {
    return undefined
  }
  return {
    role,
    label,
    platformVersionId: record.platformVersionId as string,
    digest: record.digest as string,
    mediaType: record.mediaType as string,
  }
}

function parseReference(value: unknown): JmGenerationReference | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const base = parseReferenceBase(record)
  if (!base) return undefined
  const segmentIndex = optionalSegmentIndex(record.segmentIndex)
  const meta = parseReferenceMeta(record)
  if (!segmentIndex.ok || meta === undefined) return undefined
  return {
    ...base,
    ...(segmentIndex.value === null ? {} : { segmentIndex: segmentIndex.value }),
    ...meta,
  }
}

export function parseReferences(value: unknown): JmGenerationReference[] | undefined {
  if (!Array.isArray(value)) return undefined
  const references: JmGenerationReference[] = []
  for (const item of value) {
    const reference = parseReference(item)
    if (!reference) return undefined
    references.push(reference)
  }
  return references
}
