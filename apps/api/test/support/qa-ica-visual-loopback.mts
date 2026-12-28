import assert from 'node:assert/strict'
import * as flow from './mp-005-generation-flow.mts'
import { projectModelsPath } from './mp-005-harness.mts'

export function loopback(fx: flow.GenerationFixture) {
  return {
    async preflightProjectGeneration(_: unknown, body: unknown) {
      const result = await fx.harness.request(
        projectModelsPath(fx.sc, fx.projectA.id, '/generate/preflight'),
        { method: 'POST', cookie: fx.sc.group.account.cookie, body },
      )
      assert.equal(result.status, 200, result.text)
      return result
    },
    async generateProjectArtifacts(_: unknown, body: unknown) {
      const result = await flow.postGeneration(fx, fx.projectA.id, body)
      assert.ok(result.status < 300, result.text)
      return result
    },
  }
}

// 仅模拟项目 HTTP 调用方。每份预检请求都要由测试单独核价并确认。
export function videoLoopback(fx: flow.GenerationFixture) {
  const gateway = loopback(fx)
  let pending: unknown
  let confirmation: string | undefined
  return {
    async preflightProjectGeneration(route: unknown, body: unknown) {
      const result = await gateway.preflightProjectGeneration(route, body)
      pending = body
      confirmation = undefined
      return result
    },
    async confirmPrice(expectedMicros: number) {
      const preview = await fx.harness.request(
        projectModelsPath(fx.sc, fx.projectA.id, '/generate/video/quote'),
        {
          method: 'POST',
          cookie: fx.sc.group.account.cookie,
          body: pending,
        },
      )
      assert.equal(preview.status, 200, preview.text)
      const { quote } = preview.body as {
        quote: { confirmation: string; estimate: number; priceVersion: string }
      }
      assert.equal(quote.estimate, expectedMicros)
      assert.equal(quote.priceVersion, 'test-ic-price')
      const refused = await flow.postGeneration(fx, fx.projectA.id, pending)
      assert.equal(refused.status, 409, refused.text)
      assert.partialDeepStrictEqual(refused.body, { code: 'PRICE_CHANGED' })
      confirmation = quote.confirmation
      return confirmation
    },
    videoOrders: {
      async submit(route: unknown, { confirmation: token, ...body }: { confirmation?: string }) {
        assert.ok(confirmation)
        assert.deepEqual(body, pending)
        assert.equal(token, confirmation)
        return (await gateway.generateProjectArtifacts(route, { ...body, confirmation })).body
      },
    },
  }
}
