import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type LibraryTarget = {
  workspaceId: string
  workbench: string
  projectId: string
}

export type LibraryItemView = {
  id: string
  relativePath: string
  fileName: string
  kind: string
  category: string
  categoryLabel: string
  purpose: string
  purposeLabel: string
  bookId: string | null
  size: number
  sha256: string
  contentType: string
  durationMs: number | null
  width: number | null
  height: number | null
  corrupt: boolean
  createdAt: string
  updatedAt: string
}

export type LibraryShotView = {
  scene: number
  itemId: string
  category: string
  tag: string
  label: string
  startSeconds: number
  durationFrames: number
  intro: boolean
}

export type LibraryJobView = {
  id: string
  bookId: string
  batchId: string
  status: string
  shots: LibraryShotView[]
  leaseExpiresAt: string
  createdAt: string
  updatedAt: string
  committedAt: string | null
  cancelledAt: string | null
}

export type ComparisonFileView = {
  relativePath: string
  change: 'added' | 'changed' | 'unchanged' | 'removed'
  uploadRequired: boolean
  kind: string | null
  contentType: string | null
  local: { size: number; sha256: string } | null
  remote: {
    id: string
    category: string
    purpose: string
    bookId: string | null
    size: number
    sha256: string
    corrupt: boolean
  } | null
}

export type LibraryComparisonView = {
  counts: { added: number; changed: number; unchanged: number; removed: number; ignored: number }
  files: ComparisonFileView[]
  ignored: { relativePath: string; reason: string }[]
}

export function libraryPath(target: LibraryTarget, suffix = ''): string {
  return `/v1/workbench/workspaces/${target.workspaceId}/workbenches/${target.workbench}/projects/${target.projectId}/library${suffix}`
}

export function targetOf(group: SyntheticGroup, projectId: string): LibraryTarget {
  return { workspaceId: group.workspaceId, workbench: group.workbench, projectId }
}

export function encodeLibraryPath(path: string): string {
  return encodeURIComponent(path)
}

export async function libraryRequest(
  ctx: PermissionContext,
  target: LibraryTarget,
  suffix: string,
  options: {
    method?: string
    body?: unknown
    rawBody?: Uint8Array
    headers?: Record<string, string>
    cookie?: string
  } = {},
): Promise<ApiResponse> {
  return ctx.client.request(libraryPath(target, suffix), {
    method: options.method ?? 'GET',
    ...(options.body === undefined ? {} : { body: options.body }),
    ...(options.rawBody === undefined ? {} : { rawBody: options.rawBody }),
    ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
    headers: options.headers ?? {},
  })
}

export function bodyAs<T>(response: ApiResponse): T {
  return response.body as T
}

export function itemsOf(response: ApiResponse, expectedStatus = 200): LibraryItemView[] {
  assert.equal(response.status, expectedStatus, `素材列表响应异常: ${response.text}`)
  const body = bodyAs<{ status: string; items: LibraryItemView[] }>(response)
  assert.equal(body.status, 'ok')
  return body.items
}

export function itemOf(response: ApiResponse, expectedStatus: number): LibraryItemView {
  assert.equal(response.status, expectedStatus, `素材响应异常: ${response.text}`)
  const body = bodyAs<{ status: string; item: LibraryItemView }>(response)
  assert.equal(body.status, 'ok')
  return body.item
}

export function jobOf(response: ApiResponse, expectedStatus: number): LibraryJobView {
  assert.equal(response.status, expectedStatus, `选镜响应异常: ${response.text}`)
  const body = bodyAs<{ status: string; job: LibraryJobView }>(response)
  assert.equal(body.status, 'ok')
  assert.ok(body.job, '响应应包含 job')
  return body.job
}

export function failureCode(response: ApiResponse): string {
  const body = response.body as { code?: string }
  return body?.code ?? ''
}
