import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  projectForbiddenBody,
  projectsPath,
  type ActiveAccount,
  type PermissionContext,
} from './permissions-http-flow.mts'

export type ProjectIdentity = {
  id: string
  name: string
  version: number
  updatedAt: string
  canWrite: boolean
}

export type SyntheticGroup = {
  account: ActiveAccount
  workspaceId: string
  namespace: string
  workbench: 'ic' | 'cy' | 'jm'
}

export const sameNameProject = '同名创作项目'

const hiddenProjectFields = ['ownerNamespace', 'owner_namespace', 'workspaceId', 'workspace_id']

export function projectForbiddenResponse(
  response: ApiResponse,
  forbiddenTexts: readonly string[] = [],
): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, projectForbiddenBody)
  assert.deepEqual(Object.keys(response.body as object).sort(), ['code', 'message'])
  for (const text of forbiddenTexts) {
    assert.ok(!response.text.includes(text), `拒绝响应不得泄露对象信息 ${text}`)
  }
}

export function assertProjectEchoSafe(response: ApiResponse, namespaces: readonly string[] = []): void {
  const body = response.body as { project?: Record<string, unknown>; projects?: Record<string, unknown>[] }
  const projects = body.projects ?? (body.project ? [body.project] : [])
  assert.ok(projects.length > 0, '响应应包含项目对象')
  for (const field of hiddenProjectFields) {
    assert.ok(!(field in body), `响应不得包含内部字段 ${field}`)
    for (const project of projects) assert.ok(!(field in project), `项目响应不得包含内部字段 ${field}`)
  }
  for (const namespace of namespaces) {
    assert.ok(!response.text.includes(namespace), `响应不得泄露不透明命名空间 ${namespace}`)
  }
  assert.ok(!response.text.includes('ownerNamespace'))
  assert.ok(!response.text.includes('owner_namespace'))
}

export function projectOf(response: ApiResponse, status = 200): ProjectIdentity {
  assert.equal(response.status, status)
  const body = response.body as { status?: string; project?: Record<string, unknown> }
  assert.equal(body.status, 'ok')
  assert.ok(body.project, '响应应包含项目对象')
  const project = body.project
  assert.equal(typeof project.id, 'string')
  assert.ok(String(project.id).startsWith('prj_'))
  assert.equal(typeof project.name, 'string')
  assert.equal(typeof project.version, 'number')
  assert.ok(Number.isInteger(project.version) && Number(project.version) >= 1)
  assert.equal(typeof project.updatedAt, 'string')
  assert.ok(!Number.isNaN(Date.parse(String(project.updatedAt))))
  assert.equal(project.canWrite, true)
  return project as unknown as ProjectIdentity
}

export async function createNamedProject(
  ctx: PermissionContext,
  group: SyntheticGroup,
  name: string,
): Promise<ProjectIdentity> {
  const response = await ctx.client.request(projectsPath(group.workspaceId, group.workbench), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { name },
  })
  const project = projectOf(response, 201)
  assert.equal(project.name, name)
  assert.equal(project.version, 1)
  assertProjectEchoSafe(response, [group.namespace])
  return project
}

export async function createSyntheticGroup(
  ctx: PermissionContext,
  label: string,
  workbench: SyntheticGroup['workbench'],
): Promise<SyntheticGroup> {
  const account = await createActiveAccount(ctx, `sh001-${label}@example.test`, `SH001 ${label}`)
  const workspaceId = await createWorkspace(ctx, `SH-001 ${label} 空间`, account.email)
  const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, workbench)
  assert.match(namespace, /^ns_[a-f0-9]{32}$/u)
  return { account, workspaceId, namespace, workbench }
}

export function assertProjectListed(response: ApiResponse, expected: ProjectIdentity): void {
  assert.equal(response.status, 200)
  const body = response.body as { status: string; projects: Record<string, unknown>[] }
  assert.equal(body.status, 'ok')
  assert.equal(body.projects.length, 1)
  const project = body.projects[0]!
  assert.equal(project.id, expected.id)
  assert.equal(project.name, expected.name)
  assert.equal(project.version, expected.version)
  assert.equal(project.updatedAt, expected.updatedAt)
  assert.equal(project.canWrite, true)
  for (const field of hiddenProjectFields) assert.ok(!(field in project))
}

export function assertGenericForbiddenError(response: ApiResponse): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, projectForbiddenBody)
  assert.deepEqual(Object.keys(response.body as object).sort(), ['code', 'message'])
  for (const field of hiddenProjectFields) {
    assert.ok(!response.text.includes(field), `拒绝响应不得包含字段 ${field}`)
  }
}

export async function expectOldProjectIdDenied(
  ctx: PermissionContext,
  input: {
    cookie: string
    workspaceId: string
    workbench: SyntheticGroup['workbench']
    projectId: string
    forbiddenTexts: readonly string[]
  },
): Promise<void> {
  const listPath = projectsPath(input.workspaceId, input.workbench)
  const foreign = await ctx.client.request(`${listPath}/${input.projectId}`, { cookie: input.cookie })
  const missing = await ctx.client.request(`${listPath}/prj_missing_sh001`, { cookie: input.cookie })
  assertGenericForbiddenError(foreign)
  assert.deepEqual(foreign.body, missing.body)
  assert.equal(foreign.text, missing.text)
  for (const text of input.forbiddenTexts) assert.ok(!foreign.text.includes(text))
  const foreignPatch = await ctx.client.request(`${listPath}/${input.projectId}`, {
    method: 'PATCH',
    cookie: input.cookie,
    body: { name: '越界覆盖' },
  })
  const missingPatch = await ctx.client.request(`${listPath}/prj_missing_sh001`, {
    method: 'PATCH',
    cookie: input.cookie,
    body: { name: '越界覆盖' },
  })
  assertGenericForbiddenError(foreignPatch)
  assert.deepEqual(foreignPatch.body, missingPatch.body)
  assert.equal(foreignPatch.text, missingPatch.text)
  for (const text of input.forbiddenTexts) assert.ok(!foreignPatch.text.includes(text))
}
