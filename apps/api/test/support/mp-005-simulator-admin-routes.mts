import type { IncomingMessage, ServerResponse } from 'node:http'
import { assertIdentityHeaders, authenticate } from './mp-005-simulator-auth.mts'
import { readJson, sendJson } from './mp-005-simulator-http.mts'
import {
  adminCredentialView,
  createAdminCredential,
  createAdminProfile,
  adminProfileView,
  listAdminCredentials,
  listAdminProfiles,
  listAdminVersions,
  publishAdminProfile,
  revokeAdminCredential,
  rollbackAdminProfile,
  rotateAdminCredential,
  updateAdminDraft,
} from './mp-005-simulator-admin-model.mts'
import { requireProfile, setAuthorization, setProfileEnabled } from './mp-005-simulator-state.mts'
import { parseGenerationConfigInput } from './mp-005-simulator-generation.mts'
import {
  SIM005_VERSION,
  SimHttpError,
  type SimParameterField,
  type SimProfileConfig,
  type SimRequestRecord,
  type SimulatorState,
} from './mp-005-simulator-types.mts'

const PURPOSE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const PROVIDER = /^[a-z][a-z0-9-]{0,31}$/u
const MODEL_ID = /^[A-Za-z0-9._:/@-]{1,128}$/u
const CAPABILITY = /^[a-z][a-z0-9._-]{0,63}$/u
const PARAMETER = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}
const CONFIG_KEYS = ['provider', 'modelId', 'credentialAlias', 'capabilities', 'parameters']
const CONFIG_ALLOWED = new Set([...CONFIG_KEYS, 'rateLimit', 'providerOptions', 'generation'])
const FIELD_KEYS = new Set(['type', 'required', 'default', 'min', 'max', 'minLength', 'maxLength', 'enum'])

type AdminContext = {
  readonly state: SimulatorState
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly url: URL
  readonly record: SimRequestRecord
  readonly trace: { value: string }
}

function invalid(): never {
  throw new SimHttpError(400, 'INVALID_REQUEST')
}

function configInvalid(): never {
  throw new SimHttpError(400, 'MODEL_CONFIG_INVALID')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function adminClaims(ctx: AdminContext) {
  const claims = authenticate(ctx.request, ctx.state, 'model.admin')
  assertIdentityHeaders(ctx.request, claims)
  ctx.record.claims = claims
  return claims
}

function exactKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  const allowed = new Set([...required, ...optional])
  if (Object.keys(record).some((key) => !allowed.has(key))) invalid()
  if (required.some((key) => !Object.hasOwn(record, key))) invalid()
}

function patternOf(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) invalid()
  return value
}

function parseChangeSummary(record: Record<string, unknown>): string | null {
  if (!Object.hasOwn(record, 'changeSummary')) return null
  const raw = record.changeSummary
  if (raw === null) return null
  if (typeof raw !== 'string') invalid()
  const trimmed = raw.trim()
  if (trimmed.length > 500 || hasControlCharacter(trimmed)) invalid()
  return trimmed.length === 0 ? null : trimmed
}

function parseCapabilities(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) configInvalid()
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || !CAPABILITY.test(item) || seen.has(item)) configInvalid()
    seen.add(item)
  }
  return value as string[]
}

function isFieldType(value: unknown): value is SimParameterField['type'] {
  return (
    value === 'string' || value === 'number' || value === 'integer' || value === 'boolean' || value === 'enum'
  )
}

function parseFieldBounds(record: Record<string, unknown>, field: SimParameterField): void {
  for (const key of ['min', 'max', 'minLength', 'maxLength'] as const) {
    if (!Object.hasOwn(record, key)) continue
    const raw = record[key]
    if (typeof raw !== 'number' || !Number.isFinite(raw)) configInvalid()
    const isLength = key === 'minLength' || key === 'maxLength'
    if (isLength && (!Number.isSafeInteger(raw) || raw < 0)) configInvalid()
    field[key] = raw
  }
}

function parseFieldEnum(record: Record<string, unknown>, field: SimParameterField): void {
  if (!Object.hasOwn(record, 'enum')) return
  const raw = record.enum
  if (!Array.isArray(raw) || raw.length === 0 || raw.some((item) => typeof item !== 'string')) {
    configInvalid()
  }
  field.enum = raw as string[]
}

function parseParameterField(value: unknown): SimParameterField {
  if (!isRecord(value) || Object.keys(value).some((key) => !FIELD_KEYS.has(key))) configInvalid()
  const type = value.type
  if (!isFieldType(type)) configInvalid()
  if (value.required !== undefined && typeof value.required !== 'boolean') configInvalid()
  const field: SimParameterField = { type, required: value.required === true }
  if (Object.hasOwn(value, 'default')) field.default = value.default
  parseFieldBounds(value, field)
  parseFieldEnum(value, field)
  return field
}

