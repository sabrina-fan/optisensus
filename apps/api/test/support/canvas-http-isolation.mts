import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  type ActiveAccount,
} from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertCanvasFailure,
  assertCanvasNoLeak,
  canvasPath,
  canvasesPath,
  createCanvas,
  exportCanvasPackage,
  listCanvases,
  openCanvas,
  type CanvasProjectView,
} from './canvas-http-client.mts'
import { canvasFixtureDocument, canvasLegacyPackage, canvasMediaDigests } from './canvas-http-fixture.mts'

type WorkspaceFixture = { account: ActiveAccount; workspaceId: string }

async function createWorkspaceFixture(ctx: PermissionContext, label: string): Promise<WorkspaceFixture> {
  const account = await createActiveAccount(ctx, `ic001-${label}@example.test`, `IC001 ${label}`)
  const workspaceId = await createWorkspace(ctx, `IC-001 ${label} 空间`, account.email)
  return { account, workspaceId }
}

async function createTwoSpaceSwitcher(
  ctx: PermissionContext,
  label: string,
): Promise<{ fixture: WorkspaceFixture; groups: [SyntheticGroup, SyntheticGroup] }> {
  const fixture = await createWorkspaceFixture(ctx, label)
  const workspaceB = await createWorkspace(ctx, `IC-001 ${label} 空间乙`, fixture.account.email)
  const namespaceA = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, 'ic')
  const namespaceB = await grantEntitlement(ctx, fixture.account.cookie, workspaceB, 'ic')
  assert.notEqual(namespaceA, namespaceB)
  return {
    fixture,
    groups: [
      {
        account: fixture.account,
        workspaceId: fixture.workspaceId,
        namespace: namespaceA,
        workbench: 'ic',
      },
      { account: fixture.account, workspaceId: workspaceB, namespace: namespaceB, workbench: 'ic' },
    ],
  }
}

async function requestWithBody(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvasId: string,
  method: string,
  body: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(canvasPath(group, canvasId), {
    method,
    cookie: group.account.cookie,
    body,
  })
}

async function verifyCrossScopeReads(
  ctx: PermissionContext,
  target: SyntheticGroup,
  canvas: CanvasProjectView,
  missing: ApiResponse,
  forbidden: readonly string[],
): Promise<void> {
  const requests = [
    ctx.client.request(canvasPath(target, canvas.id), { cookie: target.account.cookie }),
    requestWithBody(ctx, target, canvas.id, 'PATCH', {
      expectedVersion: canvas.version,
      name: '越界改名',
    }),
    ctx.client.request(`${canvasPath(target, canvas.id)}/document`, {
      method: 'PUT',
      cookie: target.account.cookie,
      body: { expectedVersion: canvas.version, document: canvasFixtureDocument() },
    }),
    ctx.client.request(`${canvasPath(target, canvas.id)}/copy`, {
      method: 'POST',
      cookie: target.account.cookie,
      body: { expectedVersion: canvas.version, name: '越界副本' },
    }),
    requestWithBody(ctx, target, canvas.id, 'DELETE', { expectedVersion: canvas.version }),
    ctx.client.request(`${canvasesPath(target)}/export`, {
      method: 'POST',
      cookie: target.account.cookie,
      body: { projectIds: [canvas.id] },
    }),
  ]
  for (const response of await Promise.all(requests)) {
    assertCanvasFailure(response, 404, 'CANVAS_PROJECT_NOT_FOUND', forbidden)
    assert.deepEqual(response.body, missing.body)
    assert.equal(response.text, missing.text)
  }
}

export async function verifyCrossWorkspaceDenial(ctx: PermissionContext): Promise<void> {
  const { fixture, groups } = await createTwoSpaceSwitcher(ctx, 'switch')
  const [spaceA, spaceB] = groups
  const canvasA = await createCanvas(ctx, spaceA, {
    name: '跨空间同名画布',
    document: canvasFixtureDocument(),
  })
  const canvasB = await createCanvas(ctx, spaceB, {
    name: '跨空间同名画布',
    document: canvasFixtureDocument(),
  })
  assert.notEqual(canvasA.id, canvasB.id)
  const forbidden = [
    canvasA.name,
    canvasA.id,
    canvasB.id,
    spaceA.namespace,
    spaceB.namespace,
    'IC-001 switch 空间',
    'IC-001 switch 空间乙',
  ]
  const missing = await ctx.client.request(`${canvasPath(spaceB, 'prj_missing_canvas')}`, {
    cookie: fixture.account.cookie,
  })
  assertCanvasFailure(missing, 404, 'CANVAS_PROJECT_NOT_FOUND', forbidden)
  await verifyCrossScopeReads(ctx, spaceB, canvasA, missing, forbidden)
  assert.deepEqual(await openCanvas(ctx, spaceA, canvasA.id), canvasA)
  const outsider = await createWorkspaceFixture(ctx, 'outsider')
  const denied = await ctx.client.request(canvasesPath(spaceA), {
    cookie: outsider.account.cookie,
  })
  assertCanvasFailure(denied, 403, 'WORKBENCH_FORBIDDEN', forbidden)
}

