import { budgetBody, budgetUnit } from './money.ts'
import { isIdentifier } from '../access-policy.js'
import {
  parseDurationSourceField,
  parseExpectedSecondsField,
  parseOptionalSegmentsField,
} from './planning-policy.js'
import type { ManualSegmentInput } from './manual-segments.js'
import { parseOptionalShootingMode, parseOptionalWardrobe } from './prompt-policy.js'
import {
  checkAllowed,
  failure,
  hasControlCharacter,
  JM_MAX_NAME_LENGTH,
  JM_MAX_SCENE_LENGTH,
  JM_MAX_SCRIPT_LENGTH,
  recordOf,
  type JmParsed,
} from './values.js'
import type { JmDurationSource, JmShootingMode } from './types.js'

export type RestartInput = {
  id: string | null
  requestKey: string
  expectedVersion: number | null
  name?: string
  script?: string
  scene?: string
  speed?: number
  feeCurrency?: 'CNY' | null
  budget?: number
  segments?: ManualSegmentInput[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  shootingMode?: JmShootingMode
  wardrobe?: string
}

const restartKeys = [
  'id',
  'confirmed',
  'mode',
  'request_key',
  'expectedVersion',
  'name',
  'script',
  'scene',
  'speed',
  'budget',
  'budget_cny',
  'segments',
  'duration_source',
  'expected_seconds',
  'shooting_mode',
  'wardrobe',
]

function setIfDefined<T>(target: Record<string, unknown>, key: string, value: T | undefined): void {
  if (value !== undefined) target[key] = value
}

function validName(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    !hasControlCharacter(raw) &&
    raw.trim().length > 0 &&
    raw.trim().length <= JM_MAX_NAME_LENGTH
  )
}

function parseRestartId(raw: unknown): JmParsed<string | null> {
  if (raw === undefined) return { ok: true, value: null }
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 128) {
    return failure(false, 'INVALID_JM_INPUT', '重新制作任务标识无效')
  }
  return { ok: true, value: raw }
}

function parseExpectedVersionField(raw: unknown): JmParsed<number | null> {
  if (raw === undefined) return { ok: true, value: null }
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) {
    return failure(false, 'INVALID_JM_INPUT', '任务版本无效')
  }
  return { ok: true, value: raw }
}

function parseRestartBasics(record: Record<string, unknown>): JmParsed<{
  id: string | null
  requestKey: string
  expectedVersion: number | null
}> {
  if (record.confirmed !== true) {
    return failure(false, 'JM_RESTART_CONFIRM_REQUIRED', '请先确认在当前任务重新制作')
  }
  if (record.mode !== 'reuse') return failure(false, 'INVALID_JM_INPUT', '重新制作模式不支持')
  if (!isIdentifier(record.request_key)) return failure(false, 'INVALID_JM_INPUT', '重新制作请求标识无效')
  const id = parseRestartId(record.id)
  if (!id.ok) return id
  const version = parseExpectedVersionField(record.expectedVersion)
  if (!version.ok) return version
  return {
    ok: true,
    value: {
      id: id.value,
      requestKey: record.request_key as string,
      expectedVersion: version.value,
    },
  }
}

function parseRestartTextPart(record: Record<string, unknown>): JmParsed<{
  name?: string
  script?: string
  scene?: string
}> {
  const value: { name?: string; script?: string; scene?: string } = {}
  if (record.name !== undefined) {
    if (!validName(record.name)) return failure(false, 'INVALID_JM_INPUT', '任务名称须为1至80个字符')
    value.name = record.name.trim()
  }
  if (record.script !== undefined) {
    if (typeof record.script !== 'string' || record.script.length > JM_MAX_SCRIPT_LENGTH) {
      return failure(false, 'INVALID_JM_INPUT', '口播文案过长或格式无效')
    }
    value.script = record.script
  }
  if (record.scene !== undefined) {
    if (typeof record.scene !== 'string' || record.scene.length > JM_MAX_SCENE_LENGTH) {
      return failure(false, 'INVALID_JM_INPUT', '场景描述过长或格式无效')
    }
    value.scene = record.scene
  }
  return { ok: true, value }
}

function validSpeed(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
}

function validBudget(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
}

function parseRestartNumberPart(record: Record<string, unknown>): JmParsed<{
  speed?: number
  feeCurrency?: 'CNY' | null
  budget?: number
}> {
  const value: { speed?: number; budget?: number; feeCurrency?: 'CNY' | null } = budgetUnit(record)
  if (record.speed !== undefined) {
    if (!validSpeed(record.speed)) return failure(false, 'INVALID_JM_INPUT', '语速必须大于0')
    value.speed = record.speed
  }
  if (record.budget_cny !== undefined) {
    const normalized = budgetBody(record)
    if (!normalized) return failure()
    value.budget = normalized.budget as number
  } else if (record.budget !== undefined) {
    if (!validBudget(record.budget)) return failure(false, 'INVALID_JM_INPUT', '积分预算不能小于0')
    value.budget = record.budget
  }
  return { ok: true, value }
}

