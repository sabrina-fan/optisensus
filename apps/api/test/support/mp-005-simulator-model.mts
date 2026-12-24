import { createHash, randomUUID } from 'node:crypto'
import {
  SimHttpError,
  type SimCredential,
  type SimInvocation,
  type SimParameterField,
  type SimProfile,
  type SimProfileConfig,
  type SimRequestClaims,
  type SimulatorState,
  type SimUsage,
} from './mp-005-simulator-types.mts'
import { getCredential, getProfile, requireProfile } from './mp-005-simulator-state.mts'

export type SimInvocationInput = {
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly parameters: Record<string, unknown>
  readonly input: Record<string, unknown>
}

export type SimSubmitResult = {
  readonly status: 200 | 202
  readonly replayed: boolean
  readonly invocation: SimInvocation
}

const SYNTHETIC_USAGE: SimUsage = {
  inputTokens: 4,
  outputTokens: 2,
  totalTokens: 6,
  providerFeeMicros: 0,
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256(value: unknown): string {
  return createHash('sha256').update(canonical(value), 'utf8').digest('hex')
}

function matchesString(field: SimParameterField, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (field.minLength !== undefined && value.length < field.minLength) return false
  if (field.maxLength !== undefined && value.length > field.maxLength) return false
  return true
}

function matchesNumber(field: SimParameterField, value: unknown): boolean {
  if (field.type === 'integer') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) return false
  } else if (typeof value !== 'number' || !Number.isFinite(value)) {
    return false
  }
  if (field.min !== undefined && value < field.min) return false
  if (field.max !== undefined && value > field.max) return false
  return true
}

function matchesField(field: SimParameterField, value: unknown): boolean {
  if (field.type === 'string') return matchesString(field, value)
  if (field.type === 'enum') return typeof value === 'string' && (field.enum ?? []).includes(value)
  if (field.type === 'boolean') return typeof value === 'boolean'
  return matchesNumber(field, value)
}

function normalizeParameters(
  fields: Record<string, SimParameterField>,
  supplied: Record<string, unknown>,
): Record<string, unknown> | undefined {
  for (const key of Object.keys(supplied)) {
    if (!Object.hasOwn(fields, key)) return undefined
  }
  const normalized: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(fields)) {
    if (Object.hasOwn(supplied, name)) {
      const value = supplied[name]
      if (!matchesField(field, value)) return undefined
      normalized[name] = value
    } else if (field.default !== undefined) {
      normalized[name] = field.default
    } else if (field.required === true) {
      return undefined
    }
  }
  return normalized
}

function authorizationOf(profile: SimProfile, nowMs: number) {
  const expired =
    profile.authorizationExpiresAt !== null && Date.parse(profile.authorizationExpiresAt) <= nowMs
  return {
    expired,
    view: {
      state: profile.authorizationState,
      authorized: profile.authorizationState === 'active' && !expired,
      expiresAt: profile.authorizationExpiresAt,
    },
  }
}

function capabilityView(profile: SimProfile, config: SimProfileConfig, nowMs: number) {
  const authorization = authorizationOf(profile, nowMs)
  let unavailableReason: string | null = null
  if (!profile.enabled) unavailableReason = 'MODEL_PROFILE_DISABLED'
  else if (profile.authorizationState !== 'active') unavailableReason = 'MODEL_AUTHORIZATION_REVOKED'
  else if (authorization.expired) unavailableReason = 'MODEL_AUTHORIZATION_EXPIRED'
  return {
    profileKey: profile.profileKey,
    purpose: profile.purpose,
    displayName: profile.displayName,
    provider: config.provider,
    modelId: config.modelId,
    capabilities: config.capabilities,
    configVersion: profile.publishedVersion,
    parameters: config.parameters,
    rateLimit: config.rateLimit,
    available: unavailableReason === null,
    unavailableReason,
    authorization: authorization.view,
  }
}

export function capabilityViews(state: SimulatorState, ownerNamespace: string, purpose: string | undefined) {
  const profiles = state.profiles.get(ownerNamespace)
  if (!profiles) return []
  const views = []
  for (const profile of [...profiles.values()].sort((left, right) =>
    left.profileKey.localeCompare(right.profileKey),
  )) {
    if (profile.publishedVersion === null) continue
    if (purpose !== undefined && profile.purpose !== purpose) continue
    const version = profile.versions.find((item) => item.version === profile.publishedVersion)
    if (!version) continue
    views.push({ ...capabilityView(profile, version.config, Date.now()), ...state.capabilityExtra })
  }
  return views
}

export function invocationView(invocation: SimInvocation) {
  return {
    invocationId: invocation.id,
    status: invocation.status,
    purpose: invocation.purpose,
    profileKey: invocation.profileKey,
    configVersion: invocation.configVersion,
    provider: invocation.provider,
    modelId: invocation.modelId,
    credentialAlias: invocation.credentialAlias,
    parameters: invocation.parameters,
    inputDigest: invocation.inputDigest,
    providerRequestId: invocation.providerRequestId,
    cancelRequested: invocation.cancelRequested,
    output: invocation.output,
    error: invocation.error,
    usage: invocation.usage,
    createdAt: invocation.createdAt,
    updatedAt: invocation.updatedAt,
    completedAt: invocation.completedAt,
  }
}

