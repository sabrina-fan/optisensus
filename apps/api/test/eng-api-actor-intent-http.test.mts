import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createTestFlowContext,
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from './support/api-http-test-env.mts'
import {
  acceptInvitation,
  assertRoleForbidden,
  createActiveAccount,
  inviteMember,
  listProjects,
  projectsPath,
  revokeEntitlement,
  type ActiveAccount,
} from './support/permissions-http-flow.mts'
import { createSyntheticGroup, projectOf } from './support/projects-http-flow.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'asset', label: 'SH-001 创建原单与当前身份' })
})

after(async () => {
  await env?.stop()
})

for (const workbench of ['ic', 'cy', 'jm'] as const) {
  test(`SH-001 ${workbench} 只读账号不能认领原创建键，切回本人只取原单，撤权和退出分开拒绝`, async () => {
    const ctx = createTestFlowContext(env)
    const { account, workspaceId } = await createSyntheticGroup(ctx, 'actor-' + workbench, workbench)
    const viewer = await createActiveAccount(ctx, `reader-${workbench}@example.test`, '只读成员')
    const invite = await inviteMember(ctx, account.cookie, workspaceId, viewer.email, 'viewer')
    await acceptInvitation(ctx, viewer.cookie, invite)
    const path = projectsPath(workspaceId, workbench)
    const body = { name: '创建后切号', idempotencyKey: 'shared-api-replay-key' }
    const create = (actor: ActiveAccount) =>
      ctx.client.request(path, { method: 'POST', cookie: actor.cookie, body })
    const session = async (actor: ActiveAccount) => {
      const response = await ctx.client.request('/api/auth/get-session', { cookie: actor.cookie })
      assert.equal(response.status, 200)
      return (response.body as { user: { id: string } } | null)?.user.id
    }
    assert.equal(await session(account), account.userId)
    const project = projectOf(await create(account), 201)
    assert.equal(await session(viewer), viewer.userId)
    const snapshot = await listProjects(ctx, viewer.cookie, workspaceId, workbench)
    assert.equal(snapshot.canWrite, false)
    assert.deepEqual(
      snapshot.projects.map((p) => [p.id, p.canWrite]),
      [[project.id, false]],
    )
    assertRoleForbidden(await create(viewer))
    assert.equal(await session(account), account.userId)
    assert.deepEqual(projectOf(await create(account), 201), project)
    const current = await listProjects(ctx, account.cookie, workspaceId, workbench)
    assert.equal(current.canWrite, true)
    assert.deepEqual(current.projects, [project])

    await revokeEntitlement(ctx, account.cookie, workspaceId, workbench)
    assert.equal(await session(account), account.userId)
    for (const actor of [account, viewer]) {
      const denied = await create(actor)
      assert.equal(denied.status, 403)
      assert.equal(denied.text.includes(project.id), false)
      assert.equal((await ctx.client.request(path, { cookie: actor.cookie })).status, 403)
    }
    const logout = await ctx.client.request('/api/auth/sign-out', { method: 'POST', cookie: account.cookie })
    assert.equal(logout.status, 200)
    assert.equal(await session(account), undefined)
    assert.equal((await create(account)).status, 401)
    assert.equal(await session(viewer), viewer.userId)
  })
}
