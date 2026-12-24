import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type {
  GalleryClipView,
  GalleryEntryView,
  GalleryTaskSummary,
  GalleryTaskView,
  GalleryTemplateView,
} from './gallery-http-types.mts'

const hiddenFields = [
  'ownerNamespace',
  'owner_namespace',
  'workspaceId',
  'workspace_id',
  'createdByUserId',
  'created_by_user_id',
]

export function galleryPath(target: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>): string {
  return `/v1/workbench/workspaces/${target.workspaceId}/workbenches/${target.workbench}/gallery`
}

export function galleryProjectPath(
  target: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>,
  projectId: string,
): string {
  return `${galleryPath(target)}/projects/${projectId}`
}

export function assertNoGalleryLeak(response: ApiResponse, secrets: readonly string[] = []): void {
  for (const field of hiddenFields) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const secret of secrets) {
    assert.ok(!response.text.includes(secret), `响应不得泄露 ${secret}`)
  }
}

export function assertGalleryFailure(
  response: ApiResponse,
  status: number,
  code: string,
  forbiddenTexts: readonly string[] = [],
): void {
  assert.equal(response.status, status, `响应状态异常: ${response.text}`)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text), `拒绝响应不得泄露 ${text}`)
}

function objectBody<T>(response: ApiResponse, status: number): T {
  assert.equal(response.status, status, `响应异常: ${response.text}`)
  const body = response.body as { status?: unknown }
  assert.equal(body.status, 'ok')
  return body as T
}

export async function createEntry(
  ctx: PermissionContext,
  group: SyntheticGroup,
  body: Record<string, unknown>,
): Promise<GalleryEntryView> {
  const response = await ctx.client.request(`${galleryPath(group)}/entries`, {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
  const parsed = objectBody<{ entry: GalleryEntryView }>(response, 201)
  assertNoGalleryLeak(response)
  return parsed.entry
}

export async function postEntryRaw(
  ctx: PermissionContext,
  group: SyntheticGroup,
  body: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryPath(group)}/entries`, {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
}

export async function listEntries(
  ctx: PermissionContext,
  group: SyntheticGroup,
  query: Record<string, string> = {},
  cookie = group.account.cookie,
): Promise<GalleryEntryView[]> {
  const search = new URLSearchParams(query).toString()
  const suffix = search.length > 0 ? `?${search}` : ''
  const response = await ctx.client.request(`${galleryPath(group)}/entries${suffix}`, { cookie })
  const parsed = objectBody<{ entries: GalleryEntryView[] }>(response, 200)
  assertNoGalleryLeak(response)
  return parsed.entries
}

export async function readEntry(
  ctx: PermissionContext,
  group: SyntheticGroup,
  entryId: string,
  cookie = group.account.cookie,
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryPath(group)}/entries/${encodeURIComponent(entryId)}`, { cookie })
}

