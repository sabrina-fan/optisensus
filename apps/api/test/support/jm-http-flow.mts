import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { putPart, sha256Hex, splitParts } from './assets-http-flow.mts'
import type {
  JmAuthorizationInput,
  JmLibraryList,
  JmLibraryTrashView,
  JmLibraryView,
  JmReadGrantView,
  JmTaskView,
  JmUploadRecordView,
  JmUploadView,
  UploadMediaInput,
} from './jm-http-types.mts'

export function jmLibraryPath(group: SyntheticGroup): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/jm/library`
}

export function jmTaskPath(group: SyntheticGroup, projectId: string): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/jm/tasks`
}

export function defaultAuthorization(overrides: Partial<JmAuthorizationInput> = {}): JmAuthorizationInput {
  return { allowedProjects: 'all', externalTransmission: true, validUntil: null, ...overrides }
}

export function libraryBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { purpose: 'narration', authorization: defaultAuthorization(), ...overrides }
}

export function taskBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '合成任务',
    kind: 'narration',
    script: '合成口播文案',
    speed: 1,
    budget: 100,
    ...overrides,
  }
}

const hiddenJmFields = [
  'ownerNamespace',
  'owner_namespace',
  'objectKey',
  'object_key',
  'storageKey',
  'storage_key',
  'bucketRoot',
  'signingSecret',
  'serviceJwt',
  'Authorization',
  'Bearer ',
]

export function assertJmSafe(
  response: ApiResponse,
  group: SyntheticGroup,
  extra: readonly string[] = [],
): void {
  for (const field of hiddenJmFields) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const text of [group.namespace, group.workspaceId, group.account.userId, ...extra]) {
    assert.ok(!response.text.includes(text), `响应不得泄露 ${text}`)
  }
  assert.ok(!/final\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含内部对象路径')
  assert.ok(!/parts\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含分片对象路径')
  assert.ok(!/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/u.test(response.text), '响应不得回显服务令牌')
}

export async function jmSend(
  ctx: PermissionContext,
  group: SyntheticGroup,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<ApiResponse> {
  const response = await ctx.client.request(path, {
    method,
    cookie: group.account.cookie,
    ...(body === undefined ? {} : { body }),
  })
  assertJmSafe(response, group)
  return response
}

export async function sendCreateLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', jmLibraryPath(group), body)
}

export async function createLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  body: Record<string, unknown> = libraryBody(),
): Promise<JmLibraryView> {
  return libraryOf(await sendCreateLibrary(ctx, group, body), 201)
}

export async function listLibraries(ctx: PermissionContext, group: SyntheticGroup): Promise<ApiResponse> {
  return jmSend(ctx, group, 'GET', jmLibraryPath(group))
}

export async function listTrash(ctx: PermissionContext, group: SyntheticGroup): Promise<ApiResponse> {
  return jmSend(ctx, group, 'GET', `${jmLibraryPath(group)}/trash`)
}

export async function getLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'GET', `${jmLibraryPath(group)}/${libraryId}`)
}

export async function renameLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/${libraryId}/rename`, body)
}

export async function deleteLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/${libraryId}/delete`, body)
}

export async function restoreLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  body: unknown = {},
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/${libraryId}/restore`, body)
}

export async function setDefaultLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/default`, body)
}

export async function startUpload(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/${libraryId}/uploads`, body)
}

export async function renewUpload(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  uploadId: string,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/${libraryId}/uploads/${uploadId}/grant`, {})
}

export async function completeUpload(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  uploadId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/${libraryId}/uploads/${uploadId}/complete`, body)
}

export async function issueLibraryGrant(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  role: string,
  body: unknown = {},
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmLibraryPath(group)}/${libraryId}/media/${role}/read-grants`, body)
}

export async function createTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity | string,
  body: unknown,
): Promise<ApiResponse> {
  const projectId = typeof project === 'string' ? project : project.id
  return jmSend(ctx, group, 'POST', jmTaskPath(group, projectId), body)
}

export async function getTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity | string,
  taskId: string,
): Promise<ApiResponse> {
  const projectId = typeof project === 'string' ? project : project.id
  return jmSend(ctx, group, 'GET', `${jmTaskPath(group, projectId)}/${taskId}`)
}

export async function applyLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  project: ProjectIdentity | string,
  taskId: string,
  body: unknown,
): Promise<ApiResponse> {
  const projectId = typeof project === 'string' ? project : project.id
  return jmSend(ctx, group, 'POST', `${jmTaskPath(group, projectId)}/${taskId}/apply-library`, body)
}

export type TaskMediaTarget = {
  project: ProjectIdentity | string
  taskId: string
  role: string
}

export async function issueTaskGrant(
  ctx: PermissionContext,
  group: SyntheticGroup,
  target: TaskMediaTarget,
  body: unknown = {},
): Promise<ApiResponse> {
  const projectId = typeof target.project === 'string' ? target.project : target.project.id
  return jmSend(
    ctx,
    group,
    'POST',
    `${jmTaskPath(group, projectId)}/${target.taskId}/media/${target.role}/read-grants`,
    body,
  )
}

