import { openingIdFor } from './permissions-http-flow.mts'
import { isRecord } from '../../src/mp-005-contract-base.ts'
import { assertJmError, jmSend, jmTaskPath } from './jm-http-flow.mts'
import { currentTask, type GenerationBase } from './jm-010-generation-fixtures.mts'
import { restartPayload, roundResponseOf } from './jm-015-round-support.mts'
import assert from 'node:assert/strict'
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  narrationBase,
  submitCurrent,
  replaceCurrent,
  assertSubmitBlocked,
} from './jm-010-generation-api-checks.mts'
import {
  GENERATION_MODEL_ID,
  GENERATION_ASYNC_MODEL_ID,
  GENERATION_ASYNC_PROFILE,
  stopGeneration,
  generationResponseOf,
  readBudget,
  refreshGeneration,
  submitOperations,
} from './jm-010-generation-fixtures.mts'
import { previewOf, previewRemake, remakeGeneration } from './jm-011-recovery-fixtures.mts'
import { reserveBudget, seedJmPricingRules } from './jm-009-http-fixtures.mts'

const yuan = (amount: string) => ({ currency: 'CNY', amount })
class LocalCost {
  env?: ApiHttpTestEnvironment
  confirmed = false
  priceVersion = 'jm-test-price'
  estimate = '5.000000'
  priceSource?: 'provider' | 'admin' | 'unknown'
  quoteKey = ''
  submittedVersion = ''
  duration = 0
  subjectId = ''
  get estimatedCny() {
    return this.priceSource === 'unknown' ? null : yuan(this.estimate)
  }
  async handle(req: IncomingMessage, res: ServerResponse) {
    const path = req.url!
    const cost = /^\/v1\/usage\/([^/]+)\/cost$/u.exec(path)
    if (cost) {
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify({
          usageId: cost[1],
          subjectKind: 'model_invocation',
          subjectId: this.subjectId,
          state: this.confirmed ? 'confirmed' : 'pending',
          priceSource: this.priceSource,
          estimatedCny: this.estimatedCny,
          calculatedCny: this.priceSource === 'unknown' ? null : yuan('3.250000'),
          chargedCny: this.confirmed ? yuan('3.250000') : null,
          priceVersion: this.priceVersion,
        }),
      )
      return
    }
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    let body = Buffer.concat(chunks)
    if (path.startsWith('/v1/models/') && body.length) {
      const data: unknown = JSON.parse(body.toString())
      assert.ok(isRecord(data))
      if (path === '/v1/models/cost/quote') {
        this.sendQuote(data, res)
        return
      }
      if (data.expectedPriceVersion) {
        assert.equal(data.idempotencyKey, this.quoteKey)
        assert.ok(typeof data.expectedPriceVersion === 'string')
        this.submittedVersion = data.expectedPriceVersion
        delete data.expectedPriceVersion
        body = Buffer.from(JSON.stringify(data))
      }
    }
    this.forward(req, res, path, body)
  }
  sendQuote(data: Record<string, unknown>, res: ServerResponse) {
    assert.ok(typeof data.idempotencyKey === 'string')
    assert.ok(isRecord(data.parameters) && typeof data.parameters.durationSec === 'number')
    assert.ok(isRecord(data.context) && typeof data.context.traceId === 'string')
    this.quoteKey = data.idempotencyKey
    this.duration = data.parameters.durationSec
    res.setHeader('content-type', 'application/json')
    res.end(
      JSON.stringify({
        contractVersion: data.contractVersion,
        traceId: data.context.traceId,
        quote: {
          estimatedCny: this.estimatedCny,
          priceVersion: this.priceVersion,
          priceSource: this.priceSource,
        },
      }),
    )
  }
  forward(req: IncomingMessage, res: ServerResponse, path: string, body: Buffer) {
    const env = this.env!
    const target = ['/v1/models/', '/v1/usage/', '/v1/speech/'].some((prefix) => path.startsWith(prefix))
      ? env.modelsSimulator!.url
      : /^\/v[23]\//u.test(path)
        ? env.simulator!.url
        : env.platform.url
    const upstream = request(
      target + path,
      { method: req.method, headers: { ...req.headers, 'content-length': body.length } },
      (reply) => {
        const parts: Buffer[] = []
        reply.on('data', (chunk) => parts.push(chunk))
        reply.on('end', () => {
          const payload = Buffer.concat(parts)
          if (path.startsWith('/v1/usage/') && path.endsWith('/detail')) {
            const data: unknown = JSON.parse(payload.toString())
            assert.ok(isRecord(data) && typeof data.subjectId === 'string')
            this.subjectId = data.subjectId
          }
          res.writeHead(reply.statusCode!, reply.headers)
          res.end(payload)
        })
      },
    )
    upstream.on('error', () => res.destroy())
    upstream.end(body)
  }
}
async function checkQuoteConflict(base: GenerationBase, cost: LocalCost) {
  cost.estimate = '5.000001'
  const blocked = await readBudget(base)
  assert.partialDeepStrictEqual(blocked, {
    paused: true,
    pause_message: '平台报价与分段估价不一致，请重新核价',
    rows: [{ index: 1, can_reserve: false, pricing_status: 'unverified', estimated_amount_cny: null }],
  })
  assert.ok(!('video_signature' in blocked.rows[0]!))
  await assertSubmitBlocked(base, 1, 'jm-cny-conflict', 409, 'JM_BUDGET_REQUEST_CONFLICT')
  const reserve = await reserveBudget({ ...base, simulator: base.models }, base.task.id, {
    segmentIndex: 1,
    idempotencyKey: 'jm-cny-conflict-reserve',
  })
  assertJmError(reserve, base.group, 409, 'JM_BUDGET_REQUEST_CONFLICT')
  const refreshed = await readBudget(base)
  assert.deepEqual(refreshed.requests, [])
  assert.equal(refreshed.reserved_total, 0)
  assert.equal(refreshed.rows[0]!.can_reserve, false)
  for (const priceSource of ['provider', 'admin', 'unknown'] as const) {
    cost.priceSource = priceSource
    const view = await readBudget(base)
    const estimated = priceSource === 'unknown' ? null : yuan('5.000001')
    assert.partialDeepStrictEqual(view, {
      rows: [{ index: 1, price_source: priceSource, can_reserve: true, estimated_amount_cny: estimated }],
    })
    assert.ok('video_signature' in view.rows[0]!)
  }
  delete cost.priceSource
  assert.equal(submitOperations(base), 0)
  cost.estimate = '5.000000'
}

