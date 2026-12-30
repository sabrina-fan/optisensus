import { budgetBody, budgetUnit } from './money.ts'
import { isIdentifier } from '../access-policy.ts'
import { MP005_PATTERNS, isJsonValue, isRecord } from '../mp-005-contract-base.ts'
import { parseSegments } from './segments.ts'
import {
  parseDurationSourceField,
  parseExpectedSecondsField,
  parseOptionalSegmentsField,
} from './planning-policy.ts'
import type { ManualSegmentInput } from './manual-segments.ts'
import { parseOptionalShootingMode, parseOptionalWardrobe } from './prompt-policy.ts'
import {
  checkAllowed,
  failure,
  hasControlCharacter,
  isJmPurpose,
  JM_MAX_MODEL_PARAMETERS_BYTES,
  JM_MAX_NAME_LENGTH,
  JM_MAX_SCENE_LENGTH,
  JM_MAX_SCRIPT_LENGTH,
  recordOf,
  type JmParsed,
} from './values.ts'
import type { JmDurationSource, JmJsonObject, JmPurpose, JmSegment, JmShootingMode } from './types.ts'

const MODEL_PARAMETER_KEY_LIMIT = 32

function validTaskName(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    !hasControlCharacter(raw) &&
    raw.trim().length > 0 &&
    raw.trim().length <= JM_MAX_NAME_LENGTH
  )
}

function validSpeed(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
}

function validScript(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length <= JM_MAX_SCRIPT_LENGTH
}

function validScene(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length <= JM_MAX_SCENE_LENGTH
}

function validSpent(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
}

function validPositiveInteger(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 1
}

function jsonBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8')
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

export function parseModelParametersValue(raw: unknown): JmJsonObject | undefined {
  if (!isRecord(raw) || !isJsonValue(raw)) return undefined
  const keys = Object.keys(raw)
  if (keys.length > MODEL_PARAMETER_KEY_LIMIT) return undefined
  if (keys.some((key) => !MP005_PATTERNS.parameterName.test(key))) return undefined
  if (jsonBytes(raw) > JM_MAX_MODEL_PARAMETERS_BYTES) return undefined
  return raw as JmJsonObject
}

export function storedModelParameters(value: unknown): JmJsonObject {
  const parsed = parseModelParametersValue(value)
  if (!parsed) throw new Error('JM 任务模型参数损坏')
  return parsed
}

type ModelSelectionFields = {
  modelProfileKey: string | null
  modelParameters: JmJsonObject
}

function parseModelProfileKey(raw: unknown): JmParsed<string | null> {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null }
  if (typeof raw !== 'string' || !MP005_PATTERNS.profileKey.test(raw)) return failure()
  return { ok: true, value: raw }
}

function parseModelSelection(record: Record<string, unknown>): JmParsed<ModelSelectionFields> {
  const key = parseModelProfileKey(record.modelProfileKey)
  if (!key.ok) return key
  const rawParameters = record.modelParameters === undefined ? {} : record.modelParameters
  const parameters = parseModelParametersValue(rawParameters)
  if (!parameters) {
    return failure(false, 'JM_MODEL_PARAMETERS_INVALID', '模型参数必须是符合限制的 JSON 对象')
  }
  if (key.value === null && Object.keys(parameters).length > 0) {
    return failure(false, 'JM_MODEL_PARAMETERS_INVALID', '未选择模型时不能设置模型参数')
  }
  return { ok: true, value: { modelProfileKey: key.value, modelParameters: parameters } }
}

function validLimits(record: Record<string, unknown>): boolean {
  return (
    validPositiveInteger(record.budget) &&
    (record.credit_budget === undefined || validPositiveInteger(record.credit_budget))
  )
}

function creditBudgetInput(record: Record<string, unknown>): { creditBudget?: number } {
  return typeof record.credit_budget === 'number' ? { creditBudget: record.credit_budget } : {}
}

function creationDefaults(record: Record<string, unknown>): Record<string, unknown> {
  if (record.kind !== 'narration' || Object.hasOwn(record, 'speed')) return record
  return { ...record, speed: 6.3 }
}

function validTaskBodyBasics(record: Record<string, unknown>): boolean {
  return (
    validTaskName(record.name) &&
    isJmPurpose(record.kind) &&
    validScript(record.script) &&
    (record.scene === undefined || validScene(record.scene)) &&
    validSpeed(record.speed) &&
    validLimits(record) &&
    (record.spent === undefined || validSpent(record.spent))
  )
}