function findByIdempotency(
  state: SimulatorState,
  ownerNamespace: string,
  idempotencyKey: string,
): SimInvocation | undefined {
  const existing = state.idempotency.get(`${ownerNamespace}|${idempotencyKey}`)
  return existing?.ownerNamespace === ownerNamespace ? existing : undefined
}

function syntheticOutput(
  config: SimProfileConfig,
  configVersion: number,
  parameters: Record<string, unknown>,
): unknown {
  return {
    text: `synthetic:${config.modelId}:v${configVersion}`,
    parameters,
  }
}

function digestOf(input: SimInvocationInput): string {
  return sha256({
    purpose: input.purpose,
    profileKey: input.profileKey,
    parameters: input.parameters,
    input: input.input,
  })
}

type ActiveVersion = { version: number; config: SimProfileConfig }

type InvocationSeed = {
  claims: SimRequestClaims
  input: SimInvocationInput
  traceId: string
  digest: string
  active: ActiveVersion
  parameters: Record<string, unknown>
  credential: SimCredential
}

function checkProfileState(profile: SimProfile, input: SimInvocationInput): number {
  if (profile.purpose !== input.purpose) throw new SimHttpError(400, 'MODEL_PURPOSE_MISMATCH')
  if (profile.publishedVersion === null) throw new SimHttpError(409, 'MODEL_PROFILE_NOT_PUBLISHED')
  if (!profile.enabled) throw new SimHttpError(403, 'MODEL_PROFILE_DISABLED')
  if (profile.authorizationState !== 'active') {
    throw new SimHttpError(403, 'MODEL_AUTHORIZATION_REVOKED')
  }
  if (authorizationOf(profile, Date.now()).expired) {
    throw new SimHttpError(403, 'MODEL_AUTHORIZATION_EXPIRED')
  }
  return profile.publishedVersion
}

function activeVersion(profile: SimProfile, input: SimInvocationInput): ActiveVersion {
  const versionNumber = checkProfileState(profile, input)
  const version = profile.versions.find((item) => item.version === versionNumber)
  if (!version) throw new SimHttpError(500, 'MODEL_CONFIG_UNAVAILABLE')
  return { version: version.version, config: version.config }
}

function requireActiveCredential(
  state: SimulatorState,
  ownerNamespace: string,
  config: SimProfileConfig,
): SimCredential {
  const credential = getCredential(state, ownerNamespace, config.credentialAlias)
  if (!credential || credential.provider !== config.provider) {
    throw new SimHttpError(403, 'MODEL_CREDENTIAL_MISSING')
  }
  if (credential.status !== 'active') throw new SimHttpError(403, 'MODEL_CREDENTIAL_REVOKED')
  return credential
}

function enforceRateLimit(profile: SimProfile, config: SimProfileConfig): void {
  if (config.rateLimit === null) return
  if (profile.rateCount >= config.rateLimit.maxRequests) {
    throw new SimHttpError(429, 'MODEL_RATE_LIMITED', true)
  }
  profile.rateCount += 1
}

function buildInvocation(state: SimulatorState, seed: InvocationSeed): SimInvocation {
  const { claims, input, active, parameters, credential } = seed
  const now = new Date().toISOString()
  const asyncTask = active.config.providerOptions.async === true || active.config.modelId.includes('async')
  const providerRequestId = `provider-${++state.sequence}`
  const invocation: SimInvocation = {
    id: randomUUID(),
    ownerNamespace: claims.ownerNamespace,
    actorId: claims.actorId,
    traceId: seed.traceId,
    idempotencyKey: input.idempotencyKey,
    requestDigest: seed.digest,
    purpose: input.purpose,
    profileKey: input.profileKey,
    configVersion: active.version,
    provider: active.config.provider,
    modelId: active.config.modelId,
    credentialAlias: credential.alias,
    parameters,
    inputDigest: sha256(input.input),
    providerRequestId,
    status: asyncTask ? 'pending' : 'succeeded',
    cancelRequested: false,
    output: asyncTask ? null : syntheticOutput(active.config, active.version, parameters),
    error: null,
    usage: asyncTask ? null : SYNTHETIC_USAGE,
    createdAt: now,
    updatedAt: now,
    completedAt: asyncTask ? null : now,
    async: asyncTask,
  }
  state.invocations.set(invocation.id, invocation)
  state.idempotency.set(`${claims.ownerNamespace}|${input.idempotencyKey}`, invocation)
  return invocation
}

