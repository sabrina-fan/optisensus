import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'

export type ExtensionDescriptorView = {
  kind: string
  name: string
  version: string
  featureId: string
  title: string
  workbenches: string[]
  permissions: string[]
  resourceClass: string
  input: { types: string[]; schema: Record<string, unknown> }
  output: { types: string[]; schema: Record<string, unknown> }
}

export type ExtensionListBody = {
  status: string
  workbench: string
  role: string
  canWrite: boolean
  extensions: ExtensionDescriptorView[]
}

export type ExtensionInvokeBody = {
  status: string
  extension: ExtensionDescriptorView
  output: unknown
  outputRef: { outputId: string }
}

export type ExtensionOutputsBody = {
  status: string
  outputs: { outputId: string }[]
}

export const exampleNames = [
  'media.frame-extract',
  'model.seedance',
  'effect.film-grain',
  'exporter.mp4',
] as const

export function extensionsPath(workspaceId: string, workbench: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/extensions`
}

export function invokePath(workspaceId: string, workbench: string): string {
  return `${extensionsPath(workspaceId, workbench)}/invoke`
}

export function upgradePath(workspaceId: string, workbench: string): string {
  return `${extensionsPath(workspaceId, workbench)}/locks/upgrade`
}

export function outputsPath(workspaceId: string, workbench: string): string {
  return `${extensionsPath(workspaceId, workbench)}/outputs`
}

function withQuery(path: string, query: Record<string, string>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) params.set(key, value)
  const text = params.toString()
  return text.length > 0 ? `${path}?${text}` : path
}

export function discoverExtensions(
  ctx: FlowContext,
  cookie: string | undefined,
  workspaceId: string,
  workbench: string,
  query: Record<string, string> = {},
): Promise<ApiResponse> {
  return ctx.client.request(
    withQuery(extensionsPath(workspaceId, workbench), query),
    cookie === undefined ? {} : { cookie },
  )
}

export function invokeExtension(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
  body: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(invokePath(workspaceId, workbench), { method: 'POST', cookie, body })
}

export function upgradeExtensionLock(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
  body: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(upgradePath(workspaceId, workbench), { method: 'POST', cookie, body })
}

export function listExtensionOutputs(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<ApiResponse> {
  return ctx.client.request(outputsPath(workspaceId, workbench), { cookie })
}

export async function discoverBody(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
  query: Record<string, string> = {},
): Promise<ExtensionListBody> {
  const response = await discoverExtensions(ctx, cookie, workspaceId, workbench, query)
  assert.equal(response.status, 200)
  return response.body as ExtensionListBody
}

export async function invokeBody(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
  body: unknown,
): Promise<ExtensionInvokeBody> {
  const response = await invokeExtension(ctx, cookie, workspaceId, workbench, body)
  assert.equal(response.status, 200)
  return response.body as ExtensionInvokeBody
}

export async function listOutputsBody(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<ExtensionOutputsBody> {
  const response = await listExtensionOutputs(ctx, cookie, workspaceId, workbench)
  assert.equal(response.status, 200)
  return response.body as ExtensionOutputsBody
}

export function namesOf(body: ExtensionListBody): string[] {
  return body.extensions.map((extension) => extension.name)
}

export function versionsOf(body: ExtensionListBody, name: string): string[] {
  return body.extensions.filter((extension) => extension.name === name).map((extension) => extension.version)
}

export function assertDescriptorsExposeMetadataOnly(body: ExtensionListBody): void {
  for (const descriptor of body.extensions) {
    const record = descriptor as unknown as Record<string, unknown>
    assert.equal('execute' in record, false)
    assert.ok(descriptor.featureId.length > 0)
    assert.ok(descriptor.permissions.length > 0)
    assert.ok(descriptor.input.types.length > 0)
    assert.ok(descriptor.output.types.length > 0)
  }
}

export function assertWorkbenchDenied(response: ApiResponse, forbiddenTexts: readonly string[] = []): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text), `响应泄露 ${text}`)
}

export function assertRoleDenied(response: ApiResponse, forbiddenTexts: readonly string[] = []): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' })
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text), `响应泄露 ${text}`)
}

export function assertExtensionFailure(
  response: ApiResponse,
  status: number,
  code: string,
  forbiddenTexts: readonly string[] = [],
): void {
  assert.equal(response.status, status)
  assert.ok(typeof response.body === 'object' && response.body !== null)
  const body = response.body as Record<string, unknown>
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.ok((body.message as string).length > 0)
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text), `响应泄露 ${text}`)
}

export function assertInvalidInput(response: ApiResponse): void {
  assertExtensionFailure(response, 400, 'INVALID_INPUT')
  assert.deepEqual(response.body, { code: 'INVALID_INPUT', message: '请求参数不合法' })
}
