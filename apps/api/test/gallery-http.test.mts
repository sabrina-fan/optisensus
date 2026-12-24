import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { runGalleryAcceptanceScenario } from './support/gallery-http-acceptance.mts'
import { createRestartState, verifyRestartState, type RestartState } from './support/gallery-http-restart.mts'
import { listTasks } from './support/gallery-http-client.mts'
import { galleryGroup, galleryProject } from './support/gallery-http-fixtures.mts'
import { runGalleryIsolationScenario } from './support/gallery-http-isolation.mts'
import { runGalleryRejectionScenario } from './support/gallery-http-rejections.mts'
import { startGalleryApiHarness, type GalleryApiHarness } from './support/gallery-http-setup.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'

let harness: GalleryApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startGalleryApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness?.stop()
})

async function freshTarget(label: string): Promise<{ group: SyntheticGroup; projectId: string }> {
  const group = await galleryGroup(ctx, label)
  const project = await galleryProject(ctx, group, `CY009 ${label} 项目`)
  return { group, projectId: project.id }
}

test('CY-009 图鉴区分示意封面与可用样片，更新模板不改旧任务，同批逐条回读并支持历史成片恢复', async () => {
  const { group, projectId } = await freshTarget('accept')
  await runGalleryAcceptanceScenario(ctx, group, projectId)
})

test('CY-009 未授权、示意或演示样片、缺失过期已删成片与停用模板均不可引用', async () => {
  const { group, projectId } = await freshTarget('reject')
  await runGalleryRejectionScenario(ctx, group, projectId)
})

test('CY-009 跨区隔离、只读成员、跨工作台拒绝与篡改输入均不写数据', async () => {
  const group = await galleryGroup(ctx, 'isolation')
  await runGalleryIsolationScenario(ctx, group)
})

test('CY-009 重启后图鉴、模板双版本、历史成片与冻结任务读回一致', async () => {
  const { group, projectId } = await freshTarget('restart')
  const state: RestartState = await createRestartState(ctx, group, projectId)
  ctx = await harness.restart()
  await verifyRestartState(ctx, group, projectId, state)
  assert.equal((await listTasks(ctx, group, projectId)).length, 1)
})
