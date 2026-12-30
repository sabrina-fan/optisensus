import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createPrivateKey, randomBytes } from 'node:crypto'
import { identityConfig, privatePem, publicKey } from './identity-http-fixtures.mts'
import {
  createSimulatorState,
  seedCredential,
  seedProfile,
  setAuthorization,
} from './mp-005-simulator-state.mts'
import { handleSimulatorRequest } from './mp-005-simulator-routes.mts'
import { authenticate } from './mp-005-simulator-auth.mts'
import { readJson, sendJson } from './mp-005-simulator-http.mts'
import { parseSubmit, assertContextMatches } from './mp-005-simulator-submit.mts'
import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import {
  activeHarness as harness,
  budgetApi,
  createRule,
  FEE,
  summary,
} from './budgeted-call-http-fixtures.mts'
import { openingIdFor } from './permissions-http-flow.mts'
import type { TaskDatabaseService } from '../../src/task-database.service.ts'
import type { PriceSource } from '../../src/model-cost.ts'

const { ModelGatewayClient } = (await import(
  new URL('../../dist/model-gateway.client.js', import.meta.url).href
)) as typeof import('../../src/model-gateway.client.ts')
const { connectTaskDatabase } = (await import(
  new URL('../../dist/task-store.js', import.meta.url).href
)) as typeof import('../../src/task-store.ts')
const { connectAssetStore } = (await import(
  new URL('../../dist/asset-store.js', import.meta.url).href
)) as typeof import('../../src/asset-store.ts')
const { BudgetedCallService } = (await import(
  new URL('../../dist/budgeted-call.service.js', import.meta.url).href
)) as typeof import('../../src/budgeted-call.service.ts')
const { projectVideoOrders } = (await import(
  new URL('../../dist/video-order.js', import.meta.url).href
)) as typeof import('../../src/video-order.ts')

export function cny(n: number) {
  return { currency: 'CNY' as const, amount: n.toFixed(6) }
}
const profileKey = 'test-video',
  purpose = 'media.generate'

