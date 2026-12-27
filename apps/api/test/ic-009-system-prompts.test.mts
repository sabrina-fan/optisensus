import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startCanvasApiHarness } from './support/canvas-http-setup.mts'
import { createPromptGroup } from './support/prompt-http-fixtures.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'
import {
  categoriesPath,
  categoryPath,
  promptPath,
  promptsPath,
  createCategory,
  createPrompt,
  createReference,
  listPrompts,
} from './support/prompt-http-client.mts'

async function setupMembers(harness: Awaited<ReturnType<typeof startCanvasApiHarness>>) {
  const ctx = harness.ctx
  const group = await createPromptGroup(ctx, 'managed')
  const member = await createActiveAccount(ctx, 'managed-member@example.test', '成员')
  await acceptInvitation(
    ctx,
    member.cookie,
    await inviteMember(ctx, group.account.cookie, group.workspaceId, member.email, 'member'),
  )
  return { ctx, group, member }
}
test('IC-009 管理员维护系统分类，普通成员可引用，不可增删改或移入移出，原有共享仍可写', async (t) => {
  const harness = await startCanvasApiHarness()
  t.after(() => harness.stop())
  const { ctx, group, member } = await setupMembers(harness)
  const asMember = { ...group, account: member }
  const system = { code: 'curated', name: '构图', sourceKind: 'system' }
  const shared = await createCategory(ctx, group, { code: 'shared', name: '协作' })
  const text = { title: '对角线', promptText: '合成山景与斜光', categoryCode: system.code, tags: ['构图'] }
  const request = (method: string, path: string, body: unknown, cookie = member.cookie) =>
    ctx.client.request(path, { method, cookie, body })
  const created = await request('POST', categoriesPath(group), system, group.account.cookie)
  assert.equal(created.status, 201)
  assert.equal((created.body as { category: { sourceKind: string } }).category.sourceKind, 'system')
  const prompt = await createPrompt(ctx, group, text)
  const own = await createPrompt(ctx, asMember, { ...text, categoryCode: shared.code, title: '协作条目' })
  const ref = await createReference(ctx, asMember, prompt.id, { count: 1 })
  assert.equal(ref.promptText, text.promptText)
  assert.equal((await request('POST', categoriesPath(group), { ...system, code: 'other' })).status, 403)
  assert.equal(
    (await request('PATCH', categoryPath(group, system.code), { expectedVersion: 1, enabled: false })).status,
    403,
  )
  assert.equal((await request('POST', promptsPath(group), text)).status, 403)
  const path = promptPath(group, prompt.id)
  for (const changes of [{ title: '篡改' }, { categoryCode: shared.code }])
    assert.equal((await request('PATCH', path, { expectedVersion: 1, ...changes })).status, 403)
  assert.equal((await request('DELETE', path, { expectedVersion: 1 })).status, 403)
  assert.equal(
    (await request('PATCH', promptPath(group, own.id), { expectedVersion: 1, categoryCode: system.code }))
      .status,
    403,
  )
  for (const [code, sourceKind] of [
    ['shared', 'system'],
    ['curated', 'custom'],
  ]) {
    assert.equal(
      (
        await request(
          'PATCH',
          categoryPath(group, code!),
          { expectedVersion: 1, sourceKind },
          group.account.cookie,
        )
      ).status,
      409,
    )
  }
  assert.equal(
    (await request('PATCH', path, { expectedVersion: 1, title: '新构图' }, group.account.cookie)).status,
    200,
  )
  const list = await listPrompts(ctx, asMember)
  assert.equal(list.items.find((i) => i.id === prompt.id)?.title, '新构图')
})
