import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertPromptFailure,
  categoriesPath,
  categoryPath,
  createCategory,
  createPrompt,
  categoryOf,
  deletePrompt,
  deletionOf,
  getPrompt,
  listCategories,
  listPrompts,
  promptPath,
  promptOf,
  promptsPath,
  updateCategory,
  updatePrompt,
  type PromptEntryView,
} from './prompt-http-client.mts'
import { delay } from './prompt-http-fixtures.mts'

function sorted(values: readonly string[]): string[] {
  return [...values].sort()
}

function idsOf(items: readonly PromptEntryView[]): string[] {
  return items.map((item) => item.id)
}

async function seedLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<{ p1: PromptEntryView; p2: PromptEntryView; p3: PromptEntryView; p4: PromptEntryView }> {
  const scene = await createCategory(ctx, group, { code: 'scene', name: '场景', description: '自然场景' })
  assert.equal(scene.version, 1)
  assert.equal(scene.sourceKind, 'custom')
  assert.equal(scene.revision, '')
  assert.equal(scene.enabled, true)
  await createCategory(ctx, group, { code: 'portrait', name: '人像' })
  await createCategory(ctx, group, { code: 'disabled', name: '停用', enabled: false })
  const p1 = await createPrompt(ctx, group, {
    categoryCode: 'scene',
    title: '晨雾公园',
    promptText: '湖边晨雾，柔光摄影',
    tags: ['公园', '晨雾'],
    coverUrl: 'https://example.test/cover.png',
  })
  const p2 = await createPrompt(ctx, group, {
    categoryCode: 'scene',
    title: '雪山日出',
    promptText: 'golden light over snow mountain',
    tags: ['雪山', '日出'],
  })
  const p3 = await createPrompt(ctx, group, {
    categoryCode: 'portrait',
    title: '人像柔光',
    promptText: 'soft portrait light',
    tags: ['柔光', '日出'],
  })
  const p4 = await createPrompt(ctx, group, {
    categoryCode: 'disabled',
    title: '停用条目',
    promptText: '不应出现在默认检索中',
  })
  return { p1, p2, p3, p4 }
}

async function verifyCategoryLifecycle(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const duplicate = await ctx.client.request(categoriesPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { code: 'scene', name: '重复场景' },
  })
  assertPromptFailure(duplicate, 409, 'PROMPT_CATEGORY_CONFLICT', ['重复场景'])
  const updated = await updateCategory(ctx, group, 'scene', {
    expectedVersion: 1,
    name: ' 自然场景 ',
    description: ' 风景与自然 ',
  })
  assert.equal(updated.name, '自然场景')
  assert.equal(updated.description, '风景与自然')
  assert.equal(updated.version, 2)
  const stale = await ctx.client.request(categoryPath(group, 'scene'), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, name: '旧版本修改' },
  })
  assertPromptFailure(stale, 409, 'PROMPT_CATEGORY_VERSION_CONFLICT')
  const missing = await ctx.client.request(categoryPath(group, 'missing-category'), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, name: '不存在' },
  })
  assertPromptFailure(missing, 404, 'PROMPT_CATEGORY_NOT_FOUND')
  const emptyUpdate = await ctx.client.request(categoryPath(group, 'scene'), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 2 },
  })
  assertPromptFailure(emptyUpdate, 400, 'INVALID_PROMPT_INPUT')
  const unknownField = await ctx.client.request(categoryPath(group, 'scene'), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 2, name: '合法', extra: '非法' },
  })
  assertPromptFailure(unknownField, 400, 'INVALID_PROMPT_INPUT', ['extra'])
  const categories = await listCategories(ctx, group)
  assert.deepEqual(sorted(categories.map((item) => item.code)), ['disabled', 'portrait', 'scene'])
  assert.equal(categories.find((item) => item.code === 'scene')?.version, 2)
}

