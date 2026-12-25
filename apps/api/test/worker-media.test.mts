import { after, before, test } from 'node:test'
import { bindStudioHttp } from './support/frame-studio-http-helpers.mts'
import { startFrameStudioHarness, type FrameStudioHarness } from './support/frame-studio-http-harness.mts'
import { startRemakeHarness, type RemakeHarness } from './support/remake-http-harness.mts'
import { usageClient } from './support/usage-http-harness.mts'
import { runStudioCancelWorkerFlow, runStudioFrameWorkerFlow } from './support/worker-media-studio-flow.mts'
import { runRemakeWorkerFlow } from './support/worker-media-remake-flow.mts'

let studio: FrameStudioHarness
let remake: RemakeHarness

before(async () => {
  studio = await startFrameStudioHarness()
  bindStudioHttp(studio, usageClient(studio as never))
  remake = await startRemakeHarness()
})

after(async () => {
  await remake?.close()
  await studio?.close()
})

test('带附件取帧任务由 Worker 自动推进并复用验图登记与结算，拒绝输出不登记', async () => {
  await runStudioFrameWorkerFlow()
})

test('取帧任务后台取消完成后 Worker 记录清理清单', async () => {
  await runStudioCancelWorkerFlow()
})

test('复刻取帧任务关闭页面后由 Worker 自动验证输出并同步 ready/rejected 依据', async () => {
  await runRemakeWorkerFlow(remake)
})
