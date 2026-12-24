import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { runEditorRevisionScenario } from './support/editor-http-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'editor', label: '工程剪辑 API' })
})

after(async () => {
  await env?.stop()
})

test('CY-001 初版与替换首秒修订、原音轨与旧版保留、重叠与过期修订拒绝', async () => {
  await runEditorRevisionScenario(env)
})
