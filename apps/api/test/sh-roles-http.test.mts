import { connectGeneratedClient } from '@optisensus/database'
import { jpegBody } from './support/tasks-http-harness.mts'
import { roleEffects, snapshot } from './sh-roles-effects.mts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { harnessAdminSession } from './support/platform-admin-http.mts'

import {
  permissionChangedPassword,
  projectsPath,
  type ActiveAccount,
} from './support/permissions-http-flow.mts'
import { signInForTest } from './support/platform-admin-test-support.mts'
import type { PlatformAdminSession } from './support/platform-admin-http.mts'

function http(h: ModelHarness) {
  return async (
    cookie: string,
    path: string,
    status = 200,
    body?: unknown,
    method = body === undefined ? 'GET' : 'POST',
  ) => {
    const r = await h.request(path, { cookie, method, ...(body === undefined ? {} : { body }) })
    assert.equal(r.status, status, method + ' ' + path + ' ' + r.status)
    return r.body
  }
}

type Api = ReturnType<typeof http>
type Opening = { workbench: string; entitlementId: string }
type Context = {
  api: Api
  admin: PlatformAdminSession
  account: ActiveAccount
  workspaceId: string
  roles: string
}

async function migrate(
  c: Context,
  outsider: ActiveAccount,
  member: ActiveAccount,
  viewer: ActiveAccount,
  manager: ActiveAccount,
) {
  const { api, admin, workspaceId, roles, account } = c
  const base = '/v1/workspaces/' + workspaceId
  for (const workbench of ['cy', 'jm'] as const)
    await api(admin.cookie, roles + '/opening', 200, { workbench, entitlementId: null })
  const state = (await api(admin.cookie, roles)) as {
    workbenches: { workbench: string; entitlementId: string }[]
  }
  const openings = state.workbenches.map((entry) => ({
    workbench: entry.workbench,
    entitlementId: entry.entitlementId,
  }))
  assert.equal(openings.length, 3)
  for (const [user, role] of [
    [account, 'admin'],
    [member, 'member'],
    [viewer, 'viewer'],
    [manager, 'admin'],
  ] as const) {
    for (const opening of openings) await set(c, opening, user.userId, role)
  }
  await api(admin.cookie, roles + '/assign', 400, {
    ...openings[0],
    userId: account.userId,
    role: 'owner',
  })
  await api(account.cookie, roles + '/assign', 400, {
    ...openings[0],
    userId: member.userId,
    role: 'viewer',
    actorId: 'forged-operator',
  })
  await api(account.cookie, base + '/members/' + member.userId, 404, { role: 'admin' }, 'PATCH')
  await api(account.cookie, base + '/invitations', 404, { email: outsider.email, role: 'admin' })
  await api(account.cookie, base + '/entitlements/ic', 404, undefined, 'DELETE')
  await api(account.cookie, roles + '/opening', 403, { workbench: 'jm', entitlementId: null })
  return openings
}

function set(
  c: Context,
  e: Opening,
  userId: string,
  role: string | null,
  { cookie = c.admin.cookie, status = 200 }: { cookie?: string; status?: number } = {},
) {
  return c.api(cookie, c.roles + '/assign', status, { ...e, userId, role })
}

