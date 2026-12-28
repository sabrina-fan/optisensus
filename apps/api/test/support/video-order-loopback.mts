import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createPrivateKey, randomBytes } from 'node:crypto'
import { identityConfig, privatePem, publicKey } from './identity-http-fixtures.mts'
import { createSimulatorState, seedCredential, seedProfile } from './mp-005-simulator-state.mts'
import { handleSimulatorRequest } from './mp-005-simulator-routes.mts'
import { authenticate } from './mp-005-simulator-auth.mts'
import { readJson, sendJson } from './mp-005-simulator-http.mts'
import { parseSubmit, assertContextMatches } from './mp-005-simulator-submit.mts'
import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import { activeHarness as harness, budgetApi, createRule, FEE } from './budgeted-call-http-fixtures.mts'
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
