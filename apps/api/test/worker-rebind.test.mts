import { after, before, test } from 'node:test'
import { startTaskHarness, type TaskHarness } from './support/tasks-http-harness.mts'
import { runWorkerRebindFlow } from './support/worker-rebind-flow.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

test('中台重启丢失 grants 后 Worker 以同一幂等键与请求摘要重绑，仍只有一条平台执行且只结算一次', async () => {
  await runWorkerRebindFlow(h)
})