async function createMultiWorkbenchGroup(
  ctx: PermissionContext,
  label: string,
  workbenches: readonly SyntheticGroup['workbench'][],
): Promise<{ fixture: WorkspaceFixture; groups: Record<string, SyntheticGroup> }> {
  const fixture = await createWorkspaceFixture(ctx, label)
  const groups: Record<string, SyntheticGroup> = {}
  for (const workbench of workbenches) {
    const namespace = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, workbench)
    groups[workbench] = {
      account: fixture.account,
      workspaceId: fixture.workspaceId,
      namespace,
      workbench,
    }
  }
  return { fixture, groups }
}

export async function verifyWorkbenchAndEntitlementDenial(ctx: PermissionContext): Promise<void> {
  const { fixture, groups } = await createMultiWorkbenchGroup(ctx, 'multi', ['ic', 'cy'])
  const ic = groups.ic!
  const cy = groups.cy!
  const canvas = await createCanvas(ctx, ic, {
    name: '仅 IC 画布',
    document: canvasFixtureDocument(),
  })
  const forbidden = [canvas.name, canvas.id, ic.namespace, cy.namespace, 'IC-001 multi 空间']
  const cyRead = await ctx.client.request(canvasPath(cy, canvas.id), {
    cookie: fixture.account.cookie,
  })
  assertCanvasFailure(cyRead, 403, 'CANVAS_WORKBENCH_FORBIDDEN', forbidden)
  const jmPath = canvasesPath({ workspaceId: fixture.workspaceId, workbench: 'jm' })
  const jmDenied = await ctx.client.request(jmPath, { cookie: fixture.account.cookie })
  assertCanvasFailure(jmDenied, 403, 'WORKBENCH_FORBIDDEN', forbidden)
  const unentitled = await createWorkspaceFixture(ctx, 'unentitled')
  const unentitledPath = canvasesPath({
    workspaceId: unentitled.workspaceId,
    workbench: 'ic',
  })
  const noEntitlement = await ctx.client.request(unentitledPath, {
    cookie: unentitled.account.cookie,
  })
  assertCanvasFailure(noEntitlement, 403, 'WORKBENCH_FORBIDDEN', forbidden)
  assert.deepEqual(await openCanvas(ctx, ic, canvas.id), canvas)
}

export async function verifyNamespaceRotationDenial(ctx: PermissionContext): Promise<void> {
  const { fixture, groups } = await createMultiWorkbenchGroup(ctx, 'rotate', ['ic'])
  const ic = groups.ic!
  const canvas = await createCanvas(ctx, ic, {
    name: '轮换前画布',
    document: canvasFixtureDocument(),
  })
  const revoked = await ctx.client.request(`/v1/workspaces/${fixture.workspaceId}/entitlements/ic`, {
    method: 'DELETE',
    cookie: fixture.account.cookie,
  })
  assert.equal(revoked.status, 200)
  const forbidden = [canvas.name, canvas.id, ic.namespace]
  const denied = await ctx.client.request(canvasesPath(ic), { cookie: fixture.account.cookie })
  assertCanvasFailure(denied, 403, 'WORKBENCH_FORBIDDEN', forbidden)
  const newNamespace = await grantEntitlement(ctx, fixture.account.cookie, fixture.workspaceId, 'ic')
  assert.notEqual(newNamespace, ic.namespace)
  const rotated: SyntheticGroup = { ...ic, namespace: newNamespace }
  const secrets = [...forbidden, newNamespace]
  assert.deepEqual(await listCanvases(ctx, rotated), [])
  const missing = await ctx.client.request(canvasPath(rotated, 'prj_missing_canvas'), {
    cookie: fixture.account.cookie,
  })
  const stale = await ctx.client.request(canvasPath(rotated, canvas.id), {
    cookie: fixture.account.cookie,
  })
  assertCanvasFailure(missing, 404, 'CANVAS_PROJECT_NOT_FOUND', secrets)
  assertCanvasFailure(stale, 404, 'CANVAS_PROJECT_NOT_FOUND', secrets)
  assert.equal(stale.text, missing.text)
  const fresh = await createCanvas(ctx, rotated, { name: '轮换前画布' })
  assert.notEqual(fresh.id, canvas.id)
  const active = await listCanvases(ctx, rotated)
  assert.deepEqual(
    active.map((item) => item.id),
    [fresh.id],
  )
}

