import { openingIdFor } from './permissions-http-flow.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import assert from 'node:assert/strict'
import { createPrivateKey } from 'node:crypto'
import { createServiceToken } from '../../src/service-token.ts'
import type { ApiResponse } from './identity-http-client.mts'
import { identityConfig, privatePem } from './identity-http-fixtures.mts'
import { after, before } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './mp-005-harness.mts'
import { submitBody } from './mp-005-test-support.mts'

export const FEE = 'provider_fee_micros'
export const COMPUTE = 'compute_ms'
export const SYNC_MODEL = 'vendor-sync-budget-v1'
export const ASYNC_MODEL = 'vendor-async-budget-v1'
export const TOKENS_MODEL = 'vendor-tokens-budget-v1'
export const SPEECH_MODEL = 'speech-synthetic-budget'

export let activeHarness: ModelHarness

export function useBudgetHarness(): void {
  before(async () => {
    activeHarness = await startModelHarness()
  })
  after(async () => {
    await activeHarness?.close()
  })
}

export type AccountView = {
  model: string
  unit: string
  limitAmount: number
  reservedAmount: number
  settledAmount: number
}
export type ReservationView = {
  id: string
  taskId: string
  model: string
  unit: string
  status: string
  estimatedAmount: number
  settledAmount: number
  measuredQuantity: number | null
  executionId: string | null
  usageId: string | null
  releaseReason: string | null
}
type LedgerView = {
  id: string
  kind: string
  unit: string
  reservedDelta: number
  settledDelta: number
  reason: string | null
  taskId: string
}
export type SummaryView = {
  totals: { reservedAmount: number; settledAmount: number }
  counts: { accounts: number; reservations: number; ledgerEntries: number }
  accounts: AccountView[]
  reservations: ReservationView[]
  ledgerEntries: LedgerView[]
}