async function runScenario(env: ApiHttpTestEnvironment, cost: LocalCost) {
  const base = await narrationBase(env, 'jm-cost', { cny: true, pricing: false, account: 0 })
  await configure(base, GENERATION_MODEL_ID)
  await checkQuoteConflict(base, cost)
  const result = generationResponseOf(await submitCurrent(base, 1, 'jm-cny-generate'))
  assert.equal(cost.submittedVersion, 'jm-test-price')
  assert.equal(cost.duration, 5)
  const pending = {
    available_amount_cny: yuan('95.000000'),
    reserved_total_cny: yuan('5.000000'),
    requests: [
      {
        status: 'review_required',
        cost_state: 'pending',
        calculated_cny: yuan('3.250000'),
        charged_cny: null,
      },
    ],
  }
  assert.partialDeepStrictEqual(await readBudget(base), pending)
  const refresh = () =>
    refreshGeneration(base, { attemptId: result.attempt!.attemptId }).then((r) => generationResponseOf(r))
  cost.confirmed = true
  cost.priceVersion = 'other'
  await refresh()
  assert.partialDeepStrictEqual(await readBudget(base), { available_amount_cny: yuan('95.000000') })
  cost.priceVersion = 'jm-test-price'
  await Promise.all([refresh(), refresh()])
  await refresh()
  assert.partialDeepStrictEqual(await readBudget(base), {
    available_amount_cny: yuan('96.750000'),
    account: { available_amount_cny: yuan('96.750000') },
    reserved_total_cny: yuan('0.000000'),
    actual_spent_total_cny: yuan('3.250000'),
    requests: [{ status: 'settled', charged_cny: yuan('3.250000') }],
  })
  assert.equal(submitOperations(base), 1)
  cost.estimate = '5.000001'
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.eligible, false)
  assert.equal(preview.cost.pricingStatus, 'unverified')
  assert.ok(preview.blockers.some((b) => b.code === 'JM_PRICING_RULE_MISSING'))
  const confirmation = await remakeGeneration(base, {
    segmentIndex: 1,
    expectedVersion: preview.taskVersion,
    previewSignature: preview.previewSignature,
    idempotencyKey: 'jm-cost-conflict-remake',
  })
  assert.equal(confirmation.status, 409, confirmation.text)
  const stale = await replaceCurrent(base, 1, 'jm-cost-stale')
  assert.equal(stale.status, 409, stale.text)
  assert.equal(submitOperations(base), 1)
  assert.partialDeepStrictEqual(await readBudget(base), { available_amount_cny: yuan('96.750000') })
  cost.estimate = '5.000000'
  await restartCharged(base)
  await cancellation(env)
}
export const cnyCostScenario = () => withCostServer(false, runScenario)

