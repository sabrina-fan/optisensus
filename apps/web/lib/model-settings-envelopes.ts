import { asRecord } from './identity-client.ts'
import {
  parseAdminProfile,
  parseModelCapability,
  parseModelCredential,
  parseModelInvocation,
  parseModelVersion,
  safeRecord,
} from './model-settings-parse.ts'
import type {
  ModelAdminProfile,
  ModelCapability,
  ModelCredential,
  ModelErrorPayload,
  ModelInvocation,
  ModelVersion,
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

export function parseProfileEnvelope(payload: unknown): ModelAdminProfile | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return parseAdminProfile(body.profile)
}

export function parsePublishEnvelope(
  payload: unknown,
): { profile: ModelAdminProfile; version: ModelVersion } | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  const profile = parseAdminProfile(body.profile)
  const version = parseModelVersion(body.version)
  return profile && version ? { profile, version } : undefined
}

export function parseVersionsEnvelope(payload: unknown): ModelVersion[] | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return arrayOf(body.versions, parseModelVersion)
}

export function parseCredentialsEnvelope(payload: unknown): ModelCredential[] | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  return arrayOf(body.credentials, parseModelCredential)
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
  const defaultParameters = safeRecord(item.defaultParameters)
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
