import { randomUUID } from 'node:crypto'
import {
  SimHttpError,
  type SimCredential,
  type SimInvocation,
  type SimInvocationInput,
  type SimProfile,
  type SimProfileConfig,
  type SimRequestClaims,
  type SimUsage,
  type SimulatorState,
} from './mp-005-simulator-types.mts'
import { buildModeOutcome, validateInvocationModes } from './mp-005-simulator-modes.mts'
import { validateGenerationRequest } from './mp-005-simulator-generation.mts'
import { SYNTHETIC_USAGE, completePendingInvocation, syntheticOutput } from './mp-005-simulator-complete.mts'
import { normalizeParameters, sha256 } from './mp-005-simulator-params.mts'
import { catalogKeyOf, getCredential, getProfile, requireProfile } from './mp-005-simulator-state.mts'
import { authorizationOf, capabilityView } from './mp-005-simulator-capability.mts'

function shapedUsage(config: SimProfileConfig, usage: SimUsage | null): SimUsage | null {
  if (usage === null || config.usageShape !== 'tokens-only') return usage
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
  }
}

export type SimSubmitResult = {
  readonly status: 200 | 202
  readonly replayed: boolean
  readonly invocation: SimInvocation
}

export function capabilityViews(
  state: SimulatorState,
  _ownerNamespace: string,
  purpose: string | undefined,
  includeGeneration = false,
) {
  const profiles = state.profiles.get(catalogKeyOf(state))
  if (!profiles) return []
  const views = []
  for (const profile of [...profiles.values()].sort((left, right) =>
    left.profileKey.localeCompare(right.profileKey),
  )) {
    if (profile.publishedVersion === null) continue
    if (purpose !== undefined && profile.purpose !== purpose) continue
    const version = profile.versions.find((item) => item.version === profile.publishedVersion)
    if (!version) continue
    views.push({
      ...capabilityView(profile, version.config, Date.now(), includeGeneration),
      ...state.capabilityExtra,
    })
  }
  return views
}

