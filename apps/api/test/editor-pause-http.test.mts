import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { editorContext } from './support/editor-http-flow.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { runPauseTrimApiScenario, runUncertainPauseScenario } from './support/editor-pause-http-scenarios.mts'

let env: ApiHttpTestEnvironment
let ctx: FlowContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'editorpause',
    label: '工程停顿剪辑 API',
    models: true,
    partSizeBytes: 1024 * 1024,
  })
  ctx = editorContext(env)
})

after(async () => {
  await env?.stop()
})

test('CY-001-B 服务端静音分析、确认剪辑点、关闭恢复全片、旧修订比较与指定修订导出', async () => {
  await runPauseTrimApiScenario(ctx, env)
})

test('CY-001-B 复核或缺失人声证据的静音标记不确定且不能吞字', async () => {
  await runUncertainPauseScenario(ctx, env)
})
