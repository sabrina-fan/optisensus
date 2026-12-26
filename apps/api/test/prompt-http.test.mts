import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { startCanvasApiHarness, type CanvasApiHarness } from './support/canvas-http-setup.mts'
import { createPromptGroup } from './support/prompt-http-fixtures.mts'
import { verifyPromptLibrary } from './support/prompt-http-library.mts'
import { verifyGenerationSnapshots, verifySnapshotRestored } from './support/prompt-http-snapshots.mts'
import { verifyExternalSync, verifyMovingExternalPrompt } from './support/prompt-http-sync.mts'
import { verifyPromptIsolation } from './support/prompt-http-isolation.mts'
import { createCategory, createPrompt, createReference } from './support/prompt-http-client.mts'

let harness: CanvasApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startCanvasApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

test('IC-009 提示词分类、检索、编辑删除与输入校验', async () => {
  const group = await createPromptGroup(ctx, 'library')
  await verifyPromptLibrary(ctx, group)
})

test('IC-009 生成时文本快照不受编辑删除影响且重启可读回', async () => {
  const group = await createPromptGroup(ctx, 'snapshot')
  const state = await verifyGenerationSnapshots(ctx, group)
  ctx = await harness.restart()
  await verifySnapshotRestored(ctx, group, state)
})

test('IC-009 外部提示词源同步与冲突保护', async () => {
  const group = await createPromptGroup(ctx, 'sync')
  await verifyExternalSync(ctx, group)
})

test('IC-009 权限隔离、只读角色与篡改输入拒绝', async () => {
  const group = await createPromptGroup(ctx, 'isolation')
  await createCategory(ctx, group, { code: 'scene', name: '受保护分类' })
  const prompt = await createPrompt(ctx, group, {
    categoryCode: 'scene',
    title: '受保护提示词',
    promptText: '受保护正文',
    tags: ['安全'],
  })
  const reference = await createReference(ctx, group, prompt.id, {
    model: 'synthetic-image-v1',
    aspectRatio: '16:9',
    count: 1,
  })
  await verifyPromptIsolation(ctx, group, { prompt, reference })
})

test('IC-009 移动外部提示词后原分类不能复活副本，同名目标分类能独立同步和翻页', async () => {
  const group = await createPromptGroup(ctx, 'move')
  await verifyMovingExternalPrompt(ctx, group)
})
