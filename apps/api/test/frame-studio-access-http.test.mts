import { after, before, test } from 'node:test'
import { usageClient } from './support/usage-http-harness.mts'
import { startFrameStudioHarness, type FrameStudioHarness } from './support/frame-studio-http-harness.mts'
import { bindStudioHttp } from './support/frame-studio-http-helpers.mts'
import { runAccessHttpFlow } from './support/frame-studio-http-access-flow.mts'
import { runRevocationHttpFlow } from './support/frame-studio-http-revocation-flow.mts'
import { runStreamRevocationFlow } from './support/frame-studio-http-stream-revocation.mts'
import { runQaAccessHttpFlow } from './support/qa-access-http-flow.mts'

let h: FrameStudioHarness

before(async () => {
  h = await startFrameStudioHarness()
  bindStudioHttp(h, usageClient(h as never))
})

after(async () => {
  await h?.close()
})

test('身份与越权：未认证 401、跨租户/工作台/项目/伪造归属 403，合法成员只读与写权限，无副作用', async () => {
  await runAccessHttpFlow()
})

test('撤权窗口：移除成员与撤销 CY 权益立即拒绝新签发与操作，旧直链仅保留原有效期且到期不再取对象', async () => {
  await runRevocationHttpFlow()
})

test('撤权即时停止推送：成员移除与撤销权益关闭事件流且不再发送结束事件或后续事件', async () => {
  await runStreamRevocationFlow()
})

test('QA-ACCESS：三单台与多台账号同名项目/素材/任务/SSE/取消/下载交叉拒绝，撤权停新授权且旧窗口到期', async () => {
  await runQaAccessHttpFlow()
})
