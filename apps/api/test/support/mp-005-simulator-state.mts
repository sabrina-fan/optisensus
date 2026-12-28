import { createHash } from 'node:crypto'
import { parseGenerationConfigInput } from './mp-005-simulator-generation.mts'
import {
  SimHttpError,
  type SimCredential,
  type SimGenerationConfig,
  type SimVersion,
  type SimProfile,
  type SimProfileChange,
  type SimProfileConfig,
  type SimProfileInput,
  type SimulatorOptions,
  type SimulatorState,
} from './mp-005-simulator-types.mts'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function createSimulatorState(options: SimulatorOptions): SimulatorState {
  return {
    prices: new Map(options.modelCost ? [[options.modelCost.profileKey, options.modelCost]] : []),
    options,
    speech: {
      records: new Map(),
      idempotency: new Map(),
      syntheses: new Map(),
      synthesisIdempotency: new Map(),
      sequence: 0,
      extra: undefined,
      scenario: undefined,
      synthesisAudio: undefined,
      analyses: new Map(),
      analysisIdempotency: new Map(),
      analysisSequence: 0,
      analysisDelayMs: 0,
      analysisScenario: undefined,
    },
    requests: [],
    operations: [],
    profiles: new Map(),
    credentials: new Map(),
    invocations: new Map(),
    idempotency: new Map(),
    failures: [],
    submitFailures: [],
    lookupFailures: [],
    speechFailures: [],
    usageOverrides: new Map(),
    usageDetailFailures: [],
    nextUsageOverride: undefined,
    holds: new Map(),
    override: undefined,
    capabilityExtra: undefined,
    adminExtra: undefined,
    dropResponseAfterCommit: false,
    dropSpeechResponseAfterCommit: false,
    omitNextSubmitUsageId: false,
    sequence: 0,
  }
}

export function catalogKeyOf(state: SimulatorState): string {
  const clientId = state.options.catalogClientId ?? state.options.clientId
  return `${clientId}|${state.options.environment}|${state.options.tenantId}`
}

export function profileMap(state: SimulatorState, _ownerNamespace?: string): Map<string, SimProfile> {
  const key = catalogKeyOf(state)
  let map = state.profiles.get(key)
  if (!map) {
    map = new Map()
    state.profiles.set(key, map)
  }
  return map
}

export function credentialMap(state: SimulatorState, _ownerNamespace?: string): Map<string, SimCredential> {
  const key = catalogKeyOf(state)
  let map = state.credentials.get(key)
  if (!map) {
    map = new Map()
    state.credentials.set(key, map)
  }
  return map
}

export function getProfile(
  state: SimulatorState,
  _ownerNamespace: string,
  profileKey: string,
): SimProfile | undefined {
  return state.profiles.get(catalogKeyOf(state))?.get(profileKey)
}

export function getCredential(
  state: SimulatorState,
  _ownerNamespace: string,
  alias: string,
): SimCredential | undefined {
  return state.credentials.get(catalogKeyOf(state))?.get(alias)
}

function generationFromInput(input: SimProfileInput): SimGenerationConfig | undefined {
  if (input.generation === undefined) return undefined
  const generation = parseGenerationConfigInput(input.generation)
  if (generation === undefined) throw new Error('合成生成配置不合法')
  return generation
}

function configFromInput(input: SimProfileInput): SimProfileConfig {
  const generation = generationFromInput(input)
  return {
    provider: input.provider ?? 'http',
    modelId: input.modelId,
    credentialAlias: input.credentialAlias ?? 'vendor-primary',
    capabilities: input.capabilities ?? ['text.generate'],
    parameters: input.parameters ?? {},
    rateLimit: input.rateLimit ?? null,
    providerOptions: clone(input.providerOptions ?? {}),
    ...(generation === undefined ? {} : { generation }),
    ...(input.usageShape === undefined ? {} : { usageShape: input.usageShape }),
  }
}

function versionRecord(
  profile: SimProfile,
  version: number,
  config: SimProfileConfig,
  sourceVersion: number | null,
  createdAt: string,
): SimVersion {
  return {
    version,
    action: sourceVersion === null ? 'publish' : 'rollback',
    sourceVersion,
    purpose: profile.purpose,
    displayName: profile.displayName,
    config: clone(config),
    changeSummary: null,
    actorId: 'simulator',
    createdAt,
  }
}

export function seedProfile(
  state: SimulatorState,
  ownerNamespace: string,
  input: SimProfileInput,
): SimProfile {
  const now = new Date().toISOString()
  const displayName = input.displayName ?? '合成模型'
  const config = configFromInput(input)
  const profile: SimProfile = {
    profileKey: input.profileKey,
    purpose: input.purpose,
    displayName,
    draft: clone(config),
    enabled: true,
    authorizationState: 'active',
    authorizationExpiresAt: null,
    publishedVersion: input.published === false ? null : 1,
    versions: [],
    rateCount: 0,
    draftUpdatedBy: 'simulator',
    draftUpdatedAt: now,
    createdBy: 'simulator',
    createdAt: now,
    updatedAt: now,
  }
  if (input.published !== false) {
    profile.versions.push(versionRecord(profile, 1, config, null, now))
  }
  profileMap(state, ownerNamespace).set(profile.profileKey, profile)
  return profile
}

