import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import {
  createIcWorkspace,
  importZip,
  sharedVideoPackage,
  startPersonalAssetsHarness,
  type PersonalAssetsHarness,
  type PersonalAssetEntryView,
  type PersonalAssetReceipt,
} from './support/personal-assets-http-setup.mts'
import { runLibraryScenario } from './support/personal-assets-http-library.mts'
import { runMutationScenario } from './support/personal-assets-http-mutations.mts'
import { runCanvasInsertScenario } from './support/personal-assets-http-canvas.mts'
import {
  runCanvasCollaborationScenario,
  runCanvasIdempotencyScenario,
  runCanvasReplacementScenario,
  runCanvasRollbackScenario,
  runCanvasValidationAndDeleteScenario,
} from './support/personal-assets-http-canvas-cases.mts'
import {
  runFormatUnsupportedScenario,
  runInvalidImportScenario,
  runIsolationScenario,
  runOutboxRetryScenario,
} from './support/personal-assets-http-guards.mts'

let harness: PersonalAssetsHarness
let ctx: FlowContext

before(async () => {
  harness = await startPersonalAssetsHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness?.stop()
})

test('IC-011 重复导入条目 ID 独立，共享视频删除其一后其余可播放并重新导出', async () => {
  const workspace = await createIcWorkspace(ctx, 'library')
  await runLibraryScenario(ctx, harness.env.platform, workspace)
})

test('IC-011 手动创建、更新、引用、同步与缺失版本报告保持回执与持有关系', async () => {
  const workspace = await createIcWorkspace(ctx, 'mutations')
  await runMutationScenario(ctx, harness.env.platform, workspace)
})

test('IC-011 个人素材可在画布内插入为独立项目节点并拒绝伪造引用', async () => {
  const workspace = await createIcWorkspace(ctx, 'canvas-insert')
  await runCanvasInsertScenario(ctx, harness.env.platform, workspace)
})

test('IC-011 个人素材导入拒绝伪造节点，删除个人条目或整张画布不破坏项目副本并清理引用', async () => {
  const workspace = await createIcWorkspace(ctx, 'canvas-validation-delete')
  await runCanvasValidationAndDeleteScenario(ctx, harness.env, workspace)
})

test('IC-011 共享引用在节点替换与逐个删除时只释放最后一个使用者', async () => {
  const workspace = await createIcWorkspace(ctx, 'canvas-replacement')
  await runCanvasReplacementScenario(ctx, harness.env, workspace)
})

test('IC-011 协作者可见已插入节点和媒体，只读与跨用户导入被拒绝，协作者删除节点清理所有者引用', async () => {
  const workspace = await createIcWorkspace(ctx, 'canvas-collaboration')
  await runCanvasCollaborationScenario(ctx, harness.env, workspace)
})

test('IC-011 并发与重试插入幂等，冲突版本被拒绝', async () => {
  const workspace = await createIcWorkspace(ctx, 'canvas-idempotency')
  await runCanvasIdempotencyScenario(ctx, harness.env, workspace)
})

test('IC-011 导入各阶段失败完整回滚且可使用原请求重试', async () => {
  const workspace = await createIcWorkspace(ctx, 'canvas-rollback')
  await runCanvasRollbackScenario(ctx, harness.env, workspace)
})

test('IC-011 平台拒绝 415 时返回格式不支持领域错误，WebM 正常上传', async () => {
  const workspace = await createIcWorkspace(ctx, 'format')
  await runFormatUnsupportedScenario(ctx, harness.env.platform, workspace)
})

test('IC-011 非法压缩包、只读角色、跨区隔离、跨工作台与释放重试均不破坏素材', async () => {
  const workspace = await createIcWorkspace(ctx, 'guards')
  const fixture = sharedVideoPackage()
  const imported = await importZip(ctx, workspace.account.cookie, workspace.workspaceId, fixture.archive)
  assert.equal(imported.status, 201, imported.text)
  const body = imported.body as {
    entries: PersonalAssetEntryView[]
    receipt: PersonalAssetReceipt
  }
  await runInvalidImportScenario(ctx, workspace)
  await runIsolationScenario(ctx, workspace, body.entries, body.receipt)
  await runOutboxRetryScenario(ctx, harness.env.platform, workspace)
})
