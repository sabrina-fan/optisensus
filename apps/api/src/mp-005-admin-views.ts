import { parseGenerationConfigView, type ModelGenerationConfigView } from './mp-005-generation-view.ts'
import { MP005_PATTERNS, isJsonValue, isRecord, isSensitiveConfigKey } from './mp-005-contract.js'
import {
  defined,
  parseAuthorization,
  parseBoolean,
  parseCapabilitiesList,
  parseDate,
  parseEnvelope,
  parseNullable,
  parseParameters,
  parsePattern,
  parsePositiveInt,
  parseRateLimit,
  parseString,
  type ModelAuthorizationView,
  type ModelParameterFieldView,
  type ModelRateLimitView,
} from './mp-005-views.js'

type ModelProfileConfigView = {
  provider: string
  modelId: string
  credentialAlias: string
  capabilities: string[]
  parameters: Record<string, ModelParameterFieldView>
  rateLimit: ModelRateLimitView | null
  providerOptions: Record<string, unknown>
  generation?: ModelGenerationConfigView
}

export type ModelProfileAdminView = {
  profileKey: string
  purpose: string
  displayName: string
  draft: ModelProfileConfigView
  publishedVersion: number | null
  enabled: boolean
  authorization: ModelAuthorizationView
  draftUpdatedBy: string
  draftUpdatedAt: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type ModelVersionView = {
  version: number
  action: 'publish' | 'rollback'
  sourceVersion: number | null
  purpose: string
  displayName: string
  config: ModelProfileConfigView
  changeSummary: string | null
  actorId: string
  createdAt: string
}

export type ModelCredentialView = {
  alias: string
  provider: string
  mode: 'encrypted' | 'mock'
  status: 'active' | 'revoked'
  keyId: string | null
  fingerprint: string
  createdBy: string
  updatedBy: string
  createdAt: string
  updatedAt: string
}

export type ModelPublishResultView = {
  profile: ModelProfileAdminView
  version: ModelVersionView
}

function sanitizeArray(value: unknown[], depth: number): unknown[] | undefined {
  if (value.length > 128) return undefined
  const items: unknown[] = []
  for (const item of value) {
    const clean = sanitizeJson(item, depth + 1)
    if (clean === undefined) return undefined
    items.push(clean)
  }
  return items
}

function sanitizeObject(value: Record<string, unknown>, depth: number): Record<string, unknown> | undefined {
  const entries = Object.entries(value)
  if (entries.length > 64) return undefined
  const clean: Record<string, unknown> = {}
  for (const [key, entry] of entries) {
    if (isSensitiveConfigKey(key)) continue
    const sanitized = sanitizeJson(entry, depth + 1)
    if (sanitized === undefined) return undefined
    clean[key] = sanitized
  }
  return clean
}

function sanitizeJson(value: unknown, depth = 0): unknown {
  if (depth > 32 || !isJsonValue(value)) return undefined
  if (Array.isArray(value)) return sanitizeArray(value, depth)
  if (!isRecord(value)) return value
  return sanitizeObject(value, depth)
}

function parseProviderOptions(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return {}
  const clean = sanitizeJson(value)
  return isRecord(clean) ? clean : undefined
}

function parseProfileConfig(value: unknown): ModelProfileConfigView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    provider: parsePattern(value.provider, MP005_PATTERNS.provider),
    modelId: parsePattern(value.modelId, MP005_PATTERNS.modelId),
    credentialAlias: parsePattern(value.credentialAlias, MP005_PATTERNS.profileKey),
    capabilities: parseCapabilitiesList(value.capabilities),
    parameters: parseParameters(value.parameters),
    rateLimit: value.rateLimit === undefined ? null : parseRateLimit(value.rateLimit),
    providerOptions: parseProviderOptions(value.providerOptions),
  }
  if (!defined(fields)) return undefined
  if (value.generation === undefined) return fields
  const generation = parseGenerationConfigView(value.generation)
  return generation === undefined ? undefined : { ...fields, generation }
}