export function libraryOf(response: ApiResponse, status = 200): JmLibraryView {
  assert.equal(response.status, status, `素材库响应异常: ${response.text}`)
  const body = response.body as { status?: string; library?: JmLibraryView }
  assert.equal(body.status, 'ok')
  assert.ok(body.library, '响应应包含 library')
  return body.library
}

export function listOf(response: ApiResponse, status = 200): JmLibraryList {
  assert.equal(response.status, status, `素材列表响应异常: ${response.text}`)
  const body = response.body as { status?: string } & Partial<JmLibraryList>
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.libraries))
  assert.ok(body.defaultLibraryId === null || typeof body.defaultLibraryId === 'string')
  return { defaultLibraryId: body.defaultLibraryId, libraries: body.libraries }
}

export function trashOf(response: ApiResponse, status = 200): JmLibraryTrashView[] {
  assert.equal(response.status, status, `回收站响应异常: ${response.text}`)
  const body = response.body as { status?: string; libraries?: JmLibraryTrashView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.libraries))
  return body.libraries
}

export function uploadOf(response: ApiResponse, status = 201): JmUploadView {
  assert.equal(response.status, status, `上传会话响应异常: ${response.text}`)
  const body = response.body as { status?: string; upload?: JmUploadView }
  assert.equal(body.status, 'ok')
  assert.ok(body.upload, '响应应包含 upload')
  return body.upload
}

export function completedOf(
  response: ApiResponse,
  status = 201,
): { library: JmLibraryView; upload: JmUploadRecordView } {
  assert.equal(response.status, status, `完成上传响应异常: ${response.text}`)
  const body = response.body as {
    status?: string
    library?: JmLibraryView
    upload?: JmUploadRecordView
  }
  assert.equal(body.status, 'ok')
  assert.ok(body.library)
  assert.ok(body.upload)
  return { library: body.library, upload: body.upload }
}

export function taskOf(response: ApiResponse, status = 201): JmTaskView {
  assert.equal(response.status, status, `任务响应异常: ${response.text}`)
  const body = response.body as { status?: string; task?: JmTaskView }
  assert.equal(body.status, 'ok')
  assert.ok(body.task, '响应应包含 task')
  return body.task
}

export function grantOf(response: ApiResponse, status = 200): JmReadGrantView {
  assert.equal(response.status, status, `读取授权响应异常: ${response.text}`)
  const body = response.body as { status?: string; grant?: JmReadGrantView }
  assert.equal(body.status, 'ok')
  assert.ok(body.grant, '响应应包含 grant')
  return body.grant
}

export function assertJmError(
  response: ApiResponse,
  group: SyntheticGroup,
  status: number,
  code: string,
): void {
  assertJmSafe(response, group)
  assert.equal(response.status, status, `错误响应状态不符: ${response.text}`)
  const body = response.body as Record<string, unknown>
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.ok(String(body.message).length > 0)
}

export async function putUploadParts(upload: JmUploadView, bytes: Buffer): Promise<void> {
  const grant = upload.uploadGrant
  assert.ok(grant, '上传会话缺少 uploadGrant')
  assert.equal(grant.method, 'PUT')
  const parts = splitParts(bytes, upload.partSizeBytes)
  assert.equal(parts.length, upload.partCount)
  for (const [index, part] of parts.entries()) {
    const uploaded = await putPart(grant.url, index + 1, part, upload.contentType)
    assert.equal(uploaded.status, 200, `分片 ${index + 1} 上传失败: ${uploaded.text}`)
  }
}

export async function uploadMedia(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  input: UploadMediaInput,
): Promise<{ ticket: JmUploadView; record: JmUploadRecordView; library: JmLibraryView }> {
  const started = await startUpload(ctx, group, libraryId, {
    role: input.role,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.bytes.length,
  })
  const ticket = uploadOf(started, 201)
  await putUploadParts(ticket, input.bytes)
  const completed = await completeUpload(ctx, group, libraryId, ticket.uploadId, {
    sha256: sha256Hex(input.bytes),
  })
  const outcome = completedOf(completed, 201)
  return { ticket, record: outcome.upload, library: outcome.library }
}

export function personBytes(seed: number, length = 20): Buffer {
  return Buffer.from(`synthetic-jm-person-${seed}-${'p'.repeat(length)}`, 'utf8')
}

export function voiceBytes(seed: number, length = 16): Buffer {
  return Buffer.from(`synthetic-jm-voice-${seed}-${'v'.repeat(length)}`, 'utf8')
}

export async function fetchGrant(
  grant: JmReadGrantView,
  range?: string,
): Promise<{ status: number; bytes: Buffer; headers: Headers }> {
  assert.equal(grant.method, 'GET')
  assert.ok(grant.url.length > 0)
  const response = await fetch(grant.url, {
    method: 'GET',
    headers: range === undefined ? {} : { Range: range },
  })
  const bytes = Buffer.from(await response.arrayBuffer())
  return { status: response.status, bytes, headers: response.headers }
}
