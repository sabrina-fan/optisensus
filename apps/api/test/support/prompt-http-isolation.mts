import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createPromptGroup } from './prompt-http-fixtures.mts'
import {
  assertPromptFailure,
  categoriesPath,
  categoryPath,
  createCategory,
  createPrompt,
  getPrompt,
  listCategories,
  listPrompts,
  listReferences,
  promptPath,
  promptsPath,
  readReference,
  referencesPath,
  type PromptEntryView,
  type PromptReferenceView,
} from './prompt-http-client.mts'

const parameters = { model: 'synthetic-image-v1', aspectRatio: '16:9', count: 1 }

async function verifyUnauthenticated(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  for (const path of [promptsPath(group), categoriesPath(group), referencesPath(group)]) {
    const response = await ctx.client.request(path)
    assert.equal(response.status, 401)
    assert.ok(!response.text.includes(group.namespace))
  }
}

type CrossWorkspaceCase = { request: Promise<ApiResponse>; code: string }

function crossCase(request: Promise<ApiResponse>, code: string): CrossWorkspaceCase {
  return { request, code }
}

function crossWorkspaceCases(
  ctx: PermissionContext,
  other: SyntheticGroup,
  prompt: PromptEntryView,
  reference: PromptReferenceView,
): CrossWorkspaceCase[] {
  const { cookie } = other.account
  const promptRequest = (method: string, body: Record<string, unknown>) =>
    ctx.client.request(promptPath(other, prompt.id), { method, cookie, body })
  return [
    crossCase(
      ctx.client.request(promptsPath(other), {
        method: 'POST',
        cookie,
        body: { categoryCode: 'scene', title: '越界创建', promptText: '越界正文' },
      }),
      'PROMPT_CATEGORY_NOT_FOUND',
    ),
    crossCase(ctx.client.request(promptPath(other, prompt.id), { cookie }), 'PROMPT_NOT_FOUND'),
    crossCase(promptRequest('PATCH', { expectedVersion: 1, title: '越界修改' }), 'PROMPT_NOT_FOUND'),
    crossCase(promptRequest('DELETE', { expectedVersion: 1 }), 'PROMPT_NOT_FOUND'),
    crossCase(
      ctx.client.request(categoryPath(other, 'scene'), {
        method: 'PATCH',
        cookie,
        body: { expectedVersion: 1, name: '越界分类' },
      }),
      'PROMPT_CATEGORY_NOT_FOUND',
    ),
    crossCase(
      ctx.client.request(`${categoryPath(other, 'scene')}/sync`, {
        method: 'POST',
        cookie,
        body: { baseRevision: '', revision: 'r1', entries: [] },
      }),
      'PROMPT_CATEGORY_NOT_FOUND',
    ),
    crossCase(
      ctx.client.request(`${promptPath(other, prompt.id)}/references`, {
        method: 'POST',
        cookie,
        body: { parameters },
      }),
      'PROMPT_NOT_FOUND',
    ),
    crossCase(
      ctx.client.request(`${referencesPath(other)}/${reference.id}`, { cookie }),
      'PROMPT_REFERENCE_NOT_FOUND',
    ),
  ]
}

async function verifyCrossWorkspace(
  ctx: PermissionContext,
  group: SyntheticGroup,
  seeded: { prompt: PromptEntryView; reference: PromptReferenceView },
): Promise<void> {
  const { prompt, reference } = seeded
  const other = await createPromptGroup(ctx, 'isolation-other')
  const forbidden = [prompt.id, prompt.title, reference.id, group.namespace, '受保护分类']
  assert.equal((await listPrompts(ctx, other)).total, 0)
  assert.deepEqual(await listCategories(ctx, other), [])
  assert.deepEqual(await listReferences(ctx, other), [])
  for (const item of crossWorkspaceCases(ctx, other, prompt, reference)) {
    assertPromptFailure(await item.request, 404, item.code, forbidden)
  }
  assert.deepEqual(await getPrompt(ctx, group, prompt.id), prompt)
  assert.deepEqual(await readReference(ctx, group, reference.id), reference)
}