export async function withCostServer(metered: boolean, run: typeof runScenario) {
  const cost = new LocalCost()
  const server = createServer((req, res) => {
    void cost.handle(req, res).catch(() => res.destroy())
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const addr = server.address()
    assert.ok(addr && typeof addr === 'object')
    cost.env = await startApiHttpTestEnvironment({
      batch: 'jm',
      label: '人民币回执',
      models: true,
      media: true,
      extraEnv: {
        OPTISENSUS_MODEL_METER_ONLY: String(metered),
        TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + addr.port,
      },
    })
    await run(cost.env, cost)
  } finally {
    await cost.env?.stop()
    server.closeAllConnections()
    server.close()
  }
}

async function restartCharged(base: GenerationBase) {
  const task = await currentTask(base)
  const path = jmTaskPath(base.group, base.project.id) + '/' + task.id + '/restart'
  const body = restartPayload(task, 'jm-restart-cost', { budget: undefined, budget_cny: yuan('3.2568') })
  const restart = () => jmSend(base.ctx, base.group, 'POST', path, body).then((r) => roundResponseOf(r))
  const result = await restart()
  assert.partialDeepStrictEqual(result, {
    task: { budget_cny: yuan('3.256800'), spent_cny: yuan('0.000000') },
    rounds: [{ budget_cny: yuan('100.000000'), spent_cny: yuan('3.250000') }],
  })
  assert.equal((await restart()).unchanged, true)
  assert.partialDeepStrictEqual(await readBudget(base), {
    available_amount_cny: yuan('3.256800'),
    account: { available_amount_cny: yuan('96.750000') },
  })
}

export async function configure(base: GenerationBase, model: string) {
  const { ctx, group, project } = base
  const response = await ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/jm/usage/budgets`,
    {
      method: 'PUT',
      cookie: group.account.cookie,
      body: {
        entitlementId: openingIdFor(group.namespace),
        userId: group.account.userId,
        unit: 'provider_fee_micros',
        model,
        limitAmountCny: yuan('100'),
      },
    },
  )
  assert.equal(response.status, 200, response.text)
  await seedJmPricingRules(
    { ctx, group, project, simulator: base.models },
    { model, rate720: 1000000, rate480: 500000, cny: true },
  )
}

async function cancellation(env: ApiHttpTestEnvironment) {
  const base = await narrationBase(env, 'jm-cny-cancel', {
    cny: true,
    pricing: false,
    account: 0,
    profileKey: GENERATION_ASYNC_PROFILE,
  })
  await configure(base, GENERATION_ASYNC_MODEL_ID)
  const { models, group } = base
  models.setAuthorization(group.namespace, GENERATION_ASYNC_PROFILE, 'revoked', null)
  await assertSubmitBlocked(base, 1, 'jm-revoked', 403, 'JM_AUTHORIZATION_REVOKED')
  assert.equal(submitOperations(base), 0)
  models.setAuthorization(group.namespace, GENERATION_ASYNC_PROFILE, 'active', null)
  const pending = generationResponseOf(await submitCurrent(base, 1, 'jm-cost-cancel')).attempt!
  assert.equal(pending.status, 'pending')
  const invocation = models.invocation(group.namespace, pending.invocationId!)
  assert.ok(invocation)
  models.setUsageOverride(invocation.usageId, { state: 'released' })
  generationResponseOf(await stopGeneration(base, { reason: '取消' }))
  generationResponseOf(await refreshGeneration(base, { attemptId: pending.attemptId }))
  assert.partialDeepStrictEqual(await readBudget(base), {
    available_amount_cny: yuan('100.000000'),
    reserved_total_cny: yuan('0.000000'),
    account: { available_amount_cny: yuan('100.000000') },
    requests: [{ status: 'cancelled', charged_cny: null }],
  })
  assert.equal(submitOperations(base), 1)
}
