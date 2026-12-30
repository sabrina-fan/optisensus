import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectGeneratedClient } from '@optisensus/database'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  listProjects,
  projectsPath,
  revokeEntitlement,
  updateMemberRole,
  type PermissionContext,
} from './permissions-http-flow.mts'
import {
  createSyntheticGroup,
  projectOf,
  sameNameProject,
  type SyntheticGroup,
} from './projects-http-flow.mts'

const idempotencyKey = '16ae357c-e410-4616-aba7-57147f563550'
const intent = { name: sameNameProject, idempotencyKey }

function projects(ctx: PermissionContext, group: SyntheticGroup) {
  const {
    workspaceId,
    workbench,
    account: { cookie },
  } = group
  const path = projectsPath(workspaceId, workbench)
  return {
    post: (body: unknown = intent) => ctx.client.request(path, { method: 'POST', cookie, body }),
    list: async () => (await listProjects(ctx, cookie, workspaceId, workbench)).projects,
    patch: (id: string, body: unknown) =>
      ctx.client.request(`${path}/${id}`, { method: 'PATCH', cookie, body }),
  }
}

async function gatewayAfterCommit(request: () => Promise<{ status: number }>) {
  const upstream = await request()
  assert.equal(upstream.status, 201)
  return new Response(null, { status: 502 })
}

async function checkRetry(ctx: PermissionContext, workbench: SyntheticGroup['workbench']) {
  const group = await createSyntheticGroup(ctx, 'lost-' + workbench, workbench)
  const api = projects(ctx, group)
  assert.equal((await gatewayAfterCommit(api.post)).status, 502)
  const committed = await api.list()
  assert.equal(committed.length, 1)
  const retry = await api.post()
  const recovered = projectOf(retry, 201)
  assert.deepEqual(recovered, committed[0])
  assert.deepEqual(Object.keys(recovered).sort(), ['canWrite', 'id', 'name', 'updatedAt', 'version'])
  assert.deepEqual(retry.body, { status: 'ok', project: recovered })
  assert.equal(retry.text.includes(idempotencyKey), false)
  assert.deepEqual(await api.list(), committed)
  assert.equal(ctx.output().includes(idempotencyKey), false)
}

async function checkKeys(ctx: PermissionContext) {
  const api = projects(ctx, await createSyntheticGroup(ctx, 'keys', 'jm'))
  for (const key of [
    null,
    42,
    {},
    [],
    '',
    'a'.repeat(15),
    'a'.repeat(97),
    '中文' + idempotencyKey,
    ' ' + idempotencyKey,
    idempotencyKey + '.',
  ]) {
    assert.equal((await api.post({ ...intent, idempotencyKey: key })).status, 400)
  }
  assert.equal((await api.post({ ...intent, ownerNamespace: 'forged' })).status, 400)
  assert.deepEqual(await api.list(), [])
  const ids = new Set<string>()
  for (const key of ['_A-b'.repeat(4), 'Z'.repeat(96), undefined, undefined]) {
    const request = () => api.post({ name: sameNameProject, idempotencyKey: key })
    const created = projectOf(await request(), 201)
    if (key) assert.deepEqual(projectOf(await request(), 201), created)
    ids.add(created.id)
  }
  assert.equal(ids.size, 4)
  assert.equal((await api.list()).length, 4)
}

async function checkScopes(ctx: PermissionContext) {
  const group = await createSyntheticGroup(ctx, 'scope', 'ic')
  const { workspaceId, account, workbench } = group
  const api = projects(ctx, group)
  const original = projectOf(await api.post(), 201)
  const member = await createActiveAccount(ctx, 'intent-member@example.test', '成员')
  await inviteMember(ctx, account.cookie, workspaceId, member.email, 'member')
  const other = projects(ctx, { ...group, account: member })
  const second = projectOf(await other.post(), 201)
  assert.deepEqual(projectOf(await other.post(), 201), second)
  await updateMemberRole(ctx, account.cookie, workspaceId, member.userId, 'viewer')
  assert.equal((await other.post()).status, 403)
  assert.equal((await other.post({ ...intent, name: '另一个' })).status, 403)
  assert.equal((await api.list()).length, 2)
  await grantEntitlement(ctx, account.cookie, workspaceId, 'cy')
  const cy = projectOf(await projects(ctx, { ...group, workbench: 'cy' }).post(), 201)
  const space = await createWorkspace(ctx, '独立意图空间', account.email)
  await grantEntitlement(ctx, account.cookie, space, workbench)
  const another = projectOf(await projects(ctx, { ...group, workspaceId: space }).post(), 201)
  assert.deepEqual(projectOf(await api.post(), 201), original)
  await revokeEntitlement(ctx, account.cookie, workspaceId, workbench)
  assert.equal((await api.post()).status, 403)
  await grantEntitlement(ctx, account.cookie, workspaceId, workbench)
  const reopened = projectOf(await api.post(), 201)
  assert.equal(new Set([original, second, cy, another, reopened].map((p) => p.id)).size, 5)
  assert.deepEqual(await api.list(), [reopened])
}