export function invocationView(invocation: SimInvocation) {
  return {
    invocationId: invocation.id,
    usageId: invocation.usageId,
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
    stream: invocation.stream,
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

function digestOf(input: SimInvocationInput): string {
  return sha256({
    ...(input.expectedPriceVersion && { expectedPriceVersion: input.expectedPriceVersion }),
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

type InvocationResult = {
  readonly status: SimInvocation['status']
  readonly output: unknown
  readonly error: SimInvocation['error']
  readonly usage: SimInvocation['usage']
  readonly stream: SimInvocation['stream']
  readonly completed: boolean
}

function modeResult(outcome: ReturnType<typeof buildModeOutcome>): InvocationResult | undefined {
  if (outcome === undefined) return undefined
  return {
    status: outcome.status,
    output: outcome.output,
    error: outcome.error,
    usage: outcome.usage,
    stream: outcome.stream,
    completed: true,
  }
}

function pendingResult(input: Record<string, unknown>): InvocationResult {
  return {
    status: 'pending',
    output: null,
    error: null,
    usage: null,
    stream: input.stream === true ? { complete: false, chunkCount: 0 } : null,
    completed: false,
  }
}

function syncResult(
  active: ActiveVersion,
  parameters: Record<string, unknown>,
  input?: Record<string, unknown>,
): InvocationResult {
  return {
    status: 'succeeded',
    output: syntheticOutput(active.config, active.version, parameters, input),
    error: null,
    usage: SYNTHETIC_USAGE,
    stream: null,
    completed: true,
  }
}

function isAsyncProvider(config: SimProfileConfig): boolean {
  return config.providerOptions.async === true || config.modelId.includes('async')
}

function invocationResult(
  input: Record<string, unknown>,
  outcome: ReturnType<typeof buildModeOutcome>,
  active: ActiveVersion,
  parameters: Record<string, unknown>,
): InvocationResult {
  const asyncProvider = isAsyncProvider(active.config)
  const hasModeInput = input.depth !== undefined || input.generation !== undefined
  if (hasModeInput && asyncProvider) return pendingResult(input)
  const mode = modeResult(outcome)
  if (mode !== undefined) return mode
  return asyncProvider ? pendingResult(input) : syncResult(active, parameters, input)
}

function modeInputFields(input: Record<string, unknown>) {
  return {
    ...(input.depth === undefined ? {} : { depth: input.depth }),
    ...(input.generation === undefined ? {} : { generation: structuredClone(input.generation) }),
  }
}

function buildInvocation(state: SimulatorState, seed: InvocationSeed): SimInvocation {
  const { claims, input, active, parameters, credential } = seed
  const now = new Date().toISOString()
  const outcome = buildModeOutcome(input.input, active.config.modelId, parameters)
  const hasMode = input.input.depth !== undefined || input.input.generation !== undefined
  const asyncTask = isAsyncProvider(active.config) && (hasMode || outcome === undefined)
  const result = invocationResult(input.input, outcome, active, parameters)
  const providerRequestId = `provider-${++state.sequence}`
  const id = randomUUID()
  const cost = state.prices.get(input.profileKey)
  const invocation: SimInvocation = {
    id,
    ...(input.expectedPriceVersion && cost && { cost: { ...cost } }),
    usageId: `usage_${id}`,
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
    ...modeInputFields(input.input),
    inputDigest: sha256(input.input),
    providerRequestId,
    status: result.status,
    cancelRequested: false,
    output: result.output,
    error: result.error,
    usage: shapedUsage(active.config, result.usage),
    stream: result.stream,
    createdAt: now,
    updatedAt: now,
    completedAt: result.completed ? now : null,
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
  streaming = false,
): SimSubmitResult {
  validateInvocationModes(input.input, streaming)
  const digest = digestOf(input)
  const existing = findByIdempotency(state, claims.ownerNamespace, input.idempotencyKey)
  if (existing !== undefined) return replayOrConflict(existing, digest)
  const { profile, ...selection } = resolveSubmission(state, claims, input)
  if (
    input.expectedPriceVersion &&
    input.expectedPriceVersion !== state.prices.get(input.profileKey)?.priceVersion
  )
    throw new SimHttpError(409, 'PRICE_CHANGED')
  enforceRateLimit(profile, selection.active.config)
  const invocation = buildInvocation(state, { claims, input, traceId, digest, ...selection })
  recordSubmission(state, invocation)
  return { status: 202, replayed: false, invocation }
}

export function resolveSubmission(
  state: SimulatorState,
  claims: SimRequestClaims,
  input: SimInvocationInput,
) {
  const profile = requireProfile(state, claims.ownerNamespace, input.profileKey)
  const active = activeVersion(profile, input)
  const expected = input.expectedModel
  if (expected && (expected.modelId !== active.config.modelId || expected.configVersion !== active.version)) {
    throw new SimHttpError(409, 'MODEL_CONFIG_CHANGED')
  }
  if (input.input.depth !== undefined && active.config.provider === 'bailian') {
    throw new SimHttpError(422, 'MODEL_DEPTH_UNSUPPORTED')
  }
  const parameters = normalizeParameters(active.config.parameters, input.parameters)
  if (parameters === undefined) throw new SimHttpError(400, 'MODEL_INVALID_PARAMETERS')
  if (input.input.generation !== undefined) {
    validateGenerationRequest(
      active.config.generation,
      active.config.provider,
      active.config.capabilities,
      input.input,
      parameters,
    )
  }
  const credential = requireActiveCredential(state, claims.ownerNamespace, active.config)
  return { profile, active, parameters, credential }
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
  const outcomeStatus = completePendingInvocation(invocation, context.config, context.version)
  invocation.usage = shapedUsage(context.config, invocation.usage)
  const now = new Date().toISOString()
  state.operations.push({
    kind: 'lookup',
    invocationId: invocation.id,
    modelId: context.config.modelId,
    configVersion: context.version,
    credentialAlias: context.credential.alias,
    providerRequestId: invocation.providerRequestId,
    outcome: outcomeStatus,
  })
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
