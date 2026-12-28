import { taskMoney } from './jm-cny.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isNonNegativeNumber,
  isPositiveInt,
  parseOptionalText,
  parseOptionalVersion,
} from './narration-parse-primitives.ts'
import type { JmTaskSummary } from './narration-types.ts'

function isTaskSummaryIdentity(record: JsonRecord): boolean {
  return (
    isNonEmptyText(record.id, 128) &&
    isNonEmptyText(record.projectId, 128) &&
    isNonEmptyText(record.name, 80) &&
    isNonEmptyText(record.kind, 64) &&
    isNonNegativeInt(record.scriptLength) &&
    isNonNegativeInt(record.sceneLength)
  )
}

function isTaskSummaryNumbers(record: JsonRecord): boolean {
  return (
    isFiniteNumber(record.speed) &&
    (record.credit_budget == null || isPositiveInt(record.credit_budget)) &&
    isNonNegativeNumber(record.budget) &&
    isNonNegativeNumber(record.spent) &&
    isPositiveInt(record.version)
  )
}

function isTaskSummaryMedia(record: JsonRecord, media: JsonRecord): boolean {
  return (
    typeof media.person === 'boolean' &&
    typeof media.voice === 'boolean' &&
    isNonEmptyText(record.createdAt, 64) &&
    isNonEmptyText(record.updatedAt, 64)
  )
}

function parseTaskSummaryOptional(record: JsonRecord) {
  const libraryId = parseOptionalText(record.libraryId, 128)
  const libraryName = parseOptionalText(record.libraryName, 200)
  const modelProfileKey = parseOptionalText(record.modelProfileKey, 128)
  const modelConfigVersion = parseOptionalVersion(record.modelConfigVersion)
  if (
    libraryId === undefined ||
    libraryName === undefined ||
    modelProfileKey === undefined ||
    modelConfigVersion === undefined
  ) {
    return undefined
  }
  const round = parseSummaryRound(record)
  if (!round) return undefined
  return { libraryId, libraryName, modelProfileKey, modelConfigVersion, ...round }
}

function parseSummaryRound(
  record: JsonRecord,
): Pick<JmTaskSummary, 'round_number' | 'round_key'> | undefined {
  const roundNumber =
    record.round_number === undefined
      ? 1
      : isPositiveInt(record.round_number)
        ? record.round_number
        : undefined
  const roundKey =
    record.round_key === undefined
      ? 'r1'
      : isNonEmptyText(record.round_key, 128)
        ? record.round_key
        : undefined
  if (roundNumber === undefined || roundKey === undefined) return undefined
  return { round_number: roundNumber, round_key: roundKey }
}

export function parseTaskSummary(value: unknown): JmTaskSummary | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const mediaRecord = asRecord(record.media)
  const optional = parseTaskSummaryOptional(record)
  if (!mediaRecord || !optional) return undefined
  if (
    !isTaskSummaryIdentity(record) ||
    !isTaskSummaryNumbers(record) ||
    !isTaskSummaryMedia(record, mediaRecord)
  ) {
    return undefined
  }
  return {
    id: record.id as string,
    projectId: record.projectId as string,
    name: record.name as string,
    kind: record.kind as string,
    scriptLength: record.scriptLength as number,
    sceneLength: record.sceneLength as number,
    speed: record.speed as number,
    ...taskMoney(record),
    budget: record.budget as number,
    credit_budget: isPositiveInt(record.credit_budget) ? record.credit_budget : null,
    spent: record.spent as number,
    version: record.version as number,
    ...optional,
    media: { person: mediaRecord.person as boolean, voice: mediaRecord.voice as boolean },
    createdAt: record.createdAt as string,
    updatedAt: record.updatedAt as string,
  }
}