async function deleteProject(url: string, group: SyntheticGroup, id: string) {
  const { projectOperations } = (await import(
    new URL('../../dist/access-project-store.js', import.meta.url).href
  )) as typeof import('../../src/access-project-store.ts')
  const db = await connectGeneratedClient('business', url)
  try {
    assert.equal(
      await projectOperations(db).deleteProject(group.workspaceId, group.workbench, group.namespace, id),
      true,
    )
  } finally {
    await db.$disconnect()
  }
}

export function registerProjectIntentTests(
  context: () => PermissionContext,
  restart: () => Promise<void>,
  url: () => string,
) {
  for (const wb of ['ic', 'cy', 'jm'] as const) {
    test(`SH-001 ${wb} 无键 502 后再次同名请求仍独立创建`, async () => {
      const api = projects(context(), await createSyntheticGroup(context(), 'legacy-' + wb, wb))
      const post = () => api.post({ name: sameNameProject })
      assert.equal((await gatewayAfterCommit(post)).status, 502)
      const first = await api.list()
      assert.equal(first.length, 1)
      const second = projectOf(await post(), 201)
      assert.notEqual(second.id, first[0]!.id)
      assert.equal((await api.list()).length, 2)
    })
    test(`SH-001 ${wb} 上游已创建但网关合成 502，原键重试仅回读`, () => checkRetry(context(), wb))
  }
  test('SH-001 键边界与同名独立创建', () => checkKeys(context()))
  test('SH-001 每次复核权限，账号、空间、工作台和重新开通隔离', () => checkScopes(context()))
  test('SH-001 异名并发争用同键只接受一个原意图', async () => {
    const api = projects(context(), await createSyntheticGroup(context(), 'collision', 'ic'))
    const inputs = [intent, { ...intent, name: '不同名称' }]
    const responses = await Promise.all(inputs.map((input) => api.post(input)))
    assert.deepEqual(
      responses.map((response) => response.status).sort((a, b) => a - b),
      [201, 409],
    )
    const winner = responses.findIndex((response) => response.status === 201)
    const project = projectOf(responses[winner]!, 201)
    assert.equal(project.name, inputs[winner]!.name)
    assert.deepEqual(projectOf(await api.post(inputs[winner]), 201), project)
    assert.equal((await api.post(inputs[1 - winner])).status, 409)
    assert.deepEqual(await api.list(), [project])
  })
  test('SH-001 并发原键仅创建一次，重启后保留原意图，改名不覆盖、删除不复建', async () => {
    const group = await createSyntheticGroup(context(), 'durable', 'cy')
    const api = projects(context(), group)
    const [a, b] = await Promise.all([api.post(), api.post()])
    const created = projectOf(a, 201)
    assert.deepEqual(projectOf(b, 201), created)
    assert.deepEqual(await api.list(), [created])
    assert.equal((await api.patch(created.id, intent)).status, 400)
    const renamed = projectOf(await api.patch(created.id, { name: '新名字' }))
    assert.equal(renamed.version, 2)
    await restart()
    const resumed = projects(context(), group)
    assert.deepEqual(projectOf(await resumed.post(), 201), renamed)
    const conflict = await resumed.post({ ...intent, name: renamed.name })
    assert.equal(conflict.status, 409)
    assert.equal((conflict.body as { code: string }).code, 'PROJECT_CREATE_CONFLICT')
    assert.equal(conflict.text.includes(created.id), false)
    assert.deepEqual(await resumed.list(), [renamed])
    await deleteProject(url(), group, created.id)
    const deleted = await resumed.post()
    assert.equal(deleted.status, 409)
    assert.equal((deleted.body as { code: string }).code, 'PROJECT_CREATE_DELETED')
    assert.deepEqual(await resumed.list(), [])
  })
}
