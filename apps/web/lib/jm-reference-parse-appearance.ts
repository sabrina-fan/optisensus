import { moneyField } from './jm-cny.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import { isNonEmptyText } from './narration-parse-primitives.ts'
import {
  oneOf,
  parseList,
  parseNonEmptyTextFields,
  parseNonNegativeIntFields,
  parseNonNegativeNumberFields,
  parseNullableText,
  parsePositiveIntFields,
} from './jm-reference-parse-primitives.ts'
import { parseReferenceList } from './jm-reference-parse-media.ts'
import type {
  AppearanceBudget,
  AppearanceCopy,
  AppearancePromptHistory,
  AppearanceSegmentMapEntry,
} from './jm-reference-types.ts'

const PROMPT_REASONS = ['edit', 'reset'] as const
const BUDGET_FIELDS = ['source_budget', 'source_spent', 'target_budget', 'target_spent'] as const
const SEGMENT_MAP_FIELDS = ['source_index', 'target_index'] as const
const APPEARANCE_COPY_TEXT_FIELDS = [
  ['copy_id', 128],
  ['source_task_id', 128],
  ['target_task_id', 128],
  ['created_at', 64],
] as const

function parsePromptHistoryRequired(record: JsonRecord) {
  const version = parsePositiveIntFields(record, ['version'] as const)
  const segmentIndex = parseNonNegativeIntFields(record, ['segmentIndex'] as const)
  const reason = oneOf(PROMPT_REASONS, record.reason)
  const at = record.at
  if (!version || !segmentIndex || !reason || !isNonEmptyText(at, 64)) return undefined
  return { version: version.version, segmentIndex: segmentIndex.segmentIndex, reason, at }
}

function parsePromptHistory(value: unknown): AppearancePromptHistory | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const required = parsePromptHistoryRequired(record)
  if (!required) return undefined
  const previousOverride = parseNullableText(record.previousOverride, 14_500)
  const previousPrompt = parseNullableText(record.previousPrompt, 14_500)
  const nextOverride = parseNullableText(record.nextOverride, 14_500)
  if (previousOverride === undefined || previousPrompt === undefined || nextOverride === undefined) {
    return undefined
  }
  return {
    version: required.version,
    segmentIndex: required.segmentIndex,
    previousOverride,
    previousPrompt,
    nextOverride,
    reason: required.reason,
    at: required.at,
  }
}

function parseBudget(value: unknown): AppearanceBudget | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const numbers = parseNonNegativeNumberFields(record, BUDGET_FIELDS)
  const relation = record.relation
  if (!numbers || relation !== 'copied_without_charge') return undefined
  return {
    ...('source_budget_cny' in record
      ? {
          sourceBudgetCny: moneyField(record, 'source_budget'),
          sourceSpentCny: moneyField(record, 'source_spent'),
          targetBudgetCny: moneyField(record, 'target_budget'),
          targetSpentCny: moneyField(record, 'target_spent'),
        }
      : {}),
    sourceBudget: numbers.source_budget,
    sourceSpent: numbers.source_spent,
    targetBudget: numbers.target_budget,
    targetSpent: numbers.target_spent,
    relation: 'copied_without_charge',
  }
}

function parseSegmentMapEntry(value: unknown): AppearanceSegmentMapEntry | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const indexes = parseNonNegativeIntFields(record, SEGMENT_MAP_FIELDS)
  const outfitChanged = record.outfit_changed
  if (!indexes || typeof outfitChanged !== 'boolean') return undefined
  return {
    sourceIndex: indexes.source_index,
    targetIndex: indexes.target_index,
    outfitChanged,
  }
}

function parseAppearanceCopyCore(
  record: JsonRecord,
): { copyId: string; sourceTaskId: string; targetTaskId: string; createdAt: string } | undefined {
  const text = parseNonEmptyTextFields(record, APPEARANCE_COPY_TEXT_FIELDS)
  if (!text || !Array.isArray(record.prompt_history) || !Array.isArray(record.segment_map)) {
    return undefined
  }
  return {
    copyId: text.copy_id,
    sourceTaskId: text.source_task_id,
    targetTaskId: text.target_task_id,
    createdAt: text.created_at,
  }
}

function parseAppearanceCopy(value: unknown): AppearanceCopy | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const core = parseAppearanceCopyCore(record)
  if (!core) return undefined
  const sourceReferences = parseReferenceList(record.source_references)
  const targetReferences = parseReferenceList(record.target_references)
  const budget = parseBudget(record.budget)
  if (!sourceReferences || !targetReferences || !budget) return undefined
  const promptHistory = parseList(record.prompt_history, parsePromptHistory)
  const segmentMap = parseList(record.segment_map, parseSegmentMapEntry)
  if (!promptHistory || !segmentMap) return undefined
  return {
    copyId: core.copyId,
    sourceTaskId: core.sourceTaskId,
    targetTaskId: core.targetTaskId,
    sourceReferences,
    targetReferences,
    promptHistory,
    budget,
    segmentMap,
    createdAt: core.createdAt,
  }
}

export function parseAppearanceCopies(value: unknown): AppearanceCopy[] | undefined {
  return parseList(value, parseAppearanceCopy)
}
