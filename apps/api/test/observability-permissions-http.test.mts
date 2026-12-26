import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { observabilityPath } from './support/observability-http-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  roleForbiddenBody,
  type PermissionContext,
} from './support/permissions-http-flow.mts'
import { startTaskHarness, type TaskHarness, type TaskScenario } from './support/tasks-http-harness.mts'

const SECRET_DIALOG = '合成私密对话-禁止写日志-9f2c'
const SIGNED_MATERIAL = 'https://media-grants.optisensus.invalid/source/secret?signature=SIG_SECRET_7b1e'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

function permissionContext(): PermissionContext {
  return {
    client: createApiClient(h.base),
    authUrl: h.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: h.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => h.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

async function addWorkspaceRole(sc: TaskScenario, role: 'member' | 'viewer') {
  const ctx = permissionContext()
  const account = await createActiveAccount(ctx, `observability-${role}@example.test`, `可观测性 ${role}`)
  const invitationId = await inviteMember(
    ctx,
    sc.group.account.cookie,
    sc.group.workspaceId,
    account.email,
    role,
  )
  await acceptInvitation(ctx, account.cookie, invitationId)
  return account
}

test('普通成员与只读成员无法读取工作空间记录、审计导出、指标或任意追踪', async () => {
  const sc = await h.scenario('ic')
  for (const role of ['member', 'viewer'] as const) {
    const account = await addWorkspaceRole(sc, role)
    const client = createApiClient(h.base)
    const paths = [
      'records',
      `records?projectId=${sc.project.id}`,
      'audit',
      'audit/export',
      'metrics',
      `metrics?projectId=${sc.project.id}`,
      'metrics?projectId=prj_not_visible',
      `traces/${randomUUID()}`,
    ]
    for (const suffix of paths) {
      const response = await client.request(observabilityPath(sc, suffix), { cookie: account.cookie })
      assert.equal(response.status, 403, `${role} ${suffix}: ${response.text}`)
      assert.deepEqual(response.body, roleForbiddenBody)
      assert.ok(!response.text.includes(sc.group.namespace))
      assert.ok(!response.text.includes(SECRET_DIALOG))
      assert.ok(!response.text.includes(SIGNED_MATERIAL))
    }
  }
})
