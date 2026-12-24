import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type TemplateKind = 'workflow' | 'editing-style' | 'narration'

export type TemplateVersionView = {
  templateId: string
  version: number
  name: string
  kind: TemplateKind
  workbench: SyntheticGroup['workbench']
  snapshot: unknown
  snapshotHash: string
}

export type TemplateSummaryView = {
  templateId: string
  name: string
  kind: TemplateKind
  workbench: SyntheticGroup['workbench']
  latestVersion: number
  status: 'active' | 'retired'
}

const hiddenFields = [
  'ownerNamespace',
  'owner_namespace',
  'workspaceId',
  'workspace_id',
  'createdByUserId',
  'created_by_user_id',
]

export function templatesPath(group: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/templates`
}

export function assertTemplateFailure(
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

export function assertNoTemplateLeak(response: ApiResponse, secrets: readonly string[] = []): void {
  for (const field of hiddenFields) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const secret of secrets) {
    assert.ok(!response.text.includes(secret), `响应不得泄露 ${secret}`)
  }
}

export function templateOf(response: ApiResponse, expectedStatus = 200): TemplateVersionView {
  assert.equal(response.status, expectedStatus)
  const body = response.body as { status?: string; template?: Record<string, unknown> }
  assert.equal(body.status, 'ok')
  assert.ok(body.template)
  const template = body.template
  assert.match(String(template.templateId), /^tpl_[a-f0-9-]{36}$/u)
  assert.equal(typeof template.version, 'number')
  assert.ok(Number.isInteger(template.version) && Number(template.version) >= 1)
  assert.equal(typeof template.name, 'string')
  assert.equal(typeof template.snapshotHash, 'string')
  assert.match(String(template.snapshotHash), /^[a-f0-9]{64}$/u)
  assertNoTemplateLeak(response)
  return template as unknown as TemplateVersionView
}

export function templateSummaryOf(response: ApiResponse): TemplateSummaryView[] {
  assert.equal(response.status, 200)
  const body = response.body as { status?: string; templates?: TemplateSummaryView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.templates))
  assertNoTemplateLeak(response)
  return body.templates
}

export async function createTemplateRecord(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { kind: TemplateKind; name: string; snapshot: unknown },
): Promise<TemplateVersionView> {
  const response = await ctx.client.request(templatesPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: input,
  })
  return templateOf(response, 201)
}

export async function readTemplateRecord(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { templateId: string; kind: TemplateKind; version: number; purpose?: string },
): Promise<TemplateVersionView> {
  const query = new URLSearchParams({
    kind: input.kind,
    version: String(input.version),
    ...(input.purpose ? { purpose: input.purpose } : {}),
  })
  const response = await ctx.client.request(
    `${templatesPath(group)}/${input.templateId}?${query.toString()}`,
    { cookie: group.account.cookie },
  )
  return templateOf(response)
}

export async function updateTemplateRecord(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { templateId: string; kind: TemplateKind; expectedVersion: number; snapshot: unknown },
): Promise<TemplateVersionView> {
  const response = await ctx.client.request(`${templatesPath(group)}/${input.templateId}`, {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: {
      kind: input.kind,
      expectedVersion: input.expectedVersion,
      snapshot: input.snapshot,
    },
  })
  return templateOf(response)
}

export async function copyTemplateRecord(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { templateId: string; kind: TemplateKind; sourceVersion: number; name: string },
): Promise<TemplateVersionView> {
  const response = await ctx.client.request(`${templatesPath(group)}/${input.templateId}/copy`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: {
      kind: input.kind,
      sourceVersion: input.sourceVersion,
      name: input.name,
    },
  })
  return templateOf(response, 201)
}

export async function retireTemplateRecord(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { templateId: string; kind: TemplateKind; expectedVersion: number },
): Promise<TemplateSummaryView> {
  const response = await ctx.client.request(`${templatesPath(group)}/${input.templateId}/retire`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { kind: input.kind, expectedVersion: input.expectedVersion },
  })
  assert.equal(response.status, 200)
  const body = response.body as { status?: string; template?: TemplateSummaryView }
  assert.equal(body.status, 'ok')
  assert.ok(body.template)
  assertNoTemplateLeak(response)
  return body.template
}

export async function listTemplates(
  ctx: PermissionContext,
  group: SyntheticGroup,
  options: { kind: TemplateKind; includeRetired?: boolean },
): Promise<TemplateSummaryView[]> {
  const query = new URLSearchParams({
    kind: options.kind,
    ...(options.includeRetired ? { includeRetired: 'true' } : {}),
  })
  const response = await ctx.client.request(`${templatesPath(group)}?${query.toString()}`, {
    cookie: group.account.cookie,
  })
  return templateSummaryOf(response)
}
