import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { createNamedProject, createSyntheticGroup, type ProjectIdentity } from './projects-http-flow.mts'
import {
  bodyAs,
  itemOf,
  jobOf,
  libraryRequest,
  targetOf,
  type ComparisonFileView,
  type LibraryComparisonView,
  type LibraryItemView,
  type LibraryJobView,
  type LibraryTarget,
} from './library-http-client.mts'

export type LibraryFixture = {
  group: SyntheticGroup
  project: ProjectIdentity
  target: LibraryTarget
}

export type LibraryActor = {
  target: LibraryTarget
  cookie: string
}

export type UploadItemInput = {
  bytes: Buffer
  relativePath: string
  category?: string
  purpose?: string
  bookId?: string
  expectedSha256?: string
  hidden?: string
  contentType?: string
  pathHeader?: string
}

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function createLibraryFixture(ctx: PermissionContext, label: string): Promise<LibraryFixture> {
  const group = await createSyntheticGroup(ctx, `lib-${label}`, 'cy')
  const project = await createNamedProject(ctx, group, `CY-002 ${label}`)
  return { group, project, target: targetOf(group, project.id) }
}

export async function createSecondProject(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  name: string,
): Promise<LibraryActor> {
  const project = await createNamedProject(ctx, fixture.group, name)
  return { target: targetOf(fixture.group, project.id), cookie: fixture.group.account.cookie }
}

export function actorOf(fixture: LibraryFixture, cookie?: string): LibraryActor {
  return {
    target: fixture.target,
    cookie: cookie ?? fixture.group.account.cookie,
  }
}

export async function listLibrary(ctx: PermissionContext, actor: LibraryActor): Promise<LibraryItemView[]> {
  const response = await libraryRequest(ctx, actor.target, '/items', { cookie: actor.cookie })
  assert.equal(response.status, 200, `素材列表响应异常: ${response.text}`)
  const body = bodyAs<{ status: string; items: LibraryItemView[] }>(response)
  assert.equal(body.status, 'ok')
  return body.items
}

export async function compareLibrary(
  ctx: PermissionContext,
  actor: LibraryActor,
  files: readonly Record<string, unknown>[],
): Promise<LibraryComparisonView> {
  const response = await libraryRequest(ctx, actor.target, '/selection/compare', {
    method: 'POST',
    cookie: actor.cookie,
    body: { files },
  })
  assert.equal(response.status, 200, `目录比对响应异常: ${response.text}`)
  return bodyAs<{ status: string; comparison: LibraryComparisonView }>(response).comparison
}

export async function uploadLibrary(
  ctx: PermissionContext,
  actor: LibraryActor,
  input: UploadItemInput,
): Promise<ApiResponse> {
  const headers: Record<string, string> = {
    'Content-Type': input.contentType ?? 'application/octet-stream',
    'X-Library-Path': input.pathHeader ?? encodeURIComponent(input.relativePath),
    'X-Library-Category': input.category ?? 'flip',
    'X-Library-Purpose': input.purpose ?? 'footage',
  }
  if (input.bookId !== undefined) headers['X-Library-Book-Id'] = input.bookId
  if (input.expectedSha256 !== undefined) headers['X-Library-Expected-Sha256'] = input.expectedSha256
  if (input.hidden !== undefined) headers['X-Library-Hidden'] = input.hidden
  return libraryRequest(ctx, actor.target, '/items', {
    method: 'POST',
    cookie: actor.cookie,
    rawBody: input.bytes,
    headers,
  })
}

export async function uploadLibraryOk(
  ctx: PermissionContext,
  actor: LibraryActor,
  input: UploadItemInput,
): Promise<LibraryItemView> {
  return itemOf(await uploadLibrary(ctx, actor, input), 201)
}

export async function uploadNewVideo(
  ctx: PermissionContext,
  actor: LibraryActor,
  input: UploadItemInput,
): Promise<LibraryItemView> {
  const response = await uploadLibrary(ctx, actor, {
    expectedSha256: sha256Of(input.bytes),
    ...input,
  })
  return itemOf(response, 201)
}

export async function deleteLibrary(
  ctx: PermissionContext,
  actor: LibraryActor,
  itemId: string,
): Promise<ApiResponse> {
  return libraryRequest(ctx, actor.target, `/items/${itemId}`, {
    method: 'DELETE',
    cookie: actor.cookie,
  })
}

export async function prepareLibrary(
  ctx: PermissionContext,
  actor: LibraryActor,
  body: Record<string, unknown>,
): Promise<ApiResponse> {
  return libraryRequest(ctx, actor.target, '/selection/prepare', {
    method: 'POST',
    cookie: actor.cookie,
    body,
  })
}

export async function prepareLibraryOk(
  ctx: PermissionContext,
  actor: LibraryActor,
  body: Record<string, unknown>,
  expectedStatus = 201,
): Promise<LibraryJobView> {
  return jobOf(await prepareLibrary(ctx, actor, body), expectedStatus)
}

export async function commitLibrary(
  ctx: PermissionContext,
  actor: LibraryActor,
  jobId: string,
): Promise<ApiResponse> {
  return libraryRequest(ctx, actor.target, `/selection/jobs/${jobId}/commit`, {
    method: 'POST',
    cookie: actor.cookie,
    body: {},
  })
}

export async function cancelLibrary(
  ctx: PermissionContext,
  actor: LibraryActor,
  jobId: string,
): Promise<ApiResponse> {
  return libraryRequest(ctx, actor.target, `/selection/jobs/${jobId}/cancel`, {
    method: 'POST',
    cookie: actor.cookie,
    body: {},
  })
}

export async function cancelLibraryOk(
  ctx: PermissionContext,
  actor: LibraryActor,
  jobId: string,
): Promise<LibraryJobView> {
  return jobOf(await cancelLibrary(ctx, actor, jobId), 200)
}

export async function commitLibraryOk(
  ctx: PermissionContext,
  actor: LibraryActor,
  jobId: string,
): Promise<LibraryJobView> {
  return jobOf(await commitLibrary(ctx, actor, jobId), 200)
}

export function fileEntry(
  relativePath: string,
  bytes: Buffer,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { relativePath, size: bytes.length, sha256: sha256Of(bytes), ...extra }
}

export function comparisonFile(comparison: LibraryComparisonView, relativePath: string): ComparisonFileView {
  const entry = comparison.files.find((file) => file.relativePath === relativePath)
  assert.ok(entry, `比对结果应包含 ${relativePath}`)
  return entry
}

export function failureCodeOf(response: ApiResponse): string {
  const body = response.body as { code?: string }
  return body?.code ?? ''
}

export function assertFailure(
  response: ApiResponse,
  expected: { status: number; code: string; forbiddenTexts?: readonly string[] },
): void {
  assert.equal(response.status, expected.status, `失败状态不符: ${response.text}`)
  assert.equal(failureCodeOf(response), expected.code, `失败错误码不符: ${response.text}`)
  for (const text of expected.forbiddenTexts ?? []) {
    assert.ok(!response.text.includes(text), `失败响应不得泄露 ${text}`)
  }
}