export function addProfileVersion(
  profile: SimProfile,
  config: SimProfileConfig,
  input: {
    action: 'publish' | 'rollback'
    sourceVersion: number | null
    changeSummary: string | null
    actorId: string
    now: string
  },
): SimVersion {
  const version: SimVersion = {
    version: profile.versions.length + 1,
    action: input.action,
    sourceVersion: input.sourceVersion,
    purpose: profile.purpose,
    displayName: profile.displayName,
    config: clone(config),
    changeSummary: input.changeSummary,
    actorId: input.actorId,
    createdAt: input.now,
  }
  profile.versions.push(version)
  profile.publishedVersion = version.version
  profile.updatedAt = input.now
  return version
}

function changedConfig(base: SimProfileConfig, change: SimProfileChange): SimProfileConfig {
  const next = clone(base)
  if (change.modelId !== undefined) next.modelId = change.modelId
  if (change.provider !== undefined) next.provider = change.provider
  if (change.credentialAlias !== undefined) next.credentialAlias = change.credentialAlias
  if (change.capabilities !== undefined) next.capabilities = clone(change.capabilities)
  if (change.parameters !== undefined) next.parameters = clone(change.parameters)
  if (change.rateLimit !== undefined) next.rateLimit = clone(change.rateLimit)
  if (change.providerOptions !== undefined) next.providerOptions = clone(change.providerOptions)
  if (change.generation !== undefined) next.generation = clone(change.generation)
  return next
}

function latestVersion(profile: SimProfile) {
  const version = profile.versions[profile.versions.length - 1]
  if (!version) throw new Error('模型配置没有版本')
  return version
}

export function publishProfile(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
  change: SimProfileChange,
): number {
  const profile = getProfile(state, ownerNamespace, profileKey)
  if (!profile) throw new Error(`缺少模型配置 ${profileKey}`)
  const now = new Date().toISOString()
  const base = latestVersion(profile).config
  profile.draft = changedConfig(base, change)
  profile.draftUpdatedBy = 'simulator'
  profile.draftUpdatedAt = now
  if (change.displayName !== undefined) profile.displayName = change.displayName
  return addProfileVersion(profile, profile.draft, {
    action: 'publish',
    sourceVersion: null,
    changeSummary: null,
    actorId: 'simulator',
    now,
  }).version
}

export function rollbackProfile(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
  targetVersion: number,
): number {
  const profile = getProfile(state, ownerNamespace, profileKey)
  if (!profile) throw new Error(`缺少模型配置 ${profileKey}`)
  const target = profile.versions.find((item) => item.version === targetVersion)
  if (!target) throw new Error(`缺少模型版本 ${targetVersion}`)
  return addProfileVersion(profile, target.config, {
    action: 'rollback',
    sourceVersion: targetVersion,
    changeSummary: null,
    actorId: 'simulator',
    now: new Date().toISOString(),
  }).version
}

export function setProfileEnabled(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
  enabled: boolean,
): void {
  const profile = getProfile(state, ownerNamespace, profileKey)
  if (!profile) throw new Error(`缺少模型配置 ${profileKey}`)
  profile.enabled = enabled
  profile.updatedAt = new Date().toISOString()
}

export function setAuthorization(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
  authorizationState: 'active' | 'revoked',
  authorizationExpiresAt: string | null,
): void {
  const profile = getProfile(state, ownerNamespace, profileKey)
  if (!profile) throw new Error(`缺少模型配置 ${profileKey}`)
  profile.authorizationState = authorizationState
  profile.authorizationExpiresAt = authorizationExpiresAt
  profile.updatedAt = new Date().toISOString()
}

export function seedCredential(
  state: SimulatorState,
  ownerNamespace: string,
  input: {
    alias: string
    provider?: string
    mode?: 'mock' | 'encrypted'
    secret?: string
  },
): SimCredential {
  const now = new Date().toISOString()
  const mode = input.mode ?? 'encrypted'
  const credential: SimCredential = {
    alias: input.alias,
    provider: input.provider ?? 'http',
    mode,
    secret: input.secret ?? `synthetic-secret-${input.alias}`,
    status: 'active',
    keyId: mode === 'mock' ? null : 'synthetic-key-1',
    fingerprint: createHash('sha256').update(input.alias, 'utf8').digest('hex').slice(0, 16),
    createdBy: 'simulator',
    updatedBy: 'simulator',
    createdAt: now,
    updatedAt: now,
  }
  credentialMap(state, ownerNamespace).set(credential.alias, credential)
  return credential
}

export function setCredentialStatus(
  state: SimulatorState,
  ownerNamespace: string,
  alias: string,
  status: 'active' | 'revoked',
): void {
  const credential = getCredential(state, ownerNamespace, alias)
  if (!credential) throw new Error(`缺少模型凭据 ${alias}`)
  credential.status = status
  credential.updatedAt = new Date().toISOString()
}

export function requireProfile(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
): SimProfile {
  const profile = getProfile(state, ownerNamespace, profileKey)
  if (!profile) throw new SimHttpError(404, 'MODEL_PROFILE_NOT_FOUND')
  return profile
}
