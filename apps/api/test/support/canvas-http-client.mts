import assert from 'node:assert/strict'
import type { CanvasDocument, CanvasExportPackage } from '../../src/canvas/index.ts'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type CanvasSummaryView = {
  id: string
  name: string
  version: number
  status: 'active' | 'deleted'
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type CanvasProjectView = CanvasSummaryView & { document: CanvasDocument }

const hiddenFields = [
  'ownerNamespace',
  'owner_namespace',
  'workspaceId',
  'workspace_id',
  'workbench',
  'createdByUserId',
  'created_by_user_id',
]

export function canvasesPath(group: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/canvases`
}

export function canvasPath(
  group: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>,
  canvasId: string,
): string {
  return `${canvasesPath(group)}/${canvasId}`
}

export function assertCanvasFailure(
  response: ApiResponse,
  status: number,
  code: string,
  forbiddenTexts: readonly string[] = [],
): void {
  assert.equal(response.status, status)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text))
}

export function assertCanvasNoLeak(response: ApiResponse, secrets: readonly string[] = []): void {
  for (const field of hiddenFields) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const secret of secrets) {
    assert.ok(!response.text.includes(secret), `响应不得泄露 ${secret}`)
  }
}

function timestampField(value: unknown, label: string): string {
  assert.equal(typeof value, 'string', `${label} 应为时间字符串`)
  assert.ok(!Number.isNaN(Date.parse(String(value))), `${label} 应为有效时间`)
  return value as string
}

function summaryFrom(value: Record<string, unknown>): CanvasSummaryView {
  assert.equal(typeof value.id, 'string')
  assert.ok(String(value.id).startsWith('prj_'))
  assert.equal(typeof value.name, 'string')
  assert.equal(typeof value.version, 'number')
  assert.ok(Number.isInteger(value.version) && Number(value.version) >= 1)
  assert.ok(value.status === 'active' || value.status === 'deleted')
  const createdAt = timestampField(value.createdAt, 'createdAt')
  const updatedAt = timestampField(value.updatedAt, 'updatedAt')
  const deletedAt = value.deletedAt === null ? null : timestampField(value.deletedAt, 'deletedAt')
  return {
    id: String(value.id),
    name: String(value.name),
    version: Number(value.version),
    status: value.status,
    createdAt,
    updatedAt,
    deletedAt,
  }
}

function documentFrom(value: unknown): CanvasDocument {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value))
  const document = value as CanvasDocument
  assert.ok(Array.isArray(document.nodes))
  assert.ok(Array.isArray(document.edges))
  assert.ok(Array.isArray(document.media))
  return document
}

function canvasRecord(response: ApiResponse, status: number): Record<string, unknown> {
  assert.equal(response.status, status)
  const body = response.body as { status?: string; canvas?: Record<string, unknown> }
  assert.equal(body.status, 'ok')
  assert.ok(body.canvas)
  assertCanvasNoLeak(response)
  return body.canvas
}

export function canvasOf(response: ApiResponse, status = 200): CanvasProjectView {
  const record = canvasRecord(response, status)
  return { ...summaryFrom(record), document: documentFrom(record.document) }
}

export function canvasSummaryOf(response: ApiResponse, status = 200): CanvasSummaryView {
  return summaryFrom(canvasRecord(response, status))
}

export function canvasesOf(response: ApiResponse, status = 200): CanvasProjectView[] {
  assert.equal(response.status, status)
  const body = response.body as { status?: string; canvases?: Record<string, unknown>[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.canvases))
  assertCanvasNoLeak(response)
  return body.canvases.map((item) => ({ ...summaryFrom(item), document: documentFrom(item.document) }))
}

export function summariesOf(response: ApiResponse): CanvasSummaryView[] {
  assert.equal(response.status, 200)
  const body = response.body as { status?: string; canvases?: Record<string, unknown>[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.canvases))
  assertCanvasNoLeak(response)
  return body.canvases.map(summaryFrom)
}

export async function listCanvases(
  ctx: PermissionContext,
  group: SyntheticGroup,
  options: { includeDeleted?: boolean } = {},
): Promise<CanvasSummaryView[]> {
  const query = options.includeDeleted ? '?includeDeleted=true' : ''
  const response = await ctx.client.request(`${canvasesPath(group)}${query}`, {
    cookie: group.account.cookie,
  })
  return summariesOf(response)
}

export async function createCanvas(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { name: string; document?: unknown },
): Promise<CanvasProjectView> {
  const response = await ctx.client.request(canvasesPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: input,
  })
  return canvasOf(response, 201)
}

export async function openCanvas(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvasId: string,
): Promise<CanvasProjectView> {
  const response = await ctx.client.request(canvasPath(group, canvasId), {
    cookie: group.account.cookie,
  })
  return canvasOf(response)
}

export async function renameCanvas(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { canvasId: string; expectedVersion: number; name: string },
): Promise<CanvasProjectView> {
  const response = await ctx.client.request(canvasPath(group, input.canvasId), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: input.expectedVersion, name: input.name },
  })
  return canvasOf(response)
}

export async function saveCanvasDocument(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { canvasId: string; expectedVersion: number; document: unknown },
): Promise<CanvasProjectView> {
  const response = await ctx.client.request(`${canvasPath(group, input.canvasId)}/document`, {
    method: 'PUT',
    cookie: group.account.cookie,
    body: { expectedVersion: input.expectedVersion, document: input.document },
  })
  return canvasOf(response)
}

export async function copyCanvas(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { canvasId: string; expectedVersion: number; name: string },
): Promise<CanvasProjectView> {
  const response = await ctx.client.request(`${canvasPath(group, input.canvasId)}/copy`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { expectedVersion: input.expectedVersion, name: input.name },
  })
  return canvasOf(response, 201)
}

export async function deleteCanvas(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { canvasId: string; expectedVersion: number },
): Promise<CanvasSummaryView> {
  const response = await ctx.client.request(canvasPath(group, input.canvasId), {
    method: 'DELETE',
    cookie: group.account.cookie,
    body: { expectedVersion: input.expectedVersion },
  })
  return canvasSummaryOf(response)
}

export async function importCanvasPackage(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { package: unknown; mediaDigests?: Readonly<Record<string, string>> },
): Promise<CanvasProjectView[]> {
  const response = await ctx.client.request(`${canvasesPath(group)}/import`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: input,
  })
  return canvasesOf(response, 201)
}

export async function exportCanvasPackage(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { projectIds?: readonly string[]; exportedAt?: string } = {},
): Promise<CanvasExportPackage> {
  const response = await ctx.client.request(`${canvasesPath(group)}/export`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: input,
  })
  assert.equal(response.status, 200)
  const body = response.body as { status?: string; package?: CanvasExportPackage }
  assert.equal(body.status, 'ok')
  assert.ok(body.package)
  assertCanvasNoLeak(response)
  return body.package
}