async function verifySearch(
  ctx: PermissionContext,
  group: SyntheticGroup,
  seed: { p1: PromptEntryView; p2: PromptEntryView; p3: PromptEntryView; p4: PromptEntryView },
): Promise<void> {
  const all = await listPrompts(ctx, group)
  assert.deepEqual(sorted(idsOf(all.items)), sorted([seed.p1.id, seed.p2.id, seed.p3.id]))
  assert.equal(all.total, 3)
  assert.equal(all.page, 1)
  assert.equal(all.pageSize, 20)
  assert.deepEqual(all.categories, ['portrait', 'scene'])
  assert.deepEqual(sorted(all.tags), sorted(['公园', '晨雾', '雪山', '日出', '柔光']))
  assert.deepEqual(all.tags, [...new Set(all.items.flatMap((item) => item.tags))])

  const keyword = await listPrompts(ctx, group, { keyword: '晨雾' })
  assert.deepEqual(idsOf(keyword.items), [seed.p1.id])
  assert.equal(keyword.total, 1)
  const caseInsensitive = await listPrompts(ctx, group, { keyword: '  GOLDEN ' })
  assert.deepEqual(idsOf(caseInsensitive.items), [seed.p2.id])
  assert.deepEqual(caseInsensitive.tags, ['雪山', '日出'])
  const promptTextMatch = await listPrompts(ctx, group, { keyword: '柔光' })
  assert.deepEqual(sorted(idsOf(promptTextMatch.items)), sorted([seed.p1.id, seed.p3.id]))

  const sceneOnly = await listPrompts(ctx, group, { category: 'scene' })
  assert.deepEqual(sorted(idsOf(sceneOnly.items)), sorted([seed.p1.id, seed.p2.id]))
  assert.deepEqual(sorted(sceneOnly.tags), sorted(['公园', '晨雾', '雪山', '日出']))
  assert.deepEqual(sceneOnly.tags, [...new Set(sceneOnly.items.flatMap((item) => item.tags))])

  const excluded = await listPrompts(ctx, group, { excludeCategories: ['scene'] })
  assert.deepEqual(idsOf(excluded.items), [seed.p3.id])
  assert.deepEqual(excluded.categories, ['portrait'])

  const byTag = await listPrompts(ctx, group, { tags: ['日出'] })
  assert.deepEqual(sorted(idsOf(byTag.items)), sorted([seed.p2.id, seed.p3.id]))
  assert.deepEqual(byTag.tags, all.tags)
  const multiTag = await listPrompts(ctx, group, { tags: ['晨雾', '柔光'] })
  assert.deepEqual(sorted(idsOf(multiTag.items)), sorted([seed.p1.id, seed.p3.id]))

  const firstPage = await listPrompts(ctx, group, { pageSize: 2, page: 1 })
  assert.equal(firstPage.items.length, 2)
  assert.equal(firstPage.total, 3)
  const secondPage = await listPrompts(ctx, group, { pageSize: 2, page: 2 })
  assert.equal(secondPage.items.length, 1)
  assert.deepEqual(secondPage.tags, all.tags)
  assert.deepEqual(sorted(idsOf([...firstPage.items, ...secondPage.items])), sorted(idsOf(all.items)))
  assert.equal(await listPrompts(ctx, group, { category: 'disabled' }).then((r) => r.total), 0)
}

async function verifyInvalidQueries(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const unknown = await ctx.client.request(`${promptsPath(group)}?role=owner`, {
    cookie: group.account.cookie,
  })
  assertPromptFailure(unknown, 400, 'INVALID_PROMPT_INPUT', ['owner'])
  for (const query of ['page=0', 'page=abc', 'pageSize=101', 'excludeCategories=bad/code']) {
    const response = await ctx.client.request(`${promptsPath(group)}?${query}`, {
      cookie: group.account.cookie,
    })
    assertPromptFailure(response, 400, 'INVALID_PROMPT_INPUT')
  }
  const allCategories = await ctx.client.request(
    `${promptsPath(group)}?category=${encodeURIComponent('全部')}`,
    {
      cookie: group.account.cookie,
    },
  )
  assert.equal(allCategories.status, 200)
  const blankTags = await ctx.client.request(`${promptsPath(group)}?tags=%20`, {
    cookie: group.account.cookie,
  })
  assert.equal(blankTags.status, 200)
}

async function verifyInvalidPromptInputs(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const invalidCases: Record<string, unknown>[] = [
    { categoryCode: 'scene', title: '   ', promptText: '合法文本' },
    { categoryCode: 'scene', title: '标题', promptText: '   ' },
    { categoryCode: 'scene', title: '标题', promptText: '合法', tags: '不是数组' },
    { categoryCode: 'scene', title: '标题', promptText: '合法', tags: [' '] },
    { categoryCode: '全部', title: '标题', promptText: '合法' },
    { categoryCode: 'scene', title: '标题', promptText: '合法', coverUrl: 'javascript:alert(1)' },
  ]
  for (const body of invalidCases) {
    const response = await ctx.client.request(promptsPath(group), {
      method: 'POST',
      cookie: group.account.cookie,
      body,
    })
    assertPromptFailure(response, 400, 'INVALID_PROMPT_INPUT')
  }
  const missingCategory = await ctx.client.request(promptsPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { categoryCode: 'not-created', title: '标题', promptText: '合法' },
  })
  assertPromptFailure(missingCategory, 404, 'PROMPT_CATEGORY_NOT_FOUND')
}