function videoState(namespace: string, modelId: string) {
  const modelCost = {
    profileKey,
    priceVersion: 'price-v1',
    estimatedCny: cny(1),
    calculatedCny: cny(1),
    chargedCny: null,
  }
  const state = createSimulatorState({
    ...identityConfig,
    baseScope: identityConfig.scope,
    publicKey,
    environment: 'test',
    modelCost,
  })
  seedCredential(state, namespace, { alias: 'vendor-l' })
  seedProfile(state, namespace, {
    profileKey,
    purpose,
    modelId,
    provider: 'http',
    credentialAlias: 'vendor-l',
    parameters: {},
    capabilities: ['generation.video'],
    generation: {
      kinds: ['video'],
      resolutions: ['720p', '480p'],
      aspectRatios: ['16:9'],
      maxCount: 1,
      referenceRoles: ['reference'],
      maxReferences: 1,
      workflows: [],
    },
  })
  return state
}
async function loopback(namespace: string, modelId: string) {
  const state = videoState(namespace, modelId)
  const price = {
    priceSource: 'unknown' as PriceSource,
    priceVersion: 'price-v1',
    estimatedCny: null as ReturnType<typeof cny> | null,
  }
  const bill: {
    chargedCny: ReturnType<typeof cny> | null
    refundedCny?: ReturnType<typeof cny>
    subjectId?: string
  } = { chargedCny: null }
  const server = createServer((req, res) => {
    async function serve() {
      const path = new URL(req.url!, 'http://127.0.0.1').pathname
      if (path === '/v1/models/cost/quote') {
        const { context } = parseSubmit(await readJson(req))
        assertContextMatches(context, authenticate(req, state, 'model.execute'))
        return sendJson(res, 200, { contractVersion: SIM005_VERSION, traceId: context.traceId, quote: price })
      }
      if (path.endsWith('/cost')) {
        const claims = authenticate(req, state, 'model.read')
        const usageId = path.split('/').at(-2)
        const invocation = [...state.invocations.values()].find((i) => i.usageId === usageId)
        assert.ok(invocation?.cost)
        assert.equal(invocation.actorId, claims.actorId)
        assert.equal(invocation.ownerNamespace, claims.ownerNamespace)
        return sendJson(res, 200, {
          usageId,
          subjectKind: 'model_invocation',
          subjectId: invocation.id,
          state: bill.chargedCny ? 'confirmed' : 'pending',
          calculatedCny: null,
          ...price,
          ...bill,
        })
      }
      await handleSimulatorRequest(state, req, res)
    }
    void serve().catch(() => res.writeHead(500).end())
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const client = new ModelGatewayClient(
    { baseUrl: 'http://127.0.0.1:' + address.port, timeoutMs: 5000 },
    { ...identityConfig, privateKey: createPrivateKey(privatePem), environment: 'test', ttlSeconds: 30 },
  )
  return { client, state, price, bill, server }
}

export async function videoScenario(workbench: 'ic' | 'cy', modelId = 'vendor-l-video') {
  const sc = await harness.newScenario(workbench)
  const { account, namespace, workspaceId } = sc.group
  const { userId } = account
  const scope = {
    ownerNamespace: namespace,
    workspaceId,
    projectId: (await harness.createProject(sc)).id,
    workbench,
  }
  const body = videoBody(modelId)
  const url = harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!
  let store = await connectTaskDatabase(url)
  const assets = await connectAssetStore(url)
  const sim = await loopback(namespace, modelId)
  const budgeted = new BudgetedCallService({ store: async () => store } as TaskDatabaseService)
  const deps = { budgeted, assets, client: sim.client, secret: randomBytes(32) }
  const forOwner = (owner = { scope, userId }) => projectVideoOrders(deps, owner)
  return {
    ...sim,
    body,
    scope,
    userId,
    sc,
    forOwner,
    orders: forOwner(),
    budgeted,
    async configure() {
      const response = await budgetApi(sc, '/budgets', {
        method: 'PUT',
        body: {
          userId,
          entitlementId: openingIdFor(namespace),
          model: modelId,
          unit: FEE,
          limitAmount: 10000000,
          limitAmountCny: cny(10),
        },
      })
      assert.equal(response.status, 200, response.text)
      const term = { unit: FEE, estimateAmount: 20000000, estimateAmountCny: cny(20) }
      await createRule(sc, 'model_invocation', purpose, modelId, [term])
    },
    async restart() {
      await store.disconnect()
      store = await connectTaskDatabase(url)
    },
    async close() {
      sim.server.closeAllConnections()
      sim.server.close()
      await Promise.all([store.disconnect(), assets.disconnect()])
    },
  }
}

function videoBody(modelId: string) {
  return {
    profileKey,
    purpose,
    expectedModel: { modelId, configVersion: 1 },
    parameters: {},
    idempotencyKey: 'video-key',
    kind: 'video',
    resolution: '720p',
    count: 1,
  }
}

export function videoEndpoint(f: Awaited<ReturnType<typeof videoScenario>>) {
  const wb = f.scope.workbench
  const { workspaceId, projectId } = f.scope
  const base =
    '/v1/workbench/workspaces/' +
    workspaceId +
    '/workbenches/' +
    wb +
    '/projects/' +
    projectId +
    '/models/generate'
  return (suffix: string, body?: unknown) =>
    harness.request(base + suffix, {
      cookie: f.sc.group.account.cookie,
      method: body ? 'POST' : 'GET',
      body,
    })
}

import { requireProfile } from './mp-005-simulator-state.mts'
import type { TestContext } from 'node:test'
export async function checkLocalHistory(t: TestContext) {
  const f = await localScenario(t)
  const send = videoEndpoint(f)
  const body = { ...f.body, aspectRatio: '16:9', parameters: { prompt: '合成海景', durationSec: 6 } }
  const quote = await send('/video/quote', body)
  assert.equal(quote.status, 200, quote.text)
  const result = await send('', {
    ...body,
    confirmation: (quote.body as { quote: { confirmation: string } }).quote.confirmation,
  })
  assert.equal(result.status, 202, result.text)
  const invocation = [...f.state.invocations.values()][0]!
  for (const waiting of [true, false]) {
    invocation.error = waiting ? { code: 'JIMENG_NEED_LOGIN', retryable: false } : null
    invocation.status = waiting ? 'pending' : 'running'
    const recovered = await send('/video/recover', {
      operation: purpose,
      idempotencyKey: body.idempotencyKey,
    })
    assert.equal(recovered.status, 200, recovered.text)
    const history = await send('/video/orders')
    assert.equal(history.status, 200, history.text)
    assert.doesNotMatch(
      history.text,
      /fake-login-marker|credential|retryable|synthetic-secret|providerRequestId/iu,
    )
    const row = (history.body as { orders: Record<string, unknown>[] }).orders[0]!
    assert.equal(row.cancellable, false)
    assert.equal(row.invocationStatus, invocation.status)
    assert.equal(row.statusReason, waiting ? 'JIMENG_NEED_LOGIN' : undefined)
  }
}

async function localScenario(t: TestContext) {
  const modelId = 'seedance2.0mini'
  const f = await videoScenario('ic', modelId)
  t.after(() => f.close())
  const ownerNamespace = f.scope.ownerNamespace
  const config = requireProfile(f.state, ownerNamespace, profileKey).versions[0]!.config
  seedCredential(f.state, ownerNamespace, { alias: 'fake-login-marker', provider: 'jimeng' })
  config.provider = 'jimeng'
  config.credentialAlias = 'fake-login-marker'
  config.providerOptions.async = true
  config.parameters = {
    prompt: { type: 'string', required: true },
    durationSec: { type: 'integer', required: true, min: 4, max: 15 },
  }
  Object.assign(config.generation!, { resolutions: ['720p'], modes: ['text2video'] })
  await f.configure()
  const address = f.server.address()
  assert.ok(address && typeof address === 'object')
  const grant = {
    environment: 'test',
    tenantId: identityConfig.tenantId,
    ownerNamespace,
    profileKey,
    purpose,
    modelId,
    configVersion: 1,
    watermark: true,
    portraitRights: true,
    accountTerms: true,
    webConfirmation: true,
  }
  harness.setEnv({
    TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + address.port,
    OPTISENSUS_JIMENG_APPROVAL: JSON.stringify(grant),
  })
  t.after(() =>
    harness.setEnv({ TC_PLATFORM_BASE_URL: harness.simulator.url, OPTISENSUS_JIMENG_APPROVAL: undefined }),
  )
  await harness.restart()
  return f
}

async function meterScenario(t: TestContext, wb: 'ic' | 'cy') {
  const f = await videoScenario(wb, 'vendor-async-video')
  t.after(() => f.close())
  const address = f.server.address()
  assert.ok(address && typeof address === 'object')
  harness.setEnv({
    TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + address.port,
    OPTISENSUS_MODEL_METER_ONLY: 'true',
  })
  t.after(() =>
    harness.setEnv({ TC_PLATFORM_BASE_URL: harness.simulator.url, OPTISENSUS_MODEL_METER_ONLY: undefined }),
  )
  await harness.restart()
  const send = videoEndpoint(f)
  const ref = { operation: purpose, idempotencyKey: f.body.idempotencyKey }
  assert.equal((await send('/video/recover', ref)).status, 404)
  const preview = await send('/video/quote', f.body)
  assert.equal(preview.status, 200, preview.text)
  assert.partialDeepStrictEqual(preview.body, { quote: { available: null } })
  const { confirmation } = (preview.body as { quote: { confirmation: string } }).quote
  const submit = () => send('', { ...f.body, confirmation })
  return { f, send, ref, submit }
}

export async function checkMissingVideo(t: TestContext) {
  const { f, send, ref, submit } = await meterScenario(t, 'ic')
  f.state.submitFailures.push({ status: 503, code: 'MODELS_NOT_CONFIGURED' })
  assert.equal((await submit()).status, 503)
  await harness.restart()
  const start = f.state.requests.length
  for (const response of [await send('/video/recover', ref), await submit()]) {
    assert.equal(response.status, 404, response.text)
    assert.partialDeepStrictEqual(response.body, { code: 'MODEL_INVOCATION_NOT_FOUND' })
  }
  const lookups = f.state.requests.slice(start).filter((r) => r.path === '/v1/models/invocations/lookup')
  assert.ok(lookups.length >= 2)
  assert.equal(
    f.state.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
    1,
  )
  assert.equal(f.state.invocations.size, 0)
  assert.partialDeepStrictEqual((await send('/video/orders')).body, {
    orders: [
      { state: 'submitting', fee: { gross: null, review: 'call_outcome_unknown:platform_unavailable' } },
    ],
  })
  assert.deepEqual(
    (await summary(f.sc)).ledgerEntries.map((entry) => entry.kind),
    ['review'],
  )
}

export async function checkMeterVideo(t: TestContext, wb: 'ic' | 'cy') {
  const { f, send, ref, submit } = await meterScenario(t, wb)
  assert.equal((await send('', f.body)).status, 409)
  setAuthorization(f.state, f.scope.ownerNamespace, profileKey, 'revoked', null)
  assert.equal((await submit()).status, 403)
  assert.equal((await summary(f.sc)).accounts.length, 0)
  assert.equal(f.state.invocations.size, 0)
  setAuthorization(f.state, f.scope.ownerNamespace, profileKey, 'active', null)
  const result = await submit()
  assert.equal(result.status, 202, result.text)
  const { invocationId } = (result.body as { invocation: { invocationId: string } }).invocation
  f.bill.chargedCny = cny(1.000003)
  const cancelled = await send('/video/cancel', { invocationId })
  assert.equal(cancelled.status, 200, cancelled.text)
  assert.partialDeepStrictEqual(cancelled.body, { fee: { gross: 1000003, overBudget: false } })
  f.bill.refundedCny = cny(0.000002)
  await harness.restart()
  const fee = { gross: 1000003, refunded: 2, net: 1000001, overBudget: false }
  for (const response of [await send('/video/recover', ref), await submit()]) {
    assert.equal(response.status, 200, response.text)
    assert.partialDeepStrictEqual(response.body, { fee, replayed: true })
  }
  assert.partialDeepStrictEqual((await send('/video/orders')).body, { orders: [{ fee }] })
  const view = await summary(f.sc)
  assert.equal(view.accounts.length, 1)
  assert.match(String(Reflect.get(view.accounts[0]!, 'id')), /^meter_/u)
  assert.partialDeepStrictEqual(view.accounts, [
    { limitAmount: 0, reservedAmount: 0, settledAmount: 1000003, reversedAmount: 2 },
  ])
  assert.equal(view.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(view.ledgerEntries.filter((e) => e.kind === 'reversal').length, 1)
  assert.equal(
    f.state.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
    1,
  )
}
