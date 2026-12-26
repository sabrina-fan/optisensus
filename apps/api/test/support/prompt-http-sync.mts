import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertPromptFailure,
  categoryPath,
  createCategory,
  createPrompt,
  deletePrompt,
  getPrompt,
  listCategories,
  listPrompts,
  syncCategory,
  updatePrompt,
  type PromptEntryView,
} from './prompt-http-client.mts'

type SyncEntryInput = {
  externalKey: string
  title: string
  promptText: string
  tags?: string[]
  coverUrl?: string
}

function entryA(): SyncEntryInput {
  return {
    externalKey: 'key-a',
    title: '外部 A',
    promptText: '外部文本 A',
    tags: ['风景'],
    coverUrl: 'https://example.test/a.png',
  }
}

function entryB(): SyncEntryInput {
  return { externalKey: 'key-b', title: '外部 B', promptText: '外部文本 B' }
}

function entryC(): SyncEntryInput {
  return { externalKey: 'key-c', title: '外部 C', promptText: '外部文本 C', tags: ['新标签'] }
}

async function expectSyncFailure(
  ctx: PermissionContext,
  group: SyntheticGroup,
  code: string,
  body: Record<string, unknown>,
  failure: readonly [number, string],
): Promise<ApiResponse> {
  const response = await ctx.client.request(`${categoryPath(group, code)}/sync`, {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
  assertPromptFailure(response, failure[0], failure[1])
  return response
}

function byKey(items: readonly PromptEntryView[]): Map<string, PromptEntryView> {
  const map = new Map<string, PromptEntryView>()
  for (const item of items) {
    if (item.externalKey !== null) map.set(item.externalKey, item)
  }
  return map
}

async function externalItems(
  ctx: PermissionContext,
  group: SyntheticGroup,
  code: string,
): Promise<Map<string, PromptEntryView>> {
  const listed = await listPrompts(ctx, group, { category: code, pageSize: 100 })
  return byKey(listed.items)
}

async function categoryState(
  ctx: PermissionContext,
  group: SyntheticGroup,
  code: string,
): Promise<{ revision: string; version: number }> {
  const category = (await listCategories(ctx, group)).find((item) => item.code === code)
  assert.ok(category)
  return { revision: category.revision, version: category.version }
}

async function verifyInitialSyncAndStale(
  ctx: PermissionContext,
  group: SyntheticGroup,
  code: string,
): Promise<void> {
  const first = await syncCategoryCall(ctx, group, code, {
    revision: 'rev-1',
    entries: [entryA(), entryB()],
  })
  assert.deepEqual(first.synced, { created: 2, updated: 0, removed: 0 })
  assert.equal(first.category.revision, 'rev-1')
  assert.equal(first.category.version, 2)
  let items = await externalItems(ctx, group, code)
  assert.deepEqual([...items.keys()].sort(), ['key-a', 'key-b'])
  const a = items.get('key-a')!
  assert.equal(a.sourceKind, 'external')
  assert.equal(a.locallyEdited, false)
  assert.equal(a.version, 1)
  assert.equal(a.title, '外部 A')
  assert.equal(a.promptText, '外部文本 A')
  assert.deepEqual(a.tags, ['风景'])
  assert.equal(a.coverUrl, 'https://example.test/a.png')

  await expectSyncFailure(ctx, group, code, { baseRevision: 'rev-0', revision: 'rev-2', entries: [] }, [
    409,
    'PROMPT_SYNC_CONFLICT',
  ])
  items = await externalItems(ctx, group, code)
  assert.deepEqual([...items.keys()].sort(), ['key-a', 'key-b'])
  assert.deepEqual(await categoryState(ctx, group, code), { revision: 'rev-1', version: 2 })
}

function syncCategoryCall(
  ctx: PermissionContext,
  group: SyntheticGroup,
  code: string,
  body: Record<string, unknown>,
) {
  return syncCategory(ctx, group, code, body)
}

async function verifyUpdateRemoveAndLocalConflict(
  ctx: PermissionContext,
  group: SyntheticGroup,
  code: string,
): Promise<void> {
  const updatedA: SyncEntryInput = {
    externalKey: 'key-a',
    title: '外部 A 更新',
    promptText: '外部文本 A 更新',
    tags: ['风景', '更新'],
  }
  const second = await syncCategoryCall(ctx, group, code, {
    baseRevision: 'rev-1',
    revision: 'rev-2',
    entries: [updatedA, entryC()],
  })
  assert.deepEqual(second.synced, { created: 1, updated: 1, removed: 1 })
  assert.equal(second.category.revision, 'rev-2')
  assert.equal(second.category.version, 3)
  let items = await externalItems(ctx, group, code)
  assert.deepEqual([...items.keys()].sort(), ['key-a', 'key-c'])
  const a = items.get('key-a')!
  assert.equal(a.title, '外部 A 更新')
  assert.equal(a.version, 2)
  assert.deepEqual(a.tags, ['风景', '更新'])
  const c = items.get('key-c')!
  assert.equal(c.version, 1)
  assert.equal(c.title, '外部 C')

  const localEdit = await updatePrompt(ctx, group, a.id, {
    expectedVersion: 2,
    title: '本地改名',
    promptText: '本地改写文本',
  })
  assert.equal(localEdit.version, 3)
  assert.equal(localEdit.locallyEdited, true)
  await expectSyncFailure(
    ctx,
    group,
    code,
    { baseRevision: 'rev-2', revision: 'rev-3', entries: [entryA(), entryC()] },
    [409, 'PROMPT_SYNC_CONFLICT'],
  )
  await expectSyncFailure(ctx, group, code, { baseRevision: 'rev-2', revision: 'rev-4', entries: [] }, [
    409,
    'PROMPT_SYNC_CONFLICT',
  ])
  items = await externalItems(ctx, group, code)
  assert.equal(items.get('key-a')?.title, '本地改名')
  assert.equal(items.get('key-a')?.version, 3)
  assert.equal(items.get('key-a')?.locallyEdited, true)
  assert.equal(items.get('key-c')?.version, 1)
  assert.deepEqual(await categoryState(ctx, group, code), { revision: 'rev-2', version: 3 })
}

async function verifyLocalDeleteConflict(
  ctx: PermissionContext,
  group: SyntheticGroup,
  code: string,
): Promise<void> {
  const initial = await syncCategoryCall(ctx, group, code, {
    revision: 'rev-1',
    entries: [entryA(), entryB()],
  })
  assert.deepEqual(initial.synced, { created: 2, updated: 0, removed: 0 })
  const a = (await externalItems(ctx, group, code)).get('key-a')!
  const deletion = await deletePrompt(ctx, group, a.id, 1)
  assert.equal(deletion.status, 'deleted')
  assert.equal(deletion.version, 2)
  await expectSyncFailure(
    ctx,
    group,
    code,
    { baseRevision: 'rev-1', revision: 'rev-2', entries: [entryA(), entryB()] },
    [409, 'PROMPT_SYNC_CONFLICT'],
  )
  const items = await externalItems(ctx, group, code)
  assert.deepEqual([...items.keys()], ['key-b'])
  assert.equal(items.get('key-b')?.version, 1)
  assert.deepEqual(await categoryState(ctx, group, code), { revision: 'rev-1', version: 2 })
}

async function verifySyncErrors(ctx: PermissionContext, group: SyntheticGroup, code: string): Promise<void> {
  await expectSyncFailure(ctx, group, 'custom', { baseRevision: '', revision: 'rev-1', entries: [] }, [
    409,
    'PROMPT_SYNC_NOT_EXTERNAL',
  ])
  await expectSyncFailure(
    ctx,
    group,
    'missing-category',
    { baseRevision: '', revision: 'rev-1', entries: [] },
    [404, 'PROMPT_CATEGORY_NOT_FOUND'],
  )
  const duplicate = await ctx.client.request(`${categoryPath(group, code)}/sync`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { baseRevision: 'rev-2', revision: 'rev-3', entries: [entryA(), entryA()] },
  })
  assertPromptFailure(duplicate, 400, 'INVALID_PROMPT_INPUT')
  const missingRevision = await ctx.client.request(`${categoryPath(group, code)}/sync`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { baseRevision: 'rev-2', entries: [] },
  })
  assertPromptFailure(missingRevision, 400, 'INVALID_PROMPT_INPUT')
}