async function verifyPromptUpdates(
  ctx: PermissionContext,
  group: SyntheticGroup,
  seed: { p1: PromptEntryView; p2: PromptEntryView; p4: PromptEntryView },
): Promise<void> {
  const { p1, p2 } = seed
  assert.equal(p1.version, 1)
  assert.equal(p1.promptText, '湖边晨雾，柔光摄影')
  assert.equal(p1.coverUrl, 'https://example.test/cover.png')
  assert.deepEqual(await getPrompt(ctx, group, p1.id), p1)

  await delay(10)
  const updated = await updatePrompt(ctx, group, p2.id, {
    expectedVersion: 1,
    title: ' 雪山日出 改 ',
    tags: [' 雪山 ', '雪山', '日出'],
  })
  assert.equal(updated.title, '雪山日出 改')
  assert.deepEqual(updated.tags, ['雪山', '日出'])
  assert.equal(updated.version, 2)
  assert.equal(updated.promptText, p2.promptText)

  const stale = await ctx.client.request(promptPath(group, p2.id), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, title: '过期修改' },
  })
  assertPromptFailure(stale, 409, 'PROMPT_VERSION_CONFLICT')
  const empty = await ctx.client.request(promptPath(group, p2.id), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 2 },
  })
  assertPromptFailure(empty, 400, 'INVALID_PROMPT_INPUT')
  const missing = await ctx.client.request(promptPath(group, 'prm_missing'), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, title: '不存在' },
  })
  assertPromptFailure(missing, 404, 'PROMPT_NOT_FOUND')
  assert.equal((await listPrompts(ctx, group)).items[0]?.id, p2.id)
}

async function verifyPromptDeletion(
  ctx: PermissionContext,
  group: SyntheticGroup,
  p4: PromptEntryView,
): Promise<void> {
  const wrongDelete = await ctx.client.request(promptPath(group, p4.id), {
    method: 'DELETE',
    cookie: group.account.cookie,
    body: { expectedVersion: 2 },
  })
  assertPromptFailure(wrongDelete, 409, 'PROMPT_VERSION_CONFLICT')
  const deleted = await deletePrompt(ctx, group, p4.id, 1)
  assert.equal(deleted.id, p4.id)
  assert.equal(deleted.status, 'deleted')
  assert.equal(deleted.version, 2)
  assert.ok(Date.parse(deleted.deletedAt) >= Date.parse(p4.updatedAt))
  const deletedRead = await ctx.client.request(promptPath(group, p4.id), {
    cookie: group.account.cookie,
  })
  assertPromptFailure(deletedRead, 404, 'PROMPT_NOT_FOUND')
  const deletedUpdate = await ctx.client.request(promptPath(group, p4.id), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 2, title: '已删除不可改' },
  })
  assertPromptFailure(deletedUpdate, 404, 'PROMPT_NOT_FOUND')
  const deletedAgain = await ctx.client.request(promptPath(group, p4.id), {
    method: 'DELETE',
    cookie: group.account.cookie,
    body: { expectedVersion: 2 },
  })
  assertPromptFailure(deletedAgain, 404, 'PROMPT_NOT_FOUND')
  assert.ok(!(await listPrompts(ctx, group)).items.some((item) => item.id === p4.id))
}

async function verifyPromptLifecycle(
  ctx: PermissionContext,
  group: SyntheticGroup,
  seed: { p1: PromptEntryView; p2: PromptEntryView; p3: PromptEntryView; p4: PromptEntryView },
): Promise<void> {
  await verifyPromptUpdates(ctx, group, seed)
  await verifyPromptDeletion(ctx, group, seed.p4)
}

async function verifyPostAliases(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const aliasPrompt = await createPrompt(ctx, group, {
    categoryCode: 'scene',
    title: 'BFF 别名提示词',
    promptText: '用于 POST 别名更新与删除',
  })
  const updated = await ctx.client.request(`${promptPath(group, aliasPrompt.id)}/update`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, title: 'BFF 别名已更新' },
  })
  const next = promptOf(updated)
  assert.equal(next.title, 'BFF 别名已更新')
  assert.equal(next.version, 2)
  const stale = await ctx.client.request(`${promptPath(group, aliasPrompt.id)}/update`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, title: '过期别名修改' },
  })
  assertPromptFailure(stale, 409, 'PROMPT_VERSION_CONFLICT')
  const deleted = await ctx.client.request(`${promptPath(group, aliasPrompt.id)}/delete`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { expectedVersion: 2 },
  })
  assert.equal(deletionOf(deleted).status, 'deleted')
  const categoryUpdated = await ctx.client.request(`${categoryPath(group, 'portrait')}/update`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, description: '别名更新说明' },
  })
  assert.equal(categoryOf(categoryUpdated).description, '别名更新说明')
  assert.equal(categoryOf(categoryUpdated).version, 2)
}

export async function verifyPromptLibrary(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const seed = await seedLibrary(ctx, group)
  await verifyCategoryLifecycle(ctx, group)
  await verifySearch(ctx, group, seed)
  await verifyInvalidQueries(ctx, group)
  await verifyInvalidPromptInputs(ctx, group)
  await verifyPromptLifecycle(ctx, group, seed)
  await verifyPostAliases(ctx, group)
}
