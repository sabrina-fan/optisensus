import assert from 'node:assert/strict'
import { contextApi, type AdminHttpContext } from './mp-005-admin-http-context.mts'
export const price = {
  profileKey: 'video-main',
  modelId: 'video-model',
  expectedProfileVersion: 1,
  priceVersion: 'estimate-1',
  resolution: '720p',
  inputType: 'text',
  unit: 'request',
  perUnits: 1,
  minimumUnits: 0,
  estimateUnits: 1,
  estimateBasis: 'request',
  effectiveAt: '2026-01-01T00:00:00.000Z',
  enabled: true,
  unitPriceCny: { currency: 'CNY', amount: '0.18' },
  limitCny: { currency: 'CNY', amount: '100' },
}
export async function assertPriceRejections(ctx: AdminHttpContext) {
  const path = '/v1/platform/models/admin/prices'
  const actors = [
    ctx.sc.group.account,
    await ctx.harness.addMember(ctx.sc),
    await ctx.harness.addViewer(ctx.sc),
  ]
  const before = ctx.harness.simulator.requests.length
  for (const actor of [...actors, null]) {
    const auth = actor ? { cookie: actor.cookie } : {}
    for (const method of ['GET', 'POST'] as const) {
      const result = await ctx.harness.request(path + (method === 'GET' ? '?profileKey=video-main' : ''), {
        ...auth,
        method,
        ...(method === 'POST' ? { body: price } : {}),
      })
      assert.equal(result.status, actor ? 403 : 401)
    }
  }
  for (const change of [
    { priceSource: 'provider' },
    { unit: 'invalid' },
    { perUnits: 0 },
    { minimumUnits: -1 },
    { estimateUnits: 1.5 },
    { effectiveAt: '2026-02-30T00:00:00.000Z' },
    { unitPriceCny: { currency: 'CNY', amount: '-1' } },
    { unitPriceCny: { currency: 'CNY', amount: '1.0000001' } },
    { limitCny: null },
    { enabled: 'false' },
  ]) {
    assert.equal(
      (await contextApi(ctx, '/prices', { method: 'POST', body: { ...price, ...change } })).status,
      400,
    )
  }
  assert.equal(ctx.harness.simulator.requests.length, before)
}