export async function verifyMovingExternalPrompt(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<void> {
  const source = 'external-first'
  const target = 'external-second'
  for (const code of [source, target]) {
    await createCategory(ctx, group, { code, name: '同名场景', sourceKind: 'external' })
  }
  await syncCategory(ctx, group, source, { revision: 'rev-1', entries: [entryA()] })
  const original = (await externalItems(ctx, group, source)).get('key-a')
  assert.ok(original)
  const moved = await updatePrompt(ctx, group, original.id, {
    expectedVersion: original.version,
    categoryCode: target,
    title: '我的本地改稿',
  })
  assert.equal(moved.id, original.id)
  assert.equal(moved.categoryCode, target)
  await expectSyncFailure(
    ctx,
    group,
    source,
    { baseRevision: 'rev-1', revision: 'rev-2', entries: [entryA()] },
    [409, 'PROMPT_SYNC_CONFLICT'],
  )
  await syncCategory(ctx, group, target, { revision: 'target-1', entries: [entryA()] })
  const retained = await getPrompt(ctx, group, original.id)
  assert.equal(retained.title, '我的本地改稿')
  assert.equal(retained.sourceKind, 'local')
  assert.equal(retained.externalKey, null)
  assert.equal((await listPrompts(ctx, group, { category: source })).items.length, 0)
  const listed = await listPrompts(ctx, group, { category: target, pageSize: 1, page: 2 })
  assert.equal(listed.total, 2)
  assert.equal(listed.items.length, 1)
  assert.notEqual((await externalItems(ctx, group, target)).get('key-a')?.id, original.id)
}

export async function verifyExternalSync(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  await createCategory(ctx, group, { code: 'custom', name: '本地分类' })
  const localPrompt = await createPrompt(ctx, group, {
    categoryCode: 'custom',
    title: '本地提示词',
    promptText: '本地正文',
  })
  await createCategory(ctx, group, {
    code: 'external-scenes',
    name: '外部场景',
    sourceKind: 'external',
    sourceUrl: 'https://example.test/prompts.json',
  })
  await createCategory(ctx, group, {
    code: 'external-two',
    name: '外部二',
    sourceKind: 'external',
  })
  await verifyInitialSyncAndStale(ctx, group, 'external-scenes')
  await verifyUpdateRemoveAndLocalConflict(ctx, group, 'external-scenes')
  await verifyLocalDeleteConflict(ctx, group, 'external-two')
  await verifySyncErrors(ctx, group, 'external-scenes')
  assert.deepEqual(await getPrompt(ctx, group, localPrompt.id), localPrompt)
}