function parseParameters(value: unknown): Record<string, SimParameterField> {
  if (!isRecord(value) || Object.keys(value).length > 32) configInvalid()
  const parameters: Record<string, SimParameterField> = {}
  for (const name of Object.keys(value)) {
    if (!PARAMETER.test(name)) configInvalid()
    parameters[name] = parseParameterField(value[name])
  }
  return parameters
}

function validateIntRange(value: unknown, min: number, max: number): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    configInvalid()
  }
}

function validateRateLimit(value: unknown): void {
  if (value === undefined || value === null) return
  if (!isRecord(value)) configInvalid()
  exactKeys(value, ['maxRequests', 'windowMs'])
  validateIntRange(value.maxRequests, 1, 100_000)
  validateIntRange(value.windowMs, 1000, 3_600_000)
}

function validateConfigShape(value: unknown): asserts value is Record<string, unknown> {
  if (!isRecord(value) || Object.keys(value).some((key) => !CONFIG_ALLOWED.has(key))) configInvalid()
  if (CONFIG_KEYS.some((key) => !Object.hasOwn(value, key))) configInvalid()
  patternOf(value.provider, PROVIDER)
  patternOf(value.modelId, MODEL_ID)
  patternOf(value.credentialAlias, KEY)
  if (value.providerOptions !== undefined && !isRecord(value.providerOptions)) configInvalid()
  validateRateLimit(value.rateLimit)
}

function parseConfig(value: unknown): SimProfileConfig {
  validateConfigShape(value)
  const generation = value.generation === undefined ? undefined : parseGenerationConfigInput(value.generation)
  if (value.generation !== undefined && generation === undefined) configInvalid()
  return {
    provider: value.provider as string,
    modelId: value.modelId as string,
    credentialAlias: value.credentialAlias as string,
    capabilities: parseCapabilities(value.capabilities),
    parameters: parseParameters(value.parameters),
    rateLimit: value.rateLimit === undefined ? null : (value.rateLimit as SimProfileConfig['rateLimit']),
    providerOptions:
      value.providerOptions === undefined ? {} : (value.providerOptions as Record<string, unknown>),
    ...(generation === undefined ? {} : { generation }),
  }
}

function envelope(ctx: AdminContext, extra: Record<string, unknown>): Record<string, unknown> {
  return { contractVersion: SIM005_VERSION, traceId: ctx.trace.value, ...extra }
}

function parseCreate(body: unknown) {
  if (!isRecord(body)) invalid()
  exactKeys(body, ['profileKey', 'purpose', 'config'], ['displayName'])
  const profileKey = patternOf(body.profileKey, KEY)
  const purpose = patternOf(body.purpose, PURPOSE)
  let displayName = profileKey
  if (Object.hasOwn(body, 'displayName')) {
    if (typeof body.displayName !== 'string') configInvalid()
    displayName = body.displayName.trim()
    if (displayName.length < 1 || displayName.length > 100 || hasControlCharacter(displayName))
      configInvalid()
  }
  return { profileKey, purpose, displayName, config: parseConfig(body.config) }
}

function parseAuthExpiresAt(body: Record<string, unknown>): string | null {
  if (!Object.hasOwn(body, 'expiresAt') || body.expiresAt === null || body.expiresAt === undefined) {
    return null
  }
  if (typeof body.expiresAt !== 'string' || Number.isNaN(Date.parse(body.expiresAt))) invalid()
  return new Date(body.expiresAt).toISOString()
}

function parseAuthorization(body: unknown): { state: 'active' | 'revoked'; expiresAt: string | null } {
  if (!isRecord(body)) invalid()
  exactKeys(body, ['state'], ['expiresAt'])
  const state = body.state
  if (state !== 'active' && state !== 'revoked') invalid()
  const expiresAt = parseAuthExpiresAt(body)
  if (state === 'revoked' && expiresAt !== null) invalid()
  return { state, expiresAt }
}

async function bodyOf(ctx: AdminContext): Promise<unknown> {
  const body = await readJson(ctx.request)
  ctx.record.body = body
  return body
}

type ProfileActionInput = {
  readonly ctx: AdminContext
  readonly claims: { ownerNamespace: string; actorId: string }
  readonly profileKey: string
  readonly action: string
  readonly body: unknown
  readonly now: string
}

