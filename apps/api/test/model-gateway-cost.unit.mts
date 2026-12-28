import { expect, it } from 'vitest'
import { failModelUpstream } from '../src/model-gateway-http.ts'
import { fakeStore, handle } from './support/budgeted-call-failure-fixtures.mts'

function rejection(method: string, path: string, status = 409, code = 'ACCOUNT_NOT_FOUND'): unknown {
  try {
    failModelUpstream(status, { code }, 'execution', { method, path })
  } catch (error) {
    return error
  }
}

it.each(['/v1/models/cost/quote', '/v1/models/invocations'])(
  '%s 费用账户缺失或价格拒绝时释放预留',
  async (path) => {
    for (const [code, message] of [
      ['ACCOUNT_NOT_FOUND', '模型费用账户未配置'],
      ['PRICE_CHANGED', '模型价格已更新，请重新核价'],
      ['PRICE_NOT_FOUND', '当前规格暂无生效价目，请联系管理员'],
    ] as const) {
      const error = rejection('POST', path, 409, code)
      expect(error).toMatchObject({ status: 409, code, message })
      const { service, state } = fakeStore()
      await service.handleError(handle, error)
      expect(state.releases).toEqual([{ taskId: handle.taskId, reason: 'platform_rejected:' + code }])
      expect(state.reviews).toHaveLength(0)
    }
  },
)

it('非核价受理路径、方法或状态下账户错误不释放预留', async () => {
  for (const [method, path, status] of [
    ['GET', '/v1/models/cost/quote', 409],
    ['GET', '/v1/models/invocations', 409],
    ['POST', '/v1/models/invocations/stream', 409],
    ['POST', '/v1/models/invocations/lookup', 409],
    ['POST', '/v1/models/invocations', 404],
    ['POST', '/v1/models/cost/quote', 400],
  ] as const) {
    const error = rejection(method, path, status)
    expect(error).toMatchObject({ status: 502, code: 'PLATFORM_REQUEST_FAILED' })
    const { service, state } = fakeStore()
    await service.handleError(handle, error)
    expect(state.releases).toHaveLength(0)
    expect(state.reviews).toHaveLength(1)
  }
})