function recordSubmission(state: SimulatorState, invocation: SimInvocation): void {
  state.operations.push({
    kind: 'submit',
    invocationId: invocation.id,
    modelId: invocation.modelId,
    configVersion: invocation.configVersion,
    credentialAlias: invocation.credentialAlias,
    providerRequestId: invocation.providerRequestId,
    outcome: invocation.status,
  })
}

function replayOrConflict(existing: SimInvocation, digest: string): SimSubmitResult {
  if (existing.requestDigest !== digest) {
    throw new SimHttpError(409, 'MODEL_IDEMPOTENCY_CONFLICT')
  }
  return { status: 200, replayed: true, invocation: existing }
}

export function submitInvocation(
  state: SimulatorState,
  claims: SimRequestClaims,
  input: SimInvocationInput,
  traceId: string,
): SimSubmitResult {
  const digest = digestOf(input)
  const existing = findByIdempotency(state, claims.ownerNamespace, input.idempotencyKey)
  if (existing !== undefined) return replayOrConflict(existing, digest)
  const profile = requireProfile(state, claims.ownerNamespace, input.profileKey)
  const active = activeVersion(profile, input)
  const parameters = normalizeParameters(active.config.parameters, input.parameters)
  if (parameters === undefined) throw new SimHttpError(400, 'MODEL_INVALID_PARAMETERS')
  const credential = requireActiveCredential(state, claims.ownerNamespace, active.config)
  enforceRateLimit(profile, active.config)
  const invocation = buildInvocation(state, {
    claims,
    input,
    traceId,
    digest,
    active,
    parameters,
    credential,
  })
  recordSubmission(state, invocation)
  return { status: 202, replayed: false, invocation }
}

function requireInvocation(
  state: SimulatorState,
  ownerNamespace: string,
  invocationId: string,
): SimInvocation {
  const invocation = state.invocations.get(invocationId)
  if (!invocation || invocation.ownerNamespace !== ownerNamespace) {
    throw new SimHttpError(404, 'MODEL_INVOCATION_NOT_FOUND')
  }
  return invocation
}

function pinnedContext(state: SimulatorState, invocation: SimInvocation) {
  const profile = getProfile(state, invocation.ownerNamespace, invocation.profileKey)
  const version = profile?.versions.find((item) => item.version === invocation.configVersion)
  if (!version) throw new SimHttpError(500, 'MODEL_CONFIG_UNAVAILABLE')
  const credential = getCredential(state, invocation.ownerNamespace, version.config.credentialAlias)
  if (!credential) throw new SimHttpError(403, 'MODEL_CREDENTIAL_MISSING')
  return { version: version.version, config: version.config, credential }
}

export function lookupInvocation(
  state: SimulatorState,
  ownerNamespace: string,
  invocationId: string,
): SimInvocation {
  const invocation = requireInvocation(state, ownerNamespace, invocationId)
  if (invocation.status !== 'pending' && invocation.status !== 'running') return invocation
  if (invocation.providerRequestId === null) return invocation
  const context = pinnedContext(state, invocation)
  if (context.credential.status !== 'active') return invocation
  state.operations.push({
    kind: 'lookup',
    invocationId: invocation.id,
    modelId: context.config.modelId,
    configVersion: context.version,
    credentialAlias: context.credential.alias,
    providerRequestId: invocation.providerRequestId,
    outcome: 'succeeded',
  })
  const now = new Date().toISOString()
  invocation.status = 'succeeded'
  invocation.output = syntheticOutput(context.config, context.version, invocation.parameters)
  invocation.usage = SYNTHETIC_USAGE
  invocation.completedAt = now
  invocation.updatedAt = now
  return invocation
}

export function cancelInvocation(
  state: SimulatorState,
  ownerNamespace: string,
  invocationId: string,
): SimInvocation {
  const invocation = requireInvocation(state, ownerNamespace, invocationId)
  if (invocation.status === 'cancelled') return invocation
  if (invocation.status !== 'pending' && invocation.status !== 'running') {
    throw new SimHttpError(409, 'MODEL_INVOCATION_NOT_CANCELLABLE')
  }
  if (invocation.providerRequestId === null) {
    throw new SimHttpError(409, 'MODEL_INVOCATION_NOT_CANCELLABLE')
  }
  if (invocation.modelId.includes('no-cancel')) {
    throw new SimHttpError(409, 'MODEL_CANCEL_UNSUPPORTED')
  }
  const context = pinnedContext(state, invocation)
  if (context.credential.status !== 'active') {
    throw new SimHttpError(403, 'MODEL_CREDENTIAL_REVOKED')
  }
  const now = new Date().toISOString()
  state.operations.push({
    kind: 'cancel',
    invocationId: invocation.id,
    modelId: context.config.modelId,
    configVersion: context.version,
    credentialAlias: context.credential.alias,
    providerRequestId: invocation.providerRequestId,
    outcome: 'cancelled',
  })
  invocation.status = 'cancelled'
  invocation.cancelRequested = true
  invocation.completedAt = now
  invocation.updatedAt = now
  return invocation
}
