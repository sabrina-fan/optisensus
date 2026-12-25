import { after, before, test } from 'node:test'
import { usageClient } from './support/usage-http-harness.mts'
import { startFrameStudioHarness, type FrameStudioHarness } from './support/frame-studio-http-harness.mts'
import { bindStudioHttp } from './support/frame-studio-http-helpers.mts'
import { runRenewHttpFlow } from './support/frame-studio-http-renew-flow.mts'
import { runCancelHttpFlow } from './support/frame-studio-http-cancel-flow.mts'

let h: FrameStudioHarness

before(async () => {
  h = await startFrameStudioHarness()
  bindStudioHttp(h, usageClient(h as never))
})

after(async () => {
  await h?.close()
})

test('续签与失败重试：本地恢复、执行中原执行续签、失败手动新 intent 并保留旧证据', async () => {
  await runRenewHttpFlow()
})

test('取消与终态：派发前释放、未确认先查、取消中确认、成功优先、终态冲突冻结与迟到对象清理清单', async () => {
  await runCancelHttpFlow()
})