function sendProfile(ctx: AdminContext, claims: { ownerNamespace: string }, profileKey: string): void {
  const profile = requireProfile(ctx.state, claims.ownerNamespace, profileKey)
  sendJson(ctx.response, 200, envelope(ctx, { profile: adminProfileView(ctx.state, profile) }))
}

async function handleProfileCollection(ctx: AdminContext, method: string): Promise<void> {
  if (method === 'GET') {
    const claims = adminClaims(ctx)
    const rawPurpose = ctx.url.searchParams.get('purpose')
    const purpose = rawPurpose === null ? undefined : patternOf(rawPurpose, PURPOSE)
    sendJson(
      ctx.response,
      200,
      envelope(ctx, { profiles: listAdminProfiles(ctx.state, claims.ownerNamespace, purpose) }),
    )
    return
  }
  if (method !== 'POST') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
  const claims = adminClaims(ctx)
  const input = parseCreate(await bodyOf(ctx))
  const now = new Date().toISOString()
  const profile = createAdminProfile(ctx.state, claims.ownerNamespace, {
    ...input,
    actorId: claims.actorId,
    now,
  })
  sendJson(ctx.response, 201, envelope(ctx, { profile: adminProfileView(ctx.state, profile) }))
}

async function handleProfileItem(
  ctx: AdminContext,
  claims: { ownerNamespace: string; actorId: string },
  profileKey: string,
  method: string,
): Promise<void> {
  if (method === 'GET') {
    sendProfile(ctx, claims, profileKey)
    return
  }
  if (method !== 'PUT') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
  const body = await bodyOf(ctx)
  if (!isRecord(body)) invalid()
  exactKeys(body, ['config'])
  const profile = updateAdminDraft(ctx.state, claims.ownerNamespace, profileKey, parseConfig(body.config), {
    actorId: claims.actorId,
    now: new Date().toISOString(),
  })
  sendJson(ctx.response, 200, envelope(ctx, { profile: adminProfileView(ctx.state, profile) }))
}

async function handleProfileRoute(
  ctx: AdminContext,
  claims: { ownerNamespace: string; actorId: string },
  profileKey: string,
  parts: readonly string[],
  method: string,
): Promise<void> {
  if (parts.length === 4) {
    await handleProfileItem(ctx, claims, profileKey, method)
    return
  }
  if (parts.length !== 5) throw new SimHttpError(404, 'NOT_FOUND')
  const action = parts[4]
  if (action === 'versions') {
    if (method !== 'GET') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
    const versions = listAdminVersions(ctx.state, claims.ownerNamespace, profileKey)
    sendJson(ctx.response, 200, envelope(ctx, { versions }))
    return
  }
  if (method !== 'POST') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
  const body = await bodyOf(ctx)
  await handleProfileAction({
    ctx,
    claims,
    profileKey,
    action: action ?? '',
    body,
    now: new Date().toISOString(),
  })
}

async function handlePublishAction(input: ProfileActionInput): Promise<void> {
  const { ctx, claims, profileKey, body, now } = input
  if (!isRecord(body)) invalid()
  exactKeys(body, [], ['changeSummary'])
  const result = publishAdminProfile(ctx.state, claims.ownerNamespace, profileKey, {
    changeSummary: parseChangeSummary(body),
    actorId: claims.actorId,
    now,
  })
  sendJson(ctx.response, 201, envelope(ctx, result))
}

async function handleRollbackAction(input: ProfileActionInput): Promise<void> {
  const { ctx, claims, profileKey, body, now } = input
  if (!isRecord(body)) invalid()
  exactKeys(body, ['targetVersion'], ['changeSummary'])
  const target = body.targetVersion
  if (typeof target !== 'number' || !Number.isSafeInteger(target) || target < 1) invalid()
  const result = rollbackAdminProfile(ctx.state, claims.ownerNamespace, profileKey, target, {
    changeSummary: parseChangeSummary(body),
    actorId: claims.actorId,
    now,
  })
  sendJson(ctx.response, 201, envelope(ctx, result))
}

function handleToggleAction(input: ProfileActionInput): void {
  const { ctx, claims, profileKey, body } = input
  if (!isRecord(body)) invalid()
  exactKeys(body, [])
  setProfileEnabled(ctx.state, claims.ownerNamespace, profileKey, input.action === 'enable')
  sendProfile(ctx, claims, profileKey)
}

function handleAuthorizationAction(input: ProfileActionInput): void {
  const { ctx, claims, profileKey, body } = input
  const authorization = parseAuthorization(body)
  setAuthorization(ctx.state, claims.ownerNamespace, profileKey, authorization.state, authorization.expiresAt)
  sendProfile(ctx, claims, profileKey)
}

