import { KEY, invalid, isRecord, exactKeys, patternOf } from './mp-005-simulator-fields.mts'
import { SIM005_VERSION, type SimInvocationInput, type SimRequestClaims } from './mp-005-simulator-types.mts'
import { forbidden } from './mp-005-simulator-auth.mts'

export const PURPOSE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const TRACE = /^[A-Za-z0-9._:-]{1,64}$/u
const SUBMIT_KEYS = [
  'contractVersion',
  'context',
  'purpose',
  'profileKey',
  'idempotencyKey',
  'parameters',
  'input',
]
const CONTEXT_KEYS = ['clientId', 'environment', 'tenantId', 'namespace', 'actorId', 'traceId']

type ParsedContext = {
  clientId: string
  environment: string
  tenantId: string
  namespace: string
  actorId: string
  traceId: string
}

function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || value.length === 0) invalid()
  return value
}

function parseContext(value: unknown): ParsedContext {
  if (!isRecord(value)) invalid()
  exactKeys(value, CONTEXT_KEYS)
  const context: ParsedContext = {
    clientId: requireString(value, 'clientId'),
    environment: requireString(value, 'environment'),
    tenantId: requireString(value, 'tenantId'),
    namespace: requireString(value, 'namespace'),
    actorId: requireString(value, 'actorId'),
    traceId: requireString(value, 'traceId'),
  }
  if (!TRACE.test(context.traceId)) invalid()
  return context
}

function parseExpectedModel(model: unknown) {
  if (!isRecord(model)) invalid()
  exactKeys(model, ['modelId', 'configVersion'])
  const { configVersion } = model
  if (typeof configVersion !== 'number' || !Number.isSafeInteger(configVersion) || configVersion < 1)
    invalid()
  return { modelId: patternOf(model.modelId, /^[A-Za-z0-9._:/@-]{1,128}$/u), configVersion }
}

export function parseSubmit(
  body: unknown,
  pricedProfile?: string,
): { context: ParsedContext; input: SimInvocationInput } {
  if (!isRecord(body)) invalid()
  const pinned = Object.hasOwn(body, 'expectedModel')
  const priced = pricedProfile !== undefined && body.profileKey === pricedProfile
  exactKeys(body, SUBMIT_KEYS, priced ? ['expectedModel', 'expectedPriceVersion'] : ['expectedModel'])
  if (body.contractVersion !== SIM005_VERSION) invalid()
  const context = parseContext(body.context)
  const input: SimInvocationInput = {
    ...(Object.hasOwn(body, 'expectedPriceVersion') && {
      expectedPriceVersion: patternOf(body.expectedPriceVersion, KEY),
    }),
    ...(pinned ? { expectedModel: parseExpectedModel(body.expectedModel) } : {}),
    purpose: patternOf(body.purpose, PURPOSE),
    profileKey: patternOf(body.profileKey, KEY),
    idempotencyKey: patternOf(body.idempotencyKey, KEY),
    parameters: isRecord(body.parameters) ? body.parameters : invalid(),
    input: isRecord(body.input) ? body.input : invalid(),
  }
  return { context, input }
}

export function assertContextMatches(context: ParsedContext, claims: SimRequestClaims): void {
  if (
    context.clientId !== claims.clientId ||
    context.environment !== claims.environment ||
    context.tenantId !== claims.tenantId ||
    context.namespace !== claims.ownerNamespace ||
    context.actorId !== claims.actorId
  ) {
    forbidden()
  }
}
