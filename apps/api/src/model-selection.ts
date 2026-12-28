import { MP005_PATTERNS, isRecord, isSensitiveConfigKey } from './mp-005-contract.js'
import type { ModelCapabilityView, ModelParameterFieldView } from './mp-005-views.js'

export type ModelSelectionInput = {
  readonly profileKey: string
  readonly defaultParameters: Record<string, unknown>
}

export type ModelSelectionView = {
  readonly purpose: string
  readonly profileKey: string
  readonly defaultParameters: Record<string, unknown>
  readonly updatedByUserId: string
  readonly updatedAt: string
}

export function parseSelectionPurpose(raw: unknown): string | undefined {
  return typeof raw === 'string' && MP005_PATTERNS.purpose.test(raw) ? raw : undefined
}

function allowedParameter(key: string, value: unknown): boolean {
  if (key === 'max_tokens') return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
  return MP005_PATTERNS.parameterName.test(key) && !isSensitiveConfigKey(key)
}

function parseDefaultParameters(body: Record<string, unknown>): Record<string, unknown> | undefined {
  const rawParams = Object.hasOwn(body, 'defaultParameters') ? body.defaultParameters : {}
  if (!isRecord(rawParams)) return undefined
  for (const key of Object.keys(rawParams)) {
    if (!allowedParameter(key, rawParams[key])) return undefined
  }
  return rawParams
}

export function parseSelectionBody(body: unknown): ModelSelectionInput | undefined {
  if (!isRecord(body)) return undefined
  const allowed = new Set(['profileKey', 'defaultParameters'])
  if (Object.keys(body).some((key) => !allowed.has(key))) return undefined
  const profileKey = body.profileKey
  if (typeof profileKey !== 'string' || !MP005_PATTERNS.profileKey.test(profileKey)) return undefined
  const defaultParameters = parseDefaultParameters(body)
  return defaultParameters === undefined ? undefined : { profileKey, defaultParameters }
}

function matchesString(field: ModelParameterFieldView, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (field.minLength !== undefined && value.length < field.minLength) return false
  if (field.maxLength !== undefined && value.length > field.maxLength) return false
  return true
}

function matchesNumber(field: ModelParameterFieldView, value: unknown): boolean {
  if (typeof value !== 'number') return false
  if (field.type === 'integer' ? !Number.isSafeInteger(value) : !Number.isFinite(value)) return false
  if (field.min !== undefined && value < field.min) return false
  if (field.max !== undefined && value > field.max) return false
  return true
}

function matchesField(field: ModelParameterFieldView, value: unknown): boolean {
  if (field.type === 'string') return matchesString(field, value)
  if (field.type === 'enum') return typeof value === 'string' && (field.enum ?? []).includes(value)
  if (field.type === 'boolean') return typeof value === 'boolean'
  return matchesNumber(field, value)
}

export function validateSelectionParameters(
  capability: ModelCapabilityView,
  parameters: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const clean: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(parameters)) {
    if (!allowedParameter(key, value) || !Object.hasOwn(capability.parameters, key)) return undefined
    const field = capability.parameters[key]
    if (field === undefined || !matchesField(field, value)) return undefined
    if (key === 'max_tokens' && field.type !== 'integer') return undefined
    clean[key] = value
  }
  return clean
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function toSelectionView(row: Record<string, unknown>): ModelSelectionView {
  let defaultParameters: Record<string, unknown> = {}
  if (typeof row.defaultParametersJson === 'string') {
    try {
      const parsed: unknown = JSON.parse(row.defaultParametersJson)
      if (isRecord(parsed)) defaultParameters = parsed
    } catch {
      defaultParameters = {}
    }
  }
  const updatedAt = row.updatedAt instanceof Date ? row.updatedAt.toISOString() : textOf(row.updatedAt)
  return {
    purpose: textOf(row.purpose),
    profileKey: textOf(row.profileKey),
    defaultParameters,
    updatedByUserId: textOf(row.updatedByUserId),
    updatedAt,
  }
}
