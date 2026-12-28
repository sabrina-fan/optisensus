import { asRecord } from './identity-client.ts'
import {
  parseAdminProfile,
  parseModelCapability,
  parseModelInvocation,
  safeRecord,
} from './model-settings-parse.ts'
import type {
  ModelAdminProfile,
  ModelCapability,
  ModelErrorPayload,
  ModelInvocation,
  ModelWorkbenchSelection,
} from './model-settings-types.ts'

function arrayOf<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: T[] = []
  for (const entry of value) {
    const parsed = parse(entry)
    if (parsed === undefined) return undefined
    items.push(parsed)
  }
  return items
}

export function parseProfilesEnvelope(payload: unknown): ModelAdminProfile[] | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return arrayOf(body.profiles, parseAdminProfile)
}

export function parseCapabilitiesEnvelope(payload: unknown): ModelCapability[] | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return arrayOf(body.profiles, parseModelCapability)
}

export function parseInvocationSubmitEnvelope(
  payload: unknown,
): { invocation: ModelInvocation; replayed: boolean } | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok' || typeof body.replayed !== 'boolean') return undefined
  const invocation = parseModelInvocation(body.invocation)
  return invocation ? { invocation, replayed: body.replayed } : undefined
}

export function parseInvocationEnvelope(payload: unknown): ModelInvocation | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return parseModelInvocation(body.invocation)
}

function selectionDefaults(value: unknown) {
  const raw = asRecord(value)
  const defaultParameters = safeRecord(raw)
  if (!raw || !defaultParameters) return undefined
  // 仅在工作台默认参数顶层恢复计数，不放宽通用敏感键过滤。
  const limit = raw.max_tokens
  if (
    Object.hasOwn(raw, 'max_tokens') &&
    typeof limit === 'number' &&
    Number.isSafeInteger(limit) &&
    limit > 0
  )
    defaultParameters.max_tokens = limit
  return defaultParameters
}

function parseSelectionRecord(value: unknown): ModelWorkbenchSelection | undefined {
  const item = asRecord(value)
  if (
    !item ||
    typeof item.purpose !== 'string' ||
    typeof item.profileKey !== 'string' ||
    typeof item.updatedByUserId !== 'string' ||
    typeof item.updatedAt !== 'string'
  ) {
    return undefined
  }
  const defaultParameters = selectionDefaults(item.defaultParameters)
  if (!defaultParameters) return undefined
  return {
    purpose: item.purpose,
    profileKey: item.profileKey,
    defaultParameters,
    updatedByUserId: item.updatedByUserId,
    updatedAt: item.updatedAt,
  }
}

export function parseSelectionsEnvelope(payload: unknown): ModelWorkbenchSelection[] | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return arrayOf(body.selections, parseSelectionRecord)
}

export function parseSelectionEnvelope(payload: unknown): ModelWorkbenchSelection | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return parseSelectionRecord(body.selection)
}

export function parseErrorEnvelope(payload: unknown): ModelErrorPayload | undefined {
  const body = asRecord(payload)
  if (!body || typeof body.code !== 'string' || typeof body.message !== 'string') return undefined
  return { code: body.code, message: body.message }
}
