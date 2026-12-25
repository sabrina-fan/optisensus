import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { runManuscriptHttpScenario } from './support/manuscript-http-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'manuscript', label: '原稿校对 API' })
})

after(async () => {
  await env?.stop()
})

test('CY-013 原稿导入校对、定时插图修订、并发与权限边界', async () => {
  await runManuscriptHttpScenario(env)
})
