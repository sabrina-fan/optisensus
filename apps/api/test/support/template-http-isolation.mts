import assert from 'node:assert/strict'
import type { ActiveAccount, PermissionContext } from './permissions-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
} from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertTemplateFailure,
  createTemplateRecord,
  listTemplates,
  readTemplateRecord,
  templatesPath,
  type TemplateKind,
  type TemplateVersionView,
} from './template-http-client.mts'

type ThreeWorkbenchFixture = {
  account: ActiveAccount
  workspaceId: string
  groups: Record<SyntheticGroup['workbench'], SyntheticGroup>
}

const workbenchKind: Record<SyntheticGroup['workbench'], TemplateKind> = {
  ic: 'workflow',
  cy: 'editing-style',
  jm: 'narration',
}

async function createThreeWorkbenchFixture(
  ctx: PermissionContext,
  label: string,
): Promise<ThreeWorkbenchFixture> {
  const account = await createActiveAccount(ctx, `sh006-${label}@example.test`, `SH006 ${label}`)
  const workspaceId = await createWorkspace(ctx, `SH-006 ${label} 空间`, account.email)
  const groups = {} as Record<SyntheticGroup['workbench'], SyntheticGroup>
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, workbench)
    groups[workbench] = { account, workspaceId, namespace, workbench }
  }
  return { account, workspaceId, groups }
}

async function createSameNameAcrossWorkbenches(
  ctx: PermissionContext,
  fixture: ThreeWorkbenchFixture,
): Promise<Record<SyntheticGroup['workbench'], TemplateVersionView>> {
  const created = {} as Record<SyntheticGroup['workbench'], TemplateVersionView>
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    created[workbench] = await createTemplateRecord(ctx, fixture.groups[workbench], {
      kind: workbenchKind[workbench],
      name: '同名模板',
      snapshot: { workbench, revision: 1 },
    })
  }
  assert.equal(new Set(Object.values(created).map((item) => item.templateId)).size, 3)
  return created
}

async function verifyCrossTypeDenial(
  ctx: PermissionContext,
  fixture: ThreeWorkbenchFixture,
  templates: Record<SyntheticGroup['workbench'], TemplateVersionView>,
): Promise<void> {
  const ic = fixture.groups.ic
  const cy = fixture.groups.cy
  const crossRead = await ctx.client.request(
    `${templatesPath(cy)}/${templates.ic.templateId}?kind=editing-style&version=1`,
    { cookie: cy.account.cookie },
  )
  assertTemplateFailure(crossRead, 404, 'TEMPLATE_NOT_FOUND', [
    '同名模板',
    fixture.groups.ic.namespace,
    fixture.groups.cy.namespace,
    templates.ic.templateId,
  ])
  const mismatchCreate = await ctx.client.request(templatesPath(ic), {
    method: 'POST',
    cookie: ic.account.cookie,
    body: { kind: 'narration', name: '错配类型', snapshot: { text: '不可写' } },
  })
  assertTemplateFailure(mismatchCreate, 400, 'TEMPLATE_KIND_MISMATCH', ['错配类型'])
  const mismatchRead = await ctx.client.request(
    `${templatesPath(ic)}/${templates.ic.templateId}?kind=editing-style&version=1`,
    { cookie: ic.account.cookie },
  )
  assertTemplateFailure(mismatchRead, 400, 'TEMPLATE_KIND_MISMATCH', ['同名模板', templates.ic.templateId])
}

async function verifyTamperedTemplateInputs(
  ctx: PermissionContext,
  fixture: ThreeWorkbenchFixture,
  template: TemplateVersionView,
): Promise<void> {
  const group = fixture.groups.ic
  const badBodies = [
    { kind: 'workflow', name: '伪造', snapshot: {}, ownerNamespace: fixture.groups.cy.namespace },
    { kind: 'workflow', name: '伪造', snapshot: {}, workspaceId: fixture.workspaceId },
    { kind: 'workflow', name: '伪造', snapshot: {}, role: 'owner' },
  ]
  for (const body of badBodies) {
    const response = await ctx.client.request(templatesPath(group), {
      method: 'POST',
      cookie: group.account.cookie,
      body,
    })
    assertTemplateFailure(response, 400, 'INVALID_TEMPLATE_INPUT', ['伪造'])
  }
  const tamperedQuery = await ctx.client.request(
    `${templatesPath(group)}?kind=workflow&ownerNamespace=${fixture.groups.cy.namespace}`,
    { cookie: group.account.cookie },
  )
  assertTemplateFailure(tamperedQuery, 400, 'INVALID_TEMPLATE_INPUT', [fixture.groups.cy.namespace])
  const unchanged = await readTemplateRecord(ctx, group, {
    templateId: template.templateId,
    kind: 'workflow',
    version: 1,
  })
  assert.deepEqual(unchanged.snapshot, { workbench: 'ic', revision: 1 })
}

