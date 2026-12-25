import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { resetReviewScenarios } from './support/jm-013-segment-review-media.mts'
import { syntheticClip } from './support/jm-014-composition-media.mts'
import { assertRemakeMainFlow } from './support/jm-011-remake-main-scenario.mts'
import { assertRemakeGuards } from './support/jm-011-remake-guards-scenario.mts'

let env: ApiHttpTestEnvironment
let red4: Buffer
let blue4: Buffer

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦恢复与单段重做 API',
    media: true,
    models: true,
  })
  red4 = syntheticClip({ color: 'red', seconds: 4 })
  blue4 = syntheticClip({ color: 'blue', seconds: 4 })
})

after(async () => {
  await env?.stop()
})

test('JM-012 单段重做：预览新增消耗与旧新版本关系，成功只替换指定段，失败保留旧片且不把历史片标为当前', async () => {
  await assertRemakeMainFlow(env, red4, blue4)
})

test('JM-012 重做守卫：预算不足预览阻断且不写入，权限隔离与输入校验不触发提交', async () => {
  await assertRemakeGuards(env, red4, blue4)
})

test.afterEach(() => {
  if (env?.modelsSimulator) resetReviewScenarios(env.modelsSimulator)
})