async function matrix(c: Context, es: Opening[], manager: ActiveAccount) {
  const { account, api, workspaceId, admin } = c
  for (const e of es) {
    const wb = e.workbench
    const role = wb === 'ic' ? 'admin' : wb === 'cy' ? 'member' : 'viewer'
    await set(c, e, account.userId, role)
    const path = projectsPath(workspaceId, wb)
    const { project } = (await api(manager.cookie, path, 201, { name: '权限测试' })) as {
      project: { id: string }
    }
    await api(account.cookie, path, role === 'viewer' ? 403 : 201, { name: '创作' })
    await api(account.cookie, path + '/' + project.id)
    const flows = path + '/' + project.id + '/workflows'
    const { sample } = (await api(account.cookie, flows + '/samples')) as {
      sample: { definition: unknown; inputs: unknown }
    }
    const body = { name: '合成定义', definition: sample.definition }
    await api(account.cookie, flows, role === 'admin' ? 201 : 403, body)
    const { workflow } = (await api(admin.cookie, flows, 201, body)) as { workflow: { workflowId: string } }
    const id = flows + '/' + workflow.workflowId
    await api(account.cookie, id + '/versions', role === 'admin' ? 200 : 403, {
      expectedVersion: 1,
      definition: sample.definition,
    })
    await api(account.cookie, id + '/runs', role === 'viewer' ? 403 : 201, { inputs: sample.inputs })
    const listed = (await api(account.cookie, flows)) as { workflows: unknown[] }
    assert.equal(listed.workflows.length, role === 'admin' ? 2 : 1)
    await api(admin.cookie, path, 403)
  }
  assert.partialDeepStrictEqual(await api(account.cookie, '/v1/workbench/workbenches'), {
    workspaces: [
      {
        id: workspaceId,
        workbenches: [
          { workbench: 'cy', role: 'member', canConfigure: false, canWrite: true },
          { workbench: 'ic', role: 'admin', canConfigure: true, canWrite: true },
          { workbench: 'jm', role: 'viewer', canConfigure: false, canWrite: false },
        ],
      },
    ],
  })
}

async function boundaries(c: Context, e: Opening, member: ActiveAccount, outsider: ActiveAccount) {
  const { api, roles, workspaceId, account, admin } = c
  const path = projectsPath(workspaceId, e.workbench)
  const root = path.slice(0, -'/projects'.length)
  const { project } = (await api(member.cookie, path, 201, { name: '授权隔离' })) as {
    project: { id: string }
  }
  const assets = path + '/' + project.id + '/assets'
  await api(member.cookie, assets)
  await api(member.cookie, root + '/templates', 403, {})
  assert.partialDeepStrictEqual(await api(member.cookie, root + '/extensions'), {
    role: 'member',
    canWrite: true,
  })
  await api(outsider.cookie, path, 403)
  await set(c, e, member.userId, 'admin', { cookie: account.cookie, status: 403 })
  await set(c, e, outsider.userId, 'viewer', { cookie: account.cookie, status: 403 })
  await set(c, e, account.userId, 'member', { cookie: account.cookie, status: 403 })
  await set(c, e, member.userId, 'viewer', { cookie: account.cookie })
  await api(member.cookie, path, 403, { name: '降级' })
  assert.partialDeepStrictEqual(await api(member.cookie, root + '/extensions'), {
    role: 'viewer',
    canWrite: false,
  })
  await api(member.cookie, assets + '/uploads', 403, {})
  await set(c, e, member.userId, null, { cookie: account.cookie })
  await api(member.cookie, path, 403)
  await api(member.cookie, assets, 403)
  await api(member.cookie, root + '/extensions', 403)
  await api(member.cookie, projectsPath(workspaceId, 'cy'))
  await set(c, e, member.userId, 'member', { cookie: admin.cookie })
  await api(member.cookie, path, 201, { name: '恢复' })
  await api(admin.cookie, roles + '/opening', 200, e)
  await api(account.cookie, path, 403)
  const fresh = (await api(admin.cookie, roles + '/opening', 200, {
    workbench: e.workbench,
    entitlementId: null,
  })) as Opening
  assert.notEqual(fresh.entitlementId, e.entitlementId)
  await api(account.cookie, path, 403)
  await set(c, e, member.userId, 'member', { cookie: admin.cookie, status: 409 })
  await set(c, { workbench: e.workbench, entitlementId: fresh.entitlementId }, account.userId, 'viewer')
  assert.partialDeepStrictEqual(await api(account.cookie, path), { projects: [], canWrite: false })
}

