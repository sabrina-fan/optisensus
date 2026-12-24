import {
  SimHttpError,
  type SimCredential,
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
    options,
    speech: { records: new Map(), idempotency: new Map(), sequence: 0, extra: undefined },
    requests: [],
    operations: [],
    profiles: new Map(),
    credentials: new Map(),
    invocations: new Map(),
    idempotency: new Map(),
    failures: [],
    override: undefined,
    capabilityExtra: undefined,
    sequence: 0,
  }
}

export function profileMap(state: SimulatorState, ownerNamespace: string): Map<string, SimProfile> {
  let map = state.profiles.get(ownerNamespace)
  if (!map) {
    map = new Map()
    state.profiles.set(ownerNamespace, map)
  }
  return map
}

export function credentialMap(state: SimulatorState, ownerNamespace: string): Map<string, SimCredential> {
  let map = state.credentials.get(ownerNamespace)
  if (!map) {
    map = new Map()
    state.credentials.set(ownerNamespace, map)
  }
  return map
}

export function getProfile(
  state: SimulatorState,
  ownerNamespace: string,
  profileKey: string,
): SimProfile | undefined {
  return state.profiles.get(ownerNamespace)?.get(profileKey)
}

export function getCredential(
  state: SimulatorState,
  ownerNamespace: string,
  alias: string,
): SimCredential | undefined {
  return state.credentials.get(ownerNamespace)?.get(alias)
}

function configFromInput(input: SimProfileInput): SimProfileConfig {
  return {
    provider: input.provider ?? 'http',
    modelId: input.modelId,
    credentialAlias: input.credentialAlias ?? 'vendor-primary',
    capabilities: input.capabilities ?? ['text.generate'],
    parameters: input.parameters ?? {},
    rateLimit: input.rateLimit ?? null,
  }
}

export function seedProfile(
  state: SimulatorState,
  ownerNamespace: string,
  input: SimProfileInput,
): SimProfile {
  const profile: SimProfile = {
    profileKey: input.profileKey,
    purpose: input.purpose,
    displayName: input.displayName ?? '合成模型',
    enabled: true,
    authorizationState: 'active',
    authorizationExpiresAt: null,
    publishedVersion: input.published === false ? null : 1,
    versions: [{ version: 1, config: configFromInput(input) }],
    rateCount: 0,
  }
  profileMap(state, ownerNamespace).set(profile.profileKey, profile)
  return profile
}

function changedConfig(base: SimProfileConfig, change: SimProfileChange): SimProfileConfig {
  const next = clone(base)
  if (change.modelId !== undefined) next.modelId = change.modelId
  if (change.provider !== undefined) next.provider = change.provider
  if (change.credentialAlias !== undefined) next.credentialAlias = change.credentialAlias
  if (change.capabilities !== undefined) next.capabilities = clone(change.capabilities)
  if (change.parameters !== undefined) next.parameters = clone(change.parameters)
  if (change.rateLimit !== undefined) next.rateLimit = clone(change.rateLimit)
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
  const nextVersion = profile.versions.length + 1
  const base = latestVersion(profile).config
  profile.versions.push({ version: nextVersion, config: changedConfig(base, change) })
  profile.publishedVersion = nextVersion
  if (change.displayName !== undefined) profile.displayName = change.displayName
  return nextVersion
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
  const nextVersion = profile.versions.length + 1
  profile.versions.push({ version: nextVersion, config: clone(target.config) })
  profile.publishedVersion = nextVersion
  return nextVersion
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
  const credential: SimCredential = {
    alias: input.alias,
    provider: input.provider ?? 'http',
    mode: input.mode ?? 'encrypted',
    secret: input.secret ?? `synthetic-secret-${input.alias}`,
    status: 'active',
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