function parseProfile(value: unknown): ModelProfileAdminView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    profileKey: parsePattern(value.profileKey, MP005_PATTERNS.profileKey),
    purpose: parsePattern(value.purpose, MP005_PATTERNS.purpose),
    displayName: parseString(value.displayName, 1, 100),
    draft: parseProfileConfig(value.draft),
    publishedVersion: parseNullable(value.publishedVersion, parsePositiveInt),
    enabled: parseBoolean(value.enabled),
    authorization: parseAuthorization(value.authorization),
    draftUpdatedBy: parseString(value.draftUpdatedBy, 0, 256),
    draftUpdatedAt: parseDate(value.draftUpdatedAt),
    createdBy: parseString(value.createdBy, 0, 256),
    createdAt: parseDate(value.createdAt),
    updatedAt: parseDate(value.updatedAt),
  }
  return defined(fields) ? fields : undefined
}

function parseVersionAction(value: unknown): ModelVersionView['action'] | undefined {
  return value === 'publish' || value === 'rollback' ? value : undefined
}

function parseVersion(value: unknown): ModelVersionView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    version: parsePositiveInt(value.version),
    action: parseVersionAction(value.action),
    sourceVersion: parseNullable(value.sourceVersion, parsePositiveInt),
    purpose: parsePattern(value.purpose, MP005_PATTERNS.purpose),
    displayName: parseString(value.displayName, 1, 100),
    config: parseProfileConfig(value.config),
    changeSummary: parseNullable(value.changeSummary, (raw) => parseString(raw, 0, 500)),
    actorId: parseString(value.actorId, 0, 256),
    createdAt: parseDate(value.createdAt),
  }
  return defined(fields) ? fields : undefined
}

function parseCredentialMode(value: unknown): ModelCredentialView['mode'] | undefined {
  return value === 'encrypted' || value === 'mock' ? value : undefined
}

function parseCredentialStatus(value: unknown): ModelCredentialView['status'] | undefined {
  return value === 'active' || value === 'revoked' ? value : undefined
}

function parseCredential(value: unknown): ModelCredentialView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    alias: parsePattern(value.alias, MP005_PATTERNS.profileKey),
    provider: parsePattern(value.provider, MP005_PATTERNS.provider),
    mode: parseCredentialMode(value.mode),
    status: parseCredentialStatus(value.status),
    keyId: parseNullable(value.keyId, (raw) => parseString(raw, 0, 512)),
    fingerprint: parseString(value.fingerprint, 1, 512),
    createdBy: parseString(value.createdBy, 0, 256),
    updatedBy: parseString(value.updatedBy, 0, 256),
    createdAt: parseDate(value.createdAt),
    updatedAt: parseDate(value.updatedAt),
  }
  return defined(fields) ? fields : undefined
}

function parseList<T>(value: unknown, key: string, parse: (item: unknown) => T | undefined): T[] | undefined {
  const envelope = parseEnvelope(value)
  if (envelope === undefined || !Array.isArray(envelope[key])) return undefined
  const items: T[] = []
  for (const entry of envelope[key]) {
    const parsed = parse(entry)
    if (parsed === undefined) return undefined
    items.push(parsed)
  }
  return items
}

export function parseProfileResponse(value: unknown): ModelProfileAdminView | undefined {
  const envelope = parseEnvelope(value)
  return envelope === undefined ? undefined : parseProfile(envelope.profile)
}

export function parseProfilesResponse(value: unknown): ModelProfileAdminView[] | undefined {
  return parseList(value, 'profiles', parseProfile)
}

export function parsePublishResponse(value: unknown): ModelPublishResultView | undefined {
  const envelope = parseEnvelope(value)
  if (envelope === undefined) return undefined
  const profile = parseProfile(envelope.profile)
  const version = parseVersion(envelope.version)
  return profile && version ? { profile, version } : undefined
}

export function parseVersionsResponse(value: unknown): ModelVersionView[] | undefined {
  return parseList(value, 'versions', parseVersion)
}

export function parseCredentialsResponse(value: unknown): ModelCredentialView[] | undefined {
  return parseList(value, 'credentials', parseCredential)
}

export function parseCredentialResponse(value: unknown): ModelCredentialView | undefined {
  const envelope = parseEnvelope(value)
  return envelope === undefined ? undefined : parseCredential(envelope.credential)
}