async function freshSpace(c: Context) {
  const { api, admin, account } = c
  const url = '/v1/admin/role-spaces'
  await api(account.cookie, url + '/lookup', 403, { email: account.email })
  assert.partialDeepStrictEqual(await api(admin.cookie, url + '/lookup', 200, { email: account.email }), {
    user: { id: account.userId },
  })
  await api(account.cookie, url, 403, { name: '拒绝' })
  const { workspace } = (await api(admin.cookie, url, 201, { name: '直接四角色' })) as {
    workspace: { id: string }
  }
  const roles = '/v1/workspaces/' + workspace.id + '/roles'
  const path = projectsPath(workspace.id, 'ic')
  await api(account.cookie, path, 403)
  const { entitlementId } = (await api(admin.cookie, roles + '/opening', 200, {
    workbench: 'ic',
    entitlementId: null,
  })) as Opening
  await api(account.cookie, roles + '/opening', 403, { workbench: 'jm', entitlementId: null })
  await set({ ...c, roles }, { workbench: 'ic', entitlementId }, account.userId, 'admin')
  await api(account.cookie, path, 201, { name: '新空间创作' })
  await api(account.cookie, '/v1/workspaces/' + workspace.id + '/entitlements', 404, { workbench: 'jm' })
  assert.partialDeepStrictEqual(await api(account.cookie, roles), {
    workbenches: [{ workbench: 'ic', members: [{ userId: account.userId, role: 'admin' }] }],
  })
}

async function protect(h: ModelHarness, c: Context, other: ActiveAccount) {
  const { admin, api } = c
  const path = '/v1/admin/platform-admins'
  await api(admin.cookie, path + '/' + admin.userId, 409, undefined, 'DELETE')
  await api(admin.cookie, path, 200, { email: other.email })
  const second = await signInForTest(h, other.email, permissionChangedPassword)
  assert.equal(second.status, 200)
  const results = await Promise.all([
    h.request(path + '/' + admin.userId, { method: 'DELETE', cookie: admin.cookie }),
    h.request(path + '/' + other.userId, { method: 'DELETE', cookie: second.cookie }),
  ])
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  )
}

function verifyMigrationAudit(h: ModelHarness, c: Context) {
  const events = h
    .output()
    .split('\n')
    .filter((line) => line.startsWith('{') && line.includes('"roles.assign"'))
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((event) => event.workspaceId === c.workspaceId && event.outcome === 'ok')
  assert.ok(events.length >= 12)
  assert.ok(events.every((event) => !('name' in event) && !('email' in event)))
  assert.ok(events.some((event) => event.role === 'admin' && event.targetUserId === c.account.userId))
}

function verifyAudit(h: ModelHarness, c: Context, member: ActiveAccount) {
  const lines = h
    .output()
    .split('\n')
    .filter((line) => line.includes('"roles.assign"') && line.startsWith('{'))
  const events = lines.map((line) => JSON.parse(line) as Record<string, unknown>)
  const entry = events.find(
    (row) => row.actorId === c.account.userId && row.targetUserId === member.userId && row.role === 'viewer',
  )
  assert.ok(entry)
  assert.partialDeepStrictEqual(entry, {
    before: 'member',
    workbench: 'ic',
    workspaceId: c.workspaceId,
    outcome: 'ok',
  })
  assert.ok(events.some((row) => row.actorId === c.account.userId && row.outcome === 'denied'))
  assert.ok(
    events.some(
      (row) =>
        row.actorId === c.account.userId && row.outcome === 'denied' && row.reason === 'identity_tampering',
    ),
  )
  assert.ok(!h.output().includes('forged-operator'))
  for (const secret of [c.admin.cookie, c.account.cookie, member.cookie, permissionChangedPassword])
    assert.ok(!h.output().includes(secret))
}

