import { asRecord } from './identity-client.ts'
import {
  parseAdminProfile,
  parseModelCapability,
  parseModelCredential,
  parseModelInvocation,
  parseModelVersion,
} from './model-settings-parse.ts'
import type {
  ModelAdminProfile,
  ModelCapability,
  ModelCredential,
  ModelErrorPayload,
  ModelInvocation,
  ModelVersion,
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

export function parseErrorEnvelope(payload: unknown): ModelErrorPayload | undefined {
  const body = asRecord(payload)
  if (!body || typeof body.code !== 'string' || typeof body.message !== 'string') return undefined
  return { code: body.code, message: body.message }
}