export async function entryMedia(
  ctx: PermissionContext,
  group: SyntheticGroup,
  entryId: string,
  field: string,
  cookie = group.account.cookie,
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryPath(group)}/entries/${encodeURIComponent(entryId)}/media/${field}`, {
    cookie,
  })
}

export async function createTemplate(
  ctx: PermissionContext,
  group: SyntheticGroup,
  body: unknown,
): Promise<GalleryTemplateView> {
  const response = await ctx.client.request(`${galleryPath(group)}/templates`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: body as Record<string, unknown>,
  })
  const parsed = objectBody<{ template: GalleryTemplateView }>(response, 201)
  assertNoGalleryLeak(response)
  return parsed.template
}

export async function listTemplates(
  ctx: PermissionContext,
  group: SyntheticGroup,
  includeRetired = false,
  cookie = group.account.cookie,
): Promise<GalleryTemplateView[]> {
  const query = includeRetired ? '?includeRetired=true' : ''
  const response = await ctx.client.request(`${galleryPath(group)}/templates${query}`, { cookie })
  const parsed = objectBody<{ templates: GalleryTemplateView[] }>(response, 200)
  assertNoGalleryLeak(response)
  return parsed.templates
}

export async function readTemplate(
  ctx: PermissionContext,
  group: SyntheticGroup,
  templateId: string,
  query: Record<string, string> = {},
  cookie = group.account.cookie,
): Promise<ApiResponse> {
  const search = new URLSearchParams(query).toString()
  const suffix = search.length > 0 ? `?${search}` : ''
  return ctx.client.request(`${galleryPath(group)}/templates/${templateId}${suffix}`, { cookie })
}

export async function readTemplateOk(
  ctx: PermissionContext,
  group: SyntheticGroup,
  templateId: string,
  query: Record<string, string> = {},
): Promise<GalleryTemplateView> {
  const response = await readTemplate(ctx, group, templateId, query)
  const parsed = objectBody<{ template: GalleryTemplateView }>(response, 200)
  assertNoGalleryLeak(response)
  return parsed.template
}

export async function updateTemplate(
  ctx: PermissionContext,
  group: SyntheticGroup,
  templateId: string,
  body: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryPath(group)}/templates/${templateId}/update`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: body as Record<string, unknown>,
  })
}

export async function retireTemplate(
  ctx: PermissionContext,
  group: SyntheticGroup,
  templateId: string,
  expectedVersion: number,
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryPath(group)}/templates/${templateId}/retire`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { expectedVersion },
  })
}

export async function createClip(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  body: Record<string, unknown>,
): Promise<GalleryClipView> {
  const response = await ctx.client.request(`${galleryProjectPath(group, projectId)}/history-clips`, {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
  const parsed = objectBody<{ clip: GalleryClipView }>(response, 201)
  assertNoGalleryLeak(response)
  return parsed.clip
}

export async function listClips(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  cookie = group.account.cookie,
): Promise<GalleryClipView[]> {
  const response = await ctx.client.request(`${galleryProjectPath(group, projectId)}/history-clips`, {
    cookie,
  })
  const parsed = objectBody<{ clips: GalleryClipView[] }>(response, 200)
  assertNoGalleryLeak(response)
  return parsed.clips
}

export async function clipAction(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  clipId: string,
  action: 'delete' | 'restore',
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryProjectPath(group, projectId)}/history-clips/${clipId}/${action}`, {
    method: 'POST',
    cookie: group.account.cookie,
  })
}

export async function createTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  body: unknown,
): Promise<GalleryTaskView> {
  const response = await ctx.client.request(`${galleryProjectPath(group, projectId)}/tasks`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: body as Record<string, unknown>,
  })
  const parsed = objectBody<{ task: GalleryTaskView }>(response, 201)
  assertNoGalleryLeak(response)
  return parsed.task
}

export async function postTaskRaw(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  body: unknown,
  cookie = group.account.cookie,
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryProjectPath(group, projectId)}/tasks`, {
    method: 'POST',
    cookie,
    body: body as Record<string, unknown>,
  })
}

export async function listTasks(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  cookie = group.account.cookie,
): Promise<GalleryTaskSummary[]> {
  const response = await ctx.client.request(`${galleryProjectPath(group, projectId)}/tasks`, {
    cookie,
  })
  const parsed = objectBody<{ tasks: GalleryTaskSummary[] }>(response, 200)
  assertNoGalleryLeak(response)
  return parsed.tasks
}

export async function readTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  cookie = group.account.cookie,
): Promise<ApiResponse> {
  return ctx.client.request(`${galleryProjectPath(group, projectId)}/tasks/${taskId}`, { cookie })
}

export async function readTaskOk(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
): Promise<GalleryTaskView> {
  const response = await readTask(ctx, group, projectId, taskId)
  const parsed = objectBody<{ task: GalleryTaskView }>(response, 200)
  assertNoGalleryLeak(response)
  return parsed.task
}