async function verifyWorkbenchBoundary(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const granted = await ctx.client.request(`/v1/workspaces/${group.workspaceId}/entitlements`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { workbench: 'cy' },
  })
  assert.equal(granted.status, 201)
  const cyGroup: SyntheticGroup = { ...group, workbench: 'cy' }
  const cyRead = await ctx.client.request(promptsPath(cyGroup), {
    cookie: group.account.cookie,
  })
  assertPromptFailure(cyRead, 403, 'PROMPT_WORKBENCH_FORBIDDEN', [group.namespace])
  const cyWrite = await ctx.client.request(categoriesPath(cyGroup), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { code: 'cy-cat', name: '越界分类' },
  })
  assertPromptFailure(cyWrite, 403, 'PROMPT_WORKBENCH_FORBIDDEN', ['越界分类'])
  const jmGroup: SyntheticGroup = { ...group, workbench: 'jm' }
  const jmRead = await ctx.client.request(promptsPath(jmGroup), {
    cookie: group.account.cookie,
  })
  assertPromptFailure(jmRead, 403, 'WORKBENCH_FORBIDDEN')
}

function viewerWriteRequests(
  ctx: PermissionContext,
  viewerGroup: SyntheticGroup,
  prompt: PromptEntryView,
): Promise<ApiResponse>[] {
  const cookie = viewerGroup.account.cookie
  return [
    ctx.client.request(promptsPath(viewerGroup), {
      method: 'POST',
      cookie,
      body: { categoryCode: 'scene', title: '禁止写入', promptText: '禁止正文' },
    }),
    ctx.client.request(promptPath(viewerGroup, prompt.id), {
      method: 'PATCH',
      cookie,
      body: { expectedVersion: 1, title: '禁止写入' },
    }),
    ctx.client.request(promptPath(viewerGroup, prompt.id), {
      method: 'DELETE',
      cookie,
      body: { expectedVersion: 1 },
    }),
    ctx.client.request(categoriesPath(viewerGroup), {
      method: 'POST',
      cookie,
      body: { code: 'viewer-cat', name: '禁止写入' },
    }),
    ctx.client.request(categoryPath(viewerGroup, 'scene'), {
      method: 'PATCH',
      cookie,
      body: { expectedVersion: 1, name: '禁止写入' },
    }),
    ctx.client.request(`${categoryPath(viewerGroup, 'scene')}/sync`, {
      method: 'POST',
      cookie,
      body: { baseRevision: '', revision: 'r1', entries: [] },
    }),
    ctx.client.request(`${promptPath(viewerGroup, prompt.id)}/references`, {
      method: 'POST',
      cookie,
      body: { parameters },
    }),
  ]
}

async function verifyViewerReadOnly(
  ctx: PermissionContext,
  group: SyntheticGroup,
  seeded: { prompt: PromptEntryView; reference: PromptReferenceView },
): Promise<void> {
  const { prompt, reference } = seeded
  const viewer = await createActiveAccount(ctx, 'ic009-viewer@example.test', 'IC009 只读')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = { ...group, account: viewer }
  const listed = await listPrompts(ctx, viewerGroup)
  assert.deepEqual(
    listed.items.map((item) => item.id),
    [prompt.id],
  )
  assert.equal((await listCategories(ctx, viewerGroup)).length, 1)
  assert.deepEqual(await readReference(ctx, viewerGroup, reference.id), reference)
  assert.deepEqual(await listReferences(ctx, viewerGroup), [reference])
  const forbidden = [prompt.title, prompt.id, '禁止写入']
  for (const response of await Promise.all(viewerWriteRequests(ctx, viewerGroup, prompt))) {
    assertPromptFailure(response, 403, 'ROLE_FORBIDDEN', forbidden)
  }
  assert.deepEqual(await getPrompt(ctx, group, prompt.id), prompt)
}

