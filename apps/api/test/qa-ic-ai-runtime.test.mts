import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startQaAiRuntime, type QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { runNativeFallbackScenario } from './qa-ic-ai-runtime-fallback.mts'
import { runIntentScenario } from './qa-ic-ai-runtime-intent.mts'
import { runRevokeScenario } from './qa-ic-ai-runtime-revoke.mts'
import { runToolHistoryScenario } from './qa-ic-ai-runtime-tool-history.mts'

let runtime: QaAiRuntime

before(async () => {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT, '须指定已构建的本机中台工作树')
  runtime = await startQaAiRuntime()
})

after(async () => {
  if (!runtime) return
  await runtime.dispose()
  assert.equal(runtime.exists(), false, '测试临时工作区应已清理')
})

test('IC-010 工具历史经真实中台转换后到达百炼，业务与中台计量一致', async (t) => {
  await runToolHistoryScenario(runtime, (line) => t.diagnostic(line))
})

test('IC-010 意图分流经业务与中台送到百炼，并分别计量', async (t) => {
  await runIntentScenario(runtime, (line) => t.diagnostic(line))
})

test('IC-010 百炼原生回退信号拒绝且同键重试不重复送单或计量', async (t) => {
  await runNativeFallbackScenario(runtime, (line) => t.diagnostic(line))
})

test('IC-010 撤销画布助手授权后新请求与原单重放均被拒绝且无出站', async (t) => {
  await runRevokeScenario(runtime, (line) => t.diagnostic(line))
})