export async function verifyViewerReadOnly(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
): Promise<void> {
  const viewer = await createActiveAccount(ctx, 'ic001-viewer@example.test', 'IC001 只读')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = { ...group, account: viewer }
  assert.deepEqual(await openCanvas(ctx, viewerGroup, canvas.id), canvas)
  assert.deepEqual(
    (await listCanvases(ctx, viewerGroup)).map((item) => item.id),
    [canvas.id],
  )
  const exported = await exportCanvasPackage(ctx, viewerGroup, { projectIds: [canvas.id] })
  assert.equal(exported.projects.length, 1)
  const forbidden = [canvas.name, viewer.email]
  const writes = [
    ctx.client.request(canvasesPath(viewerGroup), {
      method: 'POST',
      cookie: viewer.cookie,
      body: { name: '禁止创建' },
    }),
    ctx.client.request(canvasPath(viewerGroup, canvas.id), {
      method: 'PATCH',
      cookie: viewer.cookie,
      body: { expectedVersion: canvas.version, name: '禁止改名' },
    }),
    ctx.client.request(`${canvasPath(viewerGroup, canvas.id)}/document`, {
      method: 'PUT',
      cookie: viewer.cookie,
      body: { expectedVersion: canvas.version, document: canvasFixtureDocument() },
    }),
    ctx.client.request(`${canvasPath(viewerGroup, canvas.id)}/copy`, {
      method: 'POST',
      cookie: viewer.cookie,
      body: { expectedVersion: canvas.version, name: '禁止复制' },
    }),
    ctx.client.request(canvasPath(viewerGroup, canvas.id), {
      method: 'DELETE',
      cookie: viewer.cookie,
      body: { expectedVersion: canvas.version },
    }),
    ctx.client.request(`${canvasesPath(viewerGroup)}/import`, {
      method: 'POST',
      cookie: viewer.cookie,
      body: { package: canvasLegacyPackage(), mediaDigests: canvasMediaDigests },
    }),
  ]
  for (const response of await Promise.all(writes)) {
    assertCanvasFailure(response, 403, 'ROLE_FORBIDDEN', forbidden)
  }
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
}

export async function verifyUnauthenticated(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const response = await ctx.client.request(canvasesPath(group))
  assert.equal(response.status, 401)
  assertCanvasNoLeak(response, [group.namespace, 'IC001'])
}

type TamperCase = { path: string; method: string; body: unknown; forbidden: string }

async function expectTampered(
  ctx: PermissionContext,
  group: SyntheticGroup,
  item: TamperCase,
): Promise<void> {
  const response = await ctx.client.request(item.path, {
    method: item.method,
    cookie: group.account.cookie,
    body: item.body,
  })
  assertCanvasFailure(response, 400, 'INVALID_CANVAS_INPUT', [item.forbidden])
}

function tamperCases(group: SyntheticGroup, canvas: CanvasProjectView): TamperCase[] {
  const namespace = group.namespace
  const path = canvasPath(group, canvas.id)
  return [
    {
      path: canvasesPath(group),
      method: 'POST',
      body: { name: '伪造', ownerNamespace: namespace },
      forbidden: namespace,
    },
    {
      path: canvasesPath(group),
      method: 'POST',
      body: { name: '伪造', workspaceId: group.workspaceId },
      forbidden: group.workspaceId,
    },
    { path: canvasesPath(group), method: 'POST', body: { name: '伪造', workbench: 'cy' }, forbidden: 'cy' },
    { path: canvasesPath(group), method: 'POST', body: { name: '伪造', role: 'owner' }, forbidden: 'owner' },
    {
      path,
      method: 'PATCH',
      body: { expectedVersion: 1, name: '伪造', ownerNamespace: namespace },
      forbidden: namespace,
    },
    {
      path: `${path}/document`,
      method: 'PUT',
      body: { expectedVersion: 1, document: canvas.document, workspaceId: group.workspaceId },
      forbidden: group.workspaceId,
    },
    {
      path: `${path}/copy`,
      method: 'POST',
      body: { expectedVersion: 1, name: '伪造', role: 'owner' },
      forbidden: 'owner',
    },
    { path, method: 'DELETE', body: { expectedVersion: 1, workbench: 'cy' }, forbidden: 'cy' },
    {
      path: `${canvasesPath(group)}/import`,
      method: 'POST',
      body: { package: canvasLegacyPackage(), mediaDigests: canvasMediaDigests, ownerNamespace: namespace },
      forbidden: namespace,
    },
    {
      path: `${canvasesPath(group)}/export`,
      method: 'POST',
      body: { projectIds: [canvas.id], workspaceId: group.workspaceId },
      forbidden: group.workspaceId,
    },
  ]
}

async function verifyInvalidCanvasQueries(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
): Promise<void> {
  const query = await ctx.client.request(
    `${canvasesPath(group)}?includeDeleted=true&ownerNamespace=${group.namespace}`,
    { cookie: group.account.cookie },
  )
  assertCanvasFailure(query, 400, 'INVALID_CANVAS_INPUT', [group.namespace])
  const badQuery = await ctx.client.request(`${canvasesPath(group)}?includeDeleted=maybe`, {
    cookie: group.account.cookie,
  })
  assertCanvasFailure(badQuery, 400, 'INVALID_CANVAS_INPUT', [canvas.name, canvas.id])
  const blankName = await ctx.client.request(canvasesPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { name: '   ' },
  })
  assertCanvasFailure(blankName, 400, 'INVALID_CANVAS_INPUT', [canvas.name, canvas.id])
}

export async function verifyTamperedInputs(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
): Promise<void> {
  for (const item of tamperCases(group, canvas)) await expectTampered(ctx, group, item)
  await verifyInvalidCanvasQueries(ctx, group, canvas)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
}