export function usagePath(sc: ModelScenario, suffix: string): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/usage${suffix}`
}

export async function budgetApi(
  sc: ModelScenario,
  suffix: string,
  options: { method?: string; body?: unknown } = {},
): Promise<ApiResponse> {
  return activeHarness.request(usagePath(sc, suffix), {
    cookie: sc.group.account.cookie,
    ...options,
  })
}

export async function putBudget(
  sc: ModelScenario,
  model: string,
  unit: string,
  limitAmount: number,
): Promise<void> {
  const response = await budgetApi(sc, '/budgets', {
    method: 'PUT',
    body: {
      entitlementId: openingIdFor(sc.group.namespace),
      userId: sc.group.account.userId,
      model,
      unit,
      limitAmount,
    },
  })
  assert.equal(response.status, 200, response.text)
}

export async function createRule(
  sc: ModelScenario,
  taskKind: string,
  operation: string,
  model: string,
  terms: readonly { unit: string; estimateAmount: number }[],
): Promise<void> {
  const response = await budgetApi(sc, '/pricing-rules', {
    method: 'POST',
    body: {
      entitlementId: openingIdFor(sc.group.namespace),
      taskKind,
      operation,
      model,
      terms: terms.map((term) => ({
        ...term,
        multiplierNumerator: 1,
        multiplierDenominator: 1,
      })),
    },
  })
  assert.equal(response.status, 201, response.text)
}

export async function summary(sc: ModelScenario): Promise<SummaryView> {
  const response = await budgetApi(sc, '/summary')
  assert.equal(response.status, 200, response.text)
  return response.body as SummaryView
}

export function reservationsByUsage(view: SummaryView, usageId: string): ReservationView[] {
  return view.reservations.filter((entry) => entry.usageId === usageId)
}

export function account(view: SummaryView, unit: string, model?: string): AccountView {
  const found = view.accounts.find(
    (entry) => entry.unit === unit && (model === undefined || entry.model === model),
  )
  assert.ok(found, `缺少预算账户 ${model ?? ''}/${unit}`)
  return found
}

export function seedModelProfile(
  sc: ModelScenario,
  input: {
    profileKey?: string
    purpose?: string
    modelId: string
    usageShape?: 'full' | 'tokens-only'
  },
): void {
  const ns = sc.group.namespace
  const alias = `cred-${input.modelId}`
  activeHarness.simulator.seedCredential(ns, { alias })
  activeHarness.simulator.seedProfile(ns, {
    purpose: input.purpose ?? 'text.generate',
    profileKey: input.profileKey ?? 'budget-chat',
    displayName: '预算合成模型',
    modelId: input.modelId,
    provider: 'http',
    credentialAlias: alias,
    capabilities: ['text.generate'],
    parameters: { prompt: { type: 'string', required: true, minLength: 1 } },
    ...(input.usageShape === undefined ? {} : { usageShape: input.usageShape }),
  })
}

export async function newModelScenario(
  input: Parameters<typeof seedModelProfile>[1],
): Promise<ModelScenario> {
  const sc = await activeHarness.newScenario('ic')
  seedModelProfile(sc, input)
  return sc
}

export async function configureModelBudget(sc: ModelScenario, model: string): Promise<void> {
  await putBudget(sc, model, FEE, 1_000_000)
  await putBudget(sc, model, COMPUTE, 1_000_000)
  await createRule(sc, 'model_invocation', 'text.generate', model, [
    { unit: FEE, estimateAmount: 100 },
    { unit: COMPUTE, estimateAmount: 50 },
  ])
}

export async function submit(
  sc: ModelScenario,
  key: string,
  profileKey = 'budget-chat',
): Promise<ApiResponse> {
  return activeHarness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody(key, { profileKey }),
  })
}

function tokenFor(ownerNamespace: string): string {
  return createServiceToken(
    {
      privateKey: createPrivateKey(privatePem),
      keyId: identityConfig.keyId,
      issuer: identityConfig.issuer,
      audience: identityConfig.audience,
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      ownerNamespace,
      scope: identityConfig.scope,
      ttlSeconds: 60,
    },
    {
      ownerNamespace,
      actorId: 'actor-synthetic',
      scope: `${identityConfig.scope} model.read speech.read`,
    },
  ).token
}

export async function platformUsage(
  ownerNamespace: string,
  path: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${activeHarness.simulator.url}${path}`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${tokenFor(ownerNamespace)}`,
      'X-Tenant-ID': identityConfig.tenantId,
      'X-Namespace': ownerNamespace,
      'X-Actor-ID': 'actor-synthetic',
    },
  })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

export type SubmittedInvocation = Record<string, unknown> & {
  invocationId: string
  status: string
  usageId: string | null
  providerRequestId: string | null
}

export function submission(response: ApiResponse): SubmittedInvocation {
  assert.equal(response.status, 202, response.text)
  const body = response.body as { status: string; replayed: boolean; invocation: SubmittedInvocation }
  assert.equal(body.status, 'ok')
  assert.equal(body.replayed, false)
  return body.invocation
}

export async function configureSpeechBudget(
  sc: Awaited<ReturnType<typeof activeHarness.newScenario>>,
  operation: 'speech.transcribe' | 'speech.synthesize',
  extraCompute: boolean,
): Promise<void> {
  seedLProfile(activeHarness.simulator, sc.group.namespace, {
    purpose: operation,
    profileKey: operation === 'speech.transcribe' ? 'transcription-default' : 'synthesis-default',
    modelId: SPEECH_MODEL,
    parameters: {},
  })
  await putBudget(sc, SPEECH_MODEL, FEE, 1_000_000)
  if (extraCompute) await putBudget(sc, SPEECH_MODEL, COMPUTE, 1_000_000)
  await createRule(sc, 'speech', operation, SPEECH_MODEL, [
    { unit: FEE, estimateAmount: 100 },
    ...(extraCompute ? [{ unit: COMPUTE, estimateAmount: 50 }] : []),
  ])
}