function parseRestartOptions(record: Record<string, unknown>): JmParsed<{
  segments?: ManualSegmentInput[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  shootingMode?: JmShootingMode
  wardrobe?: string
}> {
  const value: {
    segments?: ManualSegmentInput[]
    durationSource?: JmDurationSource
    expectedSeconds?: number | null
    shootingMode?: JmShootingMode
    wardrobe?: string
  } = {}
  const timingSource = parseDurationSourceField(record.duration_source)
  if (!timingSource.ok) return timingSource
  setIfDefined(value, 'durationSource', timingSource.value)
  const expectedSeconds = parseExpectedSecondsField(record.expected_seconds)
  if (!expectedSeconds.ok) return expectedSeconds
  setIfDefined(value, 'expectedSeconds', expectedSeconds.value)
  const styleMode = parseOptionalShootingMode(record)
  if (!styleMode.ok) return styleMode
  setIfDefined(value, 'shootingMode', styleMode.value)
  const wardrobe = parseOptionalWardrobe(record)
  if (!wardrobe.ok) return wardrobe
  setIfDefined(value, 'wardrobe', wardrobe.value)
  const segments = parseOptionalSegmentsField(record)
  if (!segments.ok) return segments
  setIfDefined(value, 'segments', segments.value)
  return { ok: true, value }
}

export function parseRestartBody(body: unknown): JmParsed<RestartInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, restartKeys)
  if (!shape.ok) return failure(shape.tampered)
  const basics = parseRestartBasics(record)
  if (!basics.ok) return basics
  const texts = parseRestartTextPart(record)
  if (!texts.ok) return texts
  const numbers = parseRestartNumberPart(record)
  if (!numbers.ok) return numbers
  const options = parseRestartOptions(record)
  if (!options.ok) return options
  return {
    ok: true,
    value: {
      ...basics.value,
      ...texts.value,
      ...numbers.value,
      ...options.value,
    },
  }
}

export type RoundReadGrantInput = {
  kind: 'full_video' | 'segment'
  segmentIndex: number | null
  purpose: 'preview' | 'transfer'
}

function parseGrantKind(raw: unknown): JmParsed<'full_video' | 'segment'> {
  if (raw !== 'full_video' && raw !== 'segment') {
    return failure(false, 'INVALID_JM_INPUT', '历史下载类型无效')
  }
  return { ok: true, value: raw }
}

function parseGrantSegmentIndex(kind: 'full_video' | 'segment', raw: unknown): JmParsed<number | null> {
  if (kind === 'full_video') return { ok: true, value: null }
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) {
    return failure(false, 'INVALID_JM_INPUT', '历史分段编号无效')
  }
  return { ok: true, value: raw }
}

function parseGrantPurpose(raw: unknown): JmParsed<'preview' | 'transfer'> {
  if (raw === undefined || raw === 'preview') return { ok: true, value: 'preview' }
  if (raw === 'transfer') return { ok: true, value: 'transfer' }
  return failure(false, 'INVALID_JM_INPUT', '读取用途无效')
}

export function parseRoundReadGrantBody(body: unknown): JmParsed<RoundReadGrantInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['kind', 'segment_index', 'purpose'])
  if (!shape.ok) return failure(shape.tampered)
  const kind = parseGrantKind(record.kind)
  if (!kind.ok) return kind
  const segmentIndex = parseGrantSegmentIndex(kind.value, record.segment_index)
  if (!segmentIndex.ok) return segmentIndex
  const purpose = parseGrantPurpose(record.purpose)
  if (!purpose.ok) return purpose
  return {
    ok: true,
    value: { kind: kind.value, segmentIndex: segmentIndex.value, purpose: purpose.value },
  }
}

export function parseSaveAsTemplateBody(body: unknown): JmParsed<{ name: string | null }> {
  const record = body === undefined ? {} : recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['name'])
  if (!shape.ok) return failure(shape.tampered)
  if (record.name === undefined || record.name === null) return { ok: true, value: { name: null } }
  if (typeof record.name !== 'string' || hasControlCharacter(record.name)) {
    return failure(false, 'INVALID_JM_INPUT', '素材名称无效')
  }
  const trimmed = record.name.trim()
  if (trimmed.length === 0 || trimmed.length > JM_MAX_NAME_LENGTH) {
    return failure(false, 'INVALID_JM_INPUT', '素材名称须为1至80个字符')
  }
  return { ok: true, value: { name: trimmed } }
}