async function handleProfileAction(input: ProfileActionInput): Promise<void> {
  if (input.action === 'publish') {
    await handlePublishAction(input)
    return
  }
  if (input.action === 'rollback') {
    await handleRollbackAction(input)
    return
  }
  if (input.action === 'enable' || input.action === 'disable') {
    handleToggleAction(input)
    return
  }
  if (input.action === 'authorization') {
    handleAuthorizationAction(input)
    return
  }
  throw new SimHttpError(404, 'NOT_FOUND')
}

async function handleProfiles(ctx: AdminContext, parts: readonly string[], method: string): Promise<void> {
  const profileKey = parts[3]
  if (profileKey === undefined) {
    await handleProfileCollection(ctx, method)
    return
  }
  if (!KEY.test(profileKey)) invalid()
  const claims = adminClaims(ctx)
  await handleProfileRoute(ctx, claims, profileKey, parts, method)
}

function parseCredentialMaterial(record: Record<string, unknown>): {
  mode: 'mock' | 'encrypted'
  secret?: string
} {
  const mode = record.mode
  if (mode === 'mock') {
    if (Object.hasOwn(record, 'secret')) invalid()
    return { mode: 'mock' }
  }
  if (mode !== 'encrypted') invalid()
  const secret = record.secret
  if (
    typeof secret !== 'string' ||
    secret.length < 8 ||
    secret.length > 4096 ||
    hasControlCharacter(secret)
  ) {
    invalid()
  }
  return { mode: 'encrypted', secret }
}

async function handleCredentialCollection(ctx: AdminContext, method: string): Promise<void> {
  const claims = adminClaims(ctx)
  if (method === 'GET') {
    sendJson(
      ctx.response,
      200,
      envelope(ctx, { credentials: listAdminCredentials(ctx.state, claims.ownerNamespace) }),
    )
    return
  }
  if (method !== 'POST') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
  const body = await bodyOf(ctx)
  if (!isRecord(body)) invalid()
  exactKeys(body, ['alias', 'provider', 'mode'], ['secret'])
  const alias = patternOf(body.alias, KEY)
  const provider = patternOf(body.provider, PROVIDER)
  const material = parseCredentialMaterial(body)
  const credential = createAdminCredential(ctx.state, claims.ownerNamespace, {
    alias,
    provider,
    ...material,
    actorId: claims.actorId,
    now: new Date().toISOString(),
  })
  sendJson(ctx.response, 201, envelope(ctx, { credential: adminCredentialView(ctx.state, credential) }))
}

async function handleCredentialAction(
  ctx: AdminContext,
  alias: string,
  action: string,
  method: string,
): Promise<void> {
  if (method !== 'POST') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
  const claims = adminClaims(ctx)
  const body = await bodyOf(ctx)
  if (!isRecord(body)) invalid()
  const now = new Date().toISOString()
  if (action === 'rotate') {
    exactKeys(body, ['mode'], ['secret'])
    const material = parseCredentialMaterial(body)
    const credential = rotateAdminCredential(ctx.state, claims.ownerNamespace, alias, {
      ...material,
      actorId: claims.actorId,
      now,
    })
    sendJson(ctx.response, 200, envelope(ctx, { credential: adminCredentialView(ctx.state, credential) }))
    return
  }
  if (action === 'revoke') {
    exactKeys(body, [])
    const credential = revokeAdminCredential(ctx.state, claims.ownerNamespace, alias, {
      actorId: claims.actorId,
      now,
    })
    sendJson(ctx.response, 200, envelope(ctx, { credential: adminCredentialView(ctx.state, credential) }))
    return
  }
  throw new SimHttpError(404, 'NOT_FOUND')
}

async function handleCredentials(ctx: AdminContext, parts: readonly string[], method: string): Promise<void> {
  if (parts.length === 3) {
    await handleCredentialCollection(ctx, method)
    return
  }
  if (parts.length === 5 && parts[3] && KEY.test(parts[3]) && parts[4]) {
    await handleCredentialAction(ctx, parts[3], parts[4], method)
    return
  }
  throw new SimHttpError(404, 'NOT_FOUND')
}

export async function handleSimulatorAdmin(ctx: AdminContext, parts: readonly string[]): Promise<void> {
  const method = ctx.request.method ?? 'GET'
  if (parts[2] === 'profiles') return handleProfiles(ctx, parts, method)
  if (parts[2] === 'credentials') return handleCredentials(ctx, parts, method)
  throw new SimHttpError(404, 'NOT_FOUND')
}
