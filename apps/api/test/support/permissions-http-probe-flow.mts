import assert from 'node:assert/strict'
import { identityConfig } from './identity-http-fixtures.mts'
import { assertWorkbenchForbidden, probePath, type PermissionContext } from './permissions-http-flow.mts'
import type { PermissionData } from './permissions-http-setup.mts'

type ProbeBody = {
  status: string
  traceId: string
  probe: {
    service: string
    subject: Record<string, unknown>
    jti?: string
  }
}

function assertProbeSubject(body: ProbeBody, expected: { ownerNamespace: string; actorId: string }): void {
  assert.equal(body.status, 'ok')
  assert.equal(body.probe.service, 'platform-api')
  assert.deepEqual(body.probe.subject, {
    issuer: identityConfig.issuer,
    audience: identityConfig.audience,
    clientId: identityConfig.clientId,
    environment: 'test',
    tenantId: identityConfig.tenantId,
    ownerNamespace: expected.ownerNamespace,
    actorId: expected.actorId,
    scope: identityConfig.scope,
  })
}

async function verifyWorkbenchProbe(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces, namespaces } = data
  const legacy = await ctx.client.request('/v1/workbench/platform-probe', {
    cookie: accounts.ic.cookie,
  })
  assertWorkbenchForbidden(legacy)
  assert.equal(ctx.probes.length, 0)
  const tamperedQuery = `?actorId=${accounts.cy.userId}&workspaceId=${workspaces.cy}&ownerNamespace=${namespaces.cy}`
  const icProbe = await ctx.client.request(`${probePath(workspaces.ic, 'ic')}${tamperedQuery}`, {
    cookie: accounts.ic.cookie,
  })
  assert.equal(icProbe.status, 200)
  const icBody = icProbe.body as ProbeBody
  assertProbeSubject(icBody, { ownerNamespace: namespaces.ic, actorId: accounts.ic.userId })
  assert.equal(ctx.probes.length, 1)
  const observation = ctx.probes[0]!
  assert.equal(observation.traceId, icBody.traceId)
  assert.equal(observation.claims.actorId, accounts.ic.userId)
  assert.equal(observation.claims.environment, 'test')
  assert.equal(observation.claims.ownerNamespace, namespaces.ic)
  assert.equal(observation.claims.jti, icBody.probe.jti)
  assert.ok(observation.token.startsWith('eyJ'))
  const forbiddenProbes = [
    { cookie: accounts.ic.cookie, workspaceId: workspaces.ic, workbench: 'cy' },
    { cookie: accounts.ic.cookie, workspaceId: workspaces.cy, workbench: 'cy' },
    { cookie: accounts.multi.cookie, workspaceId: workspaces.ic, workbench: 'ic' },
    { cookie: accounts.cy.cookie, workspaceId: workspaces.cy, workbench: 'ic' },
  ]
  for (const entry of forbiddenProbes) {
    const response = await ctx.client.request(probePath(entry.workspaceId, entry.workbench), {
      cookie: entry.cookie,
    })
    assertWorkbenchForbidden(response)
  }
  assert.equal(ctx.probes.length, 1)
  await verifyMultiWorkbenchProbes(ctx, data)
  const anonymousProbe = await ctx.client.request(probePath(workspaces.ic, 'ic'))
  assert.equal(anonymousProbe.status, 401)
  assert.equal(ctx.probes.length, 4)
}

async function verifyMultiWorkbenchProbes(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces, namespaces } = data
  const multiSelectors = [
    { workbench: 'ic', ownerNamespace: namespaces.multiIc },
    { workbench: 'cy', ownerNamespace: namespaces.multiCy },
    { workbench: 'jm', ownerNamespace: namespaces.multiJm },
  ]
  for (const [index, selector] of multiSelectors.entries()) {
    const response = await ctx.client.request(probePath(workspaces.multi, selector.workbench), {
      cookie: accounts.multi.cookie,
    })
    assert.equal(response.status, 200)
    const body = response.body as ProbeBody
    assertProbeSubject(body, {
      ownerNamespace: selector.ownerNamespace,
      actorId: accounts.multi.userId,
    })
    const latest = ctx.probes.at(-1)!
    assert.equal(latest.claims.ownerNamespace, selector.ownerNamespace)
    assert.equal(latest.claims.actorId, accounts.multi.userId)
    assert.equal(latest.traceId, body.traceId)
    assert.equal(ctx.probes.length, index + 2)
  }
}

function assertAuditReasonsAndRedaction(ctx: PermissionContext, data: PermissionData): void {
  const output = ctx.output()
  for (const reason of [
    'entitlement_missing',
    'membership_missing',
    'invalid_workbench',
    'project_not_found_or_unowned',
    'identity_tampering',
    'invalid_input',
  ]) {
    assert.ok(output.includes(`"reason":"${reason}"`), `审计日志应包含拒绝原因 ${reason}`)
  }
  for (const action of ['create_workspace', 'create_project', 'grant_entitlement']) {
    assert.ok(output.includes(`"action":"${action}"`), `审计日志应包含成功动作 ${action}`)
  }
  const forbiddenSecrets = [
    ctx.adminToken,
    ctx.sessionSecret,
    ctx.privatePem,
    'PRIVATE KEY',
    'initial-Perm-2026!',
    'changed-Perm-2026!',
    data.accounts.ic.cookie.split('=', 2)[1]!,
    data.accounts.multi.cookie.split('=', 2)[1]!,
    ...ctx.probes.map((probe) => probe.token),
  ]
  for (const secret of forbiddenSecrets) {
    assert.ok(!output.includes(secret), '日志不得包含令牌、会话、口令或私钥')
  }
}

export async function verifyProbesAndAudit(ctx: PermissionContext, data: PermissionData): Promise<void> {
  await verifyWorkbenchProbe(ctx, data)
  assertAuditReasonsAndRedaction(ctx, data)
}