export async function verifyTemplateTypeIsolation(ctx: PermissionContext): Promise<void> {
  const fixture = await createThreeWorkbenchFixture(ctx, 'types')
  const templates = await createSameNameAcrossWorkbenches(ctx, fixture)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const group = fixture.groups[workbench]
    const listed = await listTemplates(ctx, group, { kind: workbenchKind[workbench] })
    assert.deepEqual(
      listed.map((item) => item.templateId),
      [templates[workbench].templateId],
    )
  }
  await verifyCrossTypeDenial(ctx, fixture, templates)
  await verifyTamperedTemplateInputs(ctx, fixture, templates.ic)
}

async function verifyForeignWorkspaceDenial(
  ctx: PermissionContext,
  owner: ThreeWorkbenchFixture,
  foreign: SyntheticGroup,
): Promise<void> {
  const foreignTemplate = await createTemplateRecord(ctx, foreign, {
    kind: 'workflow',
    name: '外部模板',
    snapshot: { nodes: ['secret'] },
  })
  const group = owner.groups.ic
  const response = await ctx.client.request(
    `${templatesPath(group)}/${foreignTemplate.templateId}?kind=workflow&version=1`,
    { cookie: group.account.cookie },
  )
  assertTemplateFailure(response, 404, 'TEMPLATE_NOT_FOUND', [
    '外部模板',
    foreign.namespace,
    group.namespace,
    foreignTemplate.templateId,
  ])
  const missing = await ctx.client.request(`${templatesPath(group)}/tpl_missing?kind=workflow&version=1`, {
    cookie: group.account.cookie,
  })
  assert.deepEqual(response.body, missing.body)
  assert.equal(
    (await listTemplates(ctx, group, { kind: 'workflow' })).some(
      (item) => item.templateId === foreignTemplate.templateId,
    ),
    false,
  )
}

async function verifyViewerReadOnly(
  ctx: PermissionContext,
  fixture: ThreeWorkbenchFixture,
  template: TemplateVersionView,
): Promise<void> {
  const viewer = await createActiveAccount(ctx, 'sh006-viewer@example.test', 'SH006 只读')
  const invitationId = await inviteMember(
    ctx,
    fixture.account.cookie,
    fixture.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = {
    ...fixture.groups.ic,
    account: viewer,
  }
  assert.equal((await listTemplates(ctx, viewerGroup, { kind: 'workflow' })).length, 1)
  await readTemplateRecord(ctx, viewerGroup, {
    templateId: template.templateId,
    kind: 'workflow',
    version: 1,
  })
  const writes = [
    ctx.client.request(templatesPath(viewerGroup), {
      method: 'POST',
      cookie: viewer.cookie,
      body: { kind: 'workflow', name: '禁止创建', snapshot: {} },
    }),
    ctx.client.request(`${templatesPath(viewerGroup)}/${template.templateId}`, {
      method: 'PATCH',
      cookie: viewer.cookie,
      body: { kind: 'workflow', expectedVersion: 1, snapshot: {} },
    }),
    ctx.client.request(`${templatesPath(viewerGroup)}/${template.templateId}/copy`, {
      method: 'POST',
      cookie: viewer.cookie,
      body: { kind: 'workflow', sourceVersion: 1, name: '禁止复制' },
    }),
    ctx.client.request(`${templatesPath(viewerGroup)}/${template.templateId}/retire`, {
      method: 'POST',
      cookie: viewer.cookie,
      body: { kind: 'workflow', expectedVersion: 1 },
    }),
  ]
  for (const response of await Promise.all(writes)) {
    assertTemplateFailure(response, 403, 'ROLE_FORBIDDEN', [template.name, viewer.email])
  }
}

export async function verifyTemplateAccessIsolation(ctx: PermissionContext): Promise<void> {
  const owner = await createThreeWorkbenchFixture(ctx, 'access')
  const template = await createTemplateRecord(ctx, owner.groups.ic, {
    kind: 'workflow',
    name: '受保护模板',
    snapshot: { nodes: ['script'] },
  })
  const foreignAccount = await createActiveAccount(ctx, 'sh006-foreign@example.test', 'SH006 外部')
  const foreignWorkspace = await createWorkspace(ctx, 'SH-006 外部空间', foreignAccount.email)
  const foreignNamespace = await grantEntitlement(ctx, foreignAccount.cookie, foreignWorkspace, 'ic')
  const foreignGroup: SyntheticGroup = {
    account: foreignAccount,
    workspaceId: foreignWorkspace,
    namespace: foreignNamespace,
    workbench: 'ic',
  }
  await verifyForeignWorkspaceDenial(ctx, owner, foreignGroup)
  await verifyViewerReadOnly(ctx, owner, template)
  const revoked = await ctx.client.request(`/v1/workspaces/${owner.workspaceId}/entitlements/ic`, {
    method: 'DELETE',
    cookie: owner.account.cookie,
  })
  assert.equal(revoked.status, 200)
  const denied = await ctx.client.request(templatesPath(owner.groups.ic), {
    cookie: owner.account.cookie,
  })
  assertTemplateFailure(denied, 403, 'WORKBENCH_FORBIDDEN', [
    template.name,
    owner.groups.ic.namespace,
    foreignNamespace,
  ])
}