async function verifyNamespaceRotation(ctx: PermissionContext): Promise<void> {
  const group = await createPromptGroup(ctx, 'rotation')
  await createCategory(ctx, group, { code: 'scene', name: '轮换前分类' })
  const prompt = await createPrompt(ctx, group, {
    categoryCode: 'scene',
    title: '轮换前提示词',
    promptText: '轮换前正文',
  })
  const revoked = await ctx.client.request(`/v1/workspaces/${group.workspaceId}/entitlements/ic`, {
    method: 'DELETE',
    cookie: group.account.cookie,
  })
  assert.equal(revoked.status, 200)
  const denied = await ctx.client.request(promptsPath(group), { cookie: group.account.cookie })
  assertPromptFailure(denied, 403, 'WORKBENCH_FORBIDDEN', [group.namespace, prompt.title])
  const granted = await ctx.client.request(`/v1/workspaces/${group.workspaceId}/entitlements`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { workbench: 'ic' },
  })
  assert.equal(granted.status, 201)
  const namespace = (granted.body as { entitlement: { ownerNamespace: string } }).entitlement.ownerNamespace
  assert.notEqual(namespace, group.namespace)
  const rotated: SyntheticGroup = { ...group, namespace }
  assert.equal((await listPrompts(ctx, rotated)).total, 0)
  assert.deepEqual(await listCategories(ctx, rotated), [])
  const missing = await ctx.client.request(promptPath(rotated, prompt.id), {
    cookie: group.account.cookie,
  })
  assertPromptFailure(missing, 404, 'PROMPT_NOT_FOUND', [group.namespace, namespace])
  const freshCategory = await createCategory(ctx, rotated, { code: 'scene', name: '轮换后分类' })
  assert.notEqual(freshCategory.id, prompt.id)
  const freshPrompt = await createPrompt(ctx, rotated, {
    categoryCode: 'scene',
    title: '轮换后提示词',
    promptText: '轮换后正文',
  })
  assert.notEqual(freshPrompt.id, prompt.id)
}

type TamperCase = { path: string; method: string; body: unknown; forbidden: string }

function tamperedCases(group: SyntheticGroup, prompt: PromptEntryView, partner: string): TamperCase[] {
  return [
    {
      path: categoriesPath(group),
      method: 'POST',
      body: { code: 'tamper', name: '伪造分类', ownerNamespace: group.namespace },
      forbidden: group.namespace,
    },
    {
      path: promptsPath(group),
      method: 'POST',
      body: {
        categoryCode: 'scene',
        title: '伪造提示词',
        promptText: '伪造正文',
        workspaceId: group.workspaceId,
      },
      forbidden: group.workspaceId,
    },
    {
      path: promptPath(group, prompt.id),
      method: 'PATCH',
      body: { expectedVersion: 1, title: '伪造', workbench: 'cy' },
      forbidden: 'cy',
    },
    {
      path: promptPath(group, prompt.id),
      method: 'DELETE',
      body: { expectedVersion: 1, role: 'owner' },
      forbidden: 'owner',
    },
    {
      path: categoryPath(group, 'scene'),
      method: 'PATCH',
      body: { expectedVersion: 1, name: '伪造', ownerNamespace: partner },
      forbidden: partner,
    },
    {
      path: `${categoryPath(group, 'scene')}/sync`,
      method: 'POST',
      body: { baseRevision: '', revision: 'r1', entries: [], ownerNamespace: partner },
      forbidden: partner,
    },
    {
      path: `${promptPath(group, prompt.id)}/references`,
      method: 'POST',
      body: { parameters: { model: 'x' }, workspaceId: group.workspaceId },
      forbidden: group.workspaceId,
    },
  ]
}

async function verifyTamperedInputs(
  ctx: PermissionContext,
  group: SyntheticGroup,
  prompt: PromptEntryView,
): Promise<void> {
  const partner = await createPromptGroup(ctx, 'tamper-partner')
  for (const item of tamperedCases(group, prompt, partner.namespace)) {
    const response = await ctx.client.request(item.path, {
      method: item.method,
      cookie: group.account.cookie,
      body: item.body,
    })
    assertPromptFailure(response, 400, 'INVALID_PROMPT_INPUT', [item.forbidden])
  }
  const query = await ctx.client.request(`${promptsPath(group)}?role=owner`, {
    cookie: group.account.cookie,
  })
  assertPromptFailure(query, 400, 'INVALID_PROMPT_INPUT', ['owner'])
  const badPath = await ctx.client.request(promptPath(group, 'bad%24id'), {
    cookie: group.account.cookie,
  })
  assertPromptFailure(badPath, 400, 'INVALID_PROMPT_INPUT')
  assert.deepEqual(await getPrompt(ctx, group, prompt.id), prompt)
}

export async function verifyPromptIsolation(
  ctx: PermissionContext,
  group: SyntheticGroup,
  seeded: { prompt: PromptEntryView; reference: PromptReferenceView },
): Promise<void> {
  await verifyUnauthenticated(ctx, group)
  await verifyCrossWorkspace(ctx, group, seeded)
  await verifyWorkbenchBoundary(ctx, group)
  await verifyViewerReadOnly(ctx, group, seeded)
  await verifyNamespaceRotation(ctx)
  await verifyTamperedInputs(ctx, group, seeded.prompt)
}