test('SH-ROLES 预览后切换，按本次开通独立授权', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const api = http(h)
  const admin = await harnessAdminSession(h)
  const sc = await h.newScenario('ic')
  const { workspaceId, account } = sc.group
  const roles = '/v1/workspaces/' + workspaceId + '/roles'
  const c = { api, admin, workspaceId, account, roles }
  const member = await h.addMember(sc)
  const viewer = await h.addViewer(sc)
  const manager = await h.addMember(sc)
  const other = await h.newScenario('ic')
  const outsider = other.group.account
  await api(account.cookie, projectsPath(other.group.workspaceId, 'ic'), 403)
  const project = await h.createProject(sc)
  const es = await migrate(c, outsider, member, viewer, manager)
  await api(account.cookie, projectsPath(workspaceId, 'ic') + '/' + project.id)
  await matrix(c, es, manager)
  const ic = es.find((e) => e.workbench === 'ic')
  assert.ok(ic)
  await boundaries(c, ic, member, outsider)
  await freshSpace(c)
  verifyMigrationAudit(h, c)
  verifyAudit(h, c, member)
  await protect(h, c, outsider)
})

test('SH-ROLES 同账号三台分权，付费提交、降级查单与撤权不越界', roleEffects)

test('QA-PROD-ACCESS 三台四角色读写、退出后的旧地址与拒绝副作用', async (t) => {
  const h = await startModelHarness({ platform: true })
  t.after(() => h.close())
  const db = await connectGeneratedClient('business', h.adminUrl)
  t.after(() => db.$disconnect())
  const api = http(h)
  const platform = await harnessAdminSession(h)
  const home = '/v1/workbench/workbenches'
  assert.partialDeepStrictEqual(await api(platform.cookie, home), { workspaces: [] })
  const kinds = { ic: 'workflow', cy: 'editing-style', jm: 'narration' }
  const oldPaths = []
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const sc = await h.newScenario(workbench)
    const { workspaceId, account } = sc.group
    const member = await h.addMember(sc)
    const viewer = await h.addViewer(sc)
    const projects = projectsPath(workspaceId, workbench)
    const root = projects.slice(0, -'/projects'.length)
    const project = projects + '/' + (await h.createProject(sc)).id
    oldPaths.push(project)
    const upload = { fileName: '合成.png', contentType: 'image/png', byteSize: 24 }
    const template = { kind: kinds[workbench], name: '共享模板', snapshot: { workbench, revision: 1 } }
    const effects = async () => ({
      rows: await snapshot(db, workspaceId),
      media: h.platform!.requests.length,
      requests: h.simulator.requests.length,
      operations: h.simulator.operations.length,
    })
    for (const [role, { cookie }] of [
      ['admin', account],
      ['member', member],
      ['viewer', viewer],
      ['platform', platform],
    ] as const) {
      const visible = role !== 'platform'
      const canWrite = role === 'admin' || role === 'member'
      if (visible)
        assert.partialDeepStrictEqual(await api(cookie, home), {
          workspaces: [
            { id: workspaceId, workbenches: [{ workbench, role, canWrite, canConfigure: role === 'admin' }] },
          ],
        })
      if (canWrite) {
        await api(cookie, projects, 201, { name: '合成创作' })
        await api(cookie, project + '/assets/uploads', 201, upload)
        await api(cookie, project + '/tasks', 201, jpegBody('access-' + workbench + '-' + role))
      }
      if (role === 'admin') await api(cookie, root + '/templates', 201, template)
      const before = await effects()
      for (const path of [project, project + '/assets', project + '/tasks', root + '/usage/summary']) {
        await api(cookie, path, visible ? 200 : 403)
      }
      if (!canWrite) {
        await api(cookie, projects, 403, { name: '拒绝创建' })
        await api(cookie, project + '/assets/uploads', 403, upload)
        await api(cookie, project + '/tasks', 403, jpegBody('reject-' + workbench + '-' + role))
      }
      if (role !== 'admin') await api(cookie, root + '/templates', 403, template)
      assert.deepEqual(await effects(), before, workbench + ' ' + role)
      if (visible) {
        await api(cookie, '/api/auth/sign-out', 200, undefined, 'POST')
        await api(cookie, project, 401)
        await api(cookie, projects, 401, { name: '失效写入' })
        assert.deepEqual(await effects(), before)
      }
    }
  }
  await api(platform.cookie, '/api/auth/sign-out', 200, undefined, 'POST')
  for (const path of oldPaths) await api(platform.cookie, path, 401)
})