export type CreateTaskInput = {
  idempotencyKey?: string
  name: string
  kind: JmPurpose
  script: string
  scene: string
  speed: number
  feeCurrency?: 'CNY' | null
  budget: number
  creditBudget?: number
  spent: number
  segments: JmSegment[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  shootingMode?: JmShootingMode
  wardrobe?: string
  modelProfileKey: string | null
  modelParameters: JmJsonObject
  tourSettingsRaw?: unknown
}

type TaskStyleFields = {
  shootingMode?: JmShootingMode
  wardrobe?: string
}

function parseTaskStyleFields(record: Record<string, unknown>): JmParsed<TaskStyleFields> {
  const shootingMode = parseOptionalShootingMode(record)
  if (!shootingMode.ok) return shootingMode
  const wardrobe = parseOptionalWardrobe(record)
  if (!wardrobe.ok) return wardrobe
  const value: TaskStyleFields = {}
  if (shootingMode.value !== undefined) value.shootingMode = shootingMode.value
  if (wardrobe.value !== undefined) value.wardrobe = wardrobe.value
  return { ok: true, value }
}

type TaskTimingFields = {
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
}

function parseTaskTimingFields(record: Record<string, unknown>): JmParsed<TaskTimingFields> {
  const durationSource = parseDurationSourceField(record.duration_source)
  if (!durationSource.ok) return durationSource
  const expectedSeconds = parseExpectedSecondsField(record.expected_seconds)
  if (!expectedSeconds.ok) return expectedSeconds
  const value: TaskTimingFields = {}
  if (durationSource.value !== undefined) value.durationSource = durationSource.value
  if (expectedSeconds.value !== undefined) value.expectedSeconds = expectedSeconds.value
  return { ok: true, value }
}

const createTaskKeys = [
  'idempotencyKey',
  'name',
  'kind',
  'script',
  'scene',
  'speed',
  'budget',
  'budget_cny',
  'credit_budget',
  'segments',
  'spent',
  'duration_source',
  'expected_seconds',
  'shooting_mode',
  'wardrobe',
  'modelProfileKey',
  'modelParameters',
  'tour_settings',
]

function tourSettingsField(record: Record<string, unknown>): { tourSettingsRaw?: unknown } {
  return Object.hasOwn(record, 'tour_settings') ? { tourSettingsRaw: record.tour_settings } : {}
}

function sceneOf(record: Record<string, unknown>) {
  return record.scene === undefined ? '' : (record.scene as string)
}
function parseCreationFields(
  body: unknown,
): JmParsed<{ record: Record<string, unknown>; key: Pick<CreateTaskInput, 'idempotencyKey'> }> {
  const raw = recordOf(body)
  if (!raw) return failure()
  const shape = checkAllowed(raw, createTaskKeys)
  if (!shape.ok) return failure(shape.tampered)
  const { idempotencyKey, ...fields } = raw
  if (
    idempotencyKey !== undefined &&
    (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{16,96}$/u.test(idempotencyKey))
  )
    return failure()
  const record = budgetBody(creationDefaults(fields))
  if (!record) return failure()
  return { ok: true, value: { record, key: idempotencyKey === undefined ? {} : { idempotencyKey } } }
}

export function parseCreateTaskBody(body: unknown): JmParsed<CreateTaskInput> {
  const fields = parseCreationFields(body)
  if (!fields.ok) return fields
  const { record, key } = fields.value
  if (!validTaskBodyBasics(record)) return failure()
  const segments = parseSegments(record.segments)
  if (!segments.ok) return segments
  const timing = parseTaskTimingFields(record)
  if (!timing.ok) return timing
  const style = parseTaskStyleFields(record)
  if (!style.ok) return style
  const selection = parseModelSelection(record)
  if (!selection.ok) return selection
  return {
    ok: true,
    value: {
      ...key,
      name: (record.name as string).trim(),
      kind: record.kind as JmPurpose,
      script: record.script as string,
      scene: sceneOf(record),
      speed: record.speed as number,
      budget: record.budget as number,
      ...budgetUnit(record),
      ...creditBudgetInput(record),
      spent: record.spent === undefined ? 0 : (record.spent as number),
      segments: segments.value,
      ...timing.value,
      ...style.value,
      modelProfileKey: selection.value.modelProfileKey,
      modelParameters: selection.value.modelParameters,
      ...tourSettingsField(record),
    },
  }
}

export type UpdateTaskInput = {
  name: string
  script: string
  scene: string
  speed: number
  feeCurrency?: 'CNY' | null
  budget: number
  creditBudget?: number
  expectedVersion: number
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  shootingMode?: JmShootingMode
  wardrobe?: string
  segments?: ManualSegmentInput[]
  modelProfileKey?: string | null
  modelParameters?: JmJsonObject
  promptEdits?: unknown
  tourSettingsRaw?: unknown
}

const updateTaskKeys = [
  'name',
  'script',
  'scene',
  'speed',
  'budget',
  'budget_cny',
  'credit_budget',
  'expectedVersion',
  'duration_source',
  'expected_seconds',
  'shooting_mode',
  'wardrobe',
  'segments',
  'modelProfileKey',
  'modelParameters',
  'prompt_edits',
  'tour_settings',
]

function parseUpdateSelection(
  record: Record<string, unknown>,
): JmParsed<Pick<UpdateTaskInput, 'modelProfileKey' | 'modelParameters'>> {
  const hasKey = Object.hasOwn(record, 'modelProfileKey')
  const hasParameters = Object.hasOwn(record, 'modelParameters')
  if (!hasKey && !hasParameters) return { ok: true, value: {} }
  if (hasKey) {
    const selection = parseModelSelection(record)
    if (!selection.ok) return selection
    return {
      ok: true,
      value: {
        modelProfileKey: selection.value.modelProfileKey,
        modelParameters: selection.value.modelParameters,
      },
    }
  }
  const parameters = parseModelParametersValue(record.modelParameters)
  if (!parameters) {
    return failure(false, 'JM_MODEL_PARAMETERS_INVALID', '模型参数必须是符合限制的 JSON 对象')
  }
  return { ok: true, value: { modelParameters: parameters } }
}

function validUpdateTaskBasics(record: Record<string, unknown>): boolean {
  return (
    validTaskName(record.name) &&
    validScript(record.script) &&
    (record.scene === undefined || validScene(record.scene)) &&
    validSpeed(record.speed) &&
    validLimits(record) &&
    validPositiveInteger(record.expectedVersion)
  )
}

function parsePromptEditsField(record: Record<string, unknown>): JmParsed<unknown> {
  if (!Object.hasOwn(record, 'prompt_edits')) return { ok: true, value: undefined }
  if (!Array.isArray(record.prompt_edits)) {
    return failure(false, 'INVALID_JM_INPUT', '提示词分段数据无效')
  }
  return { ok: true, value: record.prompt_edits }
}

function updateTaskValue(
  record: Record<string, unknown>,
  parsed: {
    selection: Pick<UpdateTaskInput, 'modelProfileKey' | 'modelParameters'> | Record<string, never>
    timing: TaskTimingFields
    style: TaskStyleFields
    segments: ManualSegmentInput[] | undefined
    promptEdits: unknown
  },
): UpdateTaskInput {
  const value: UpdateTaskInput = {
    name: (record.name as string).trim(),
    script: record.script as string,
    scene: sceneOf(record),
    speed: record.speed as number,
    budget: record.budget as number,
    ...budgetUnit(record),
    ...creditBudgetInput(record),
    expectedVersion: record.expectedVersion as number,
    ...parsed.timing,
    ...parsed.style,
    ...parsed.selection,
    ...tourSettingsField(record),
  }
  if (parsed.segments !== undefined) value.segments = parsed.segments
  if (parsed.promptEdits !== undefined) value.promptEdits = parsed.promptEdits
  return value
}

export function parseUpdateTaskBody(body: unknown): JmParsed<UpdateTaskInput> {
  const record = budgetBody(recordOf(body))
  if (!record) return failure()
  const shape = checkAllowed(record, updateTaskKeys)
  if (!shape.ok) return failure(shape.tampered)
  if (!validUpdateTaskBasics(record)) return failure()
  const selection = parseUpdateSelection(record)
  if (!selection.ok) return selection
  const timing = parseTaskTimingFields(record)
  if (!timing.ok) return timing
  const style = parseTaskStyleFields(record)
  if (!style.ok) return style
  const segments = parseOptionalSegmentsField(record)
  if (!segments.ok) return segments
  const promptEdits = parsePromptEditsField(record)
  if (!promptEdits.ok) return promptEdits
  return {
    ok: true,
    value: updateTaskValue(record, {
      selection: selection.value,
      timing: timing.value,
      style: style.value,
      segments: segments.value,
      promptEdits: promptEdits.value,
    }),
  }
}

export type GenerateTaskInput = { expectedVersion: number }

export function parseGenerateTaskBody(body: unknown): JmParsed<GenerateTaskInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['expectedVersion'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validPositiveInteger(record.expectedVersion)) return failure()
  return { ok: true, value: { expectedVersion: record.expectedVersion } }
}

export function parseApplyLibraryBody(
  body: unknown,
): JmParsed<{ libraryId: string; expectedVersion?: number }> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['libraryId', 'expectedVersion'])
  if (!shape.ok) return failure(shape.tampered)
  const { libraryId, expectedVersion } = record
  if (!isIdentifier(libraryId)) return failure()
  if (expectedVersion === undefined) return { ok: true, value: { libraryId } }
  if (!validPositiveInteger(expectedVersion)) return failure()
  return { ok: true, value: { libraryId, expectedVersion } }
}
