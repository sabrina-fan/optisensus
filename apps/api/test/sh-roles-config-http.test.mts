import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { harnessAdminSession } from './support/platform-admin-http.mts'
import { authorized, entryBody } from './support/gallery-http-fixtures.mts'
import { galleryPath } from './support/gallery-http-client.mts'
import {
  createCanvas,
  createTemplate,
  documentWithConfig,
  imageWorkflowsPath,
} from './support/ic-006-image-workflow-support.mts'

function post(h: ModelHarness, cookie: string, path: string, body: Record<string, unknown>) {
  return h.request(path, { method: 'POST', cookie, body })
}

test('SH-ROLES 普通用户可以查看图鉴，不能用图鉴入口改共享模板', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  h.setEnv({
    OPTISENSUS_IMPORTS_DATABASE_URL: h.space.runtimeEnv.OPTISENSUS_IMPORTS_DATABASE_URL,
    OPTISENSUS_GALLERY_DATABASE_URL: h.space.runtimeEnv.OPTISENSUS_GALLERY_DATABASE_URL,
  })
  await h.restart()
  const sc = await h.newScenario('cy')
  const manager = sc.group.account.cookie
  const { cookie } = await h.addMember(sc)
  const base = galleryPath(sc.group)
  const source = entryBody({
    entryKey: 'OPUS-001',
    library: 'opus',
    name: '合成参考',
    family: 'OPUS',
    note: '合成',
    coverSource: 'source',
    previewSource: 'source',
    authorization: authorized('LIC-OPUS-001'),
  })
  const seeded = await post(h, manager, base + '/entries', source)
  assert.equal(seeded.status, 201, seeded.text)
  const path = base + '/templates'
  const body = { name: '可复用样式', entryId: 'OPUS-001' }
  const created = await post(h, manager, path, body)
  assert.equal(created.status, 201, created.text)
  const { template } = created.body as { template: { templateId: string } }
  const item = path + '/' + template.templateId
  const before = await h.request(path, { cookie })
  assert.equal(before.status, 200)
  const denied = await Promise.all([
    post(h, cookie, base + '/entries', { ...source, entryKey: 'OPUS-002' }),
    post(h, cookie, path, { ...body, name: '越权新建' }),
    post(h, cookie, item + '/update', { expectedVersion: 1, entryId: 'OPUS-001' }),
    post(h, cookie, item + '/retire', { expectedVersion: 1 }),
  ])
  assert.deepEqual(
    denied.map((r) => r.status),
    [403, 403, 403, 403],
  )
  assert.deepEqual((await h.request(path, { cookie })).body, before.body)
  assert.equal(
    (await post(h, manager, item + '/update', { expectedVersion: 1, entryId: 'OPUS-001' })).status,
    200,
  )
  assert.equal((await post(h, manager, item + '/retire', { expectedVersion: 2 })).status, 200)
})

test('SH-ROLES 普通用户不能改 IC 工作流节点映射，拒绝不占用画布版本', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const sc = await h.newScenario('ic')
  const { cookie } = await h.addMember(sc)
  const project = await h.createProject(sc)
  const template = await createTemplate(h, sc, '授权模板')
  const canvas = await createCanvas(
    h,
    sc,
    '授权画布',
    documentWithConfig({ profileKey: 'image-default', parameters: {}, aspectRatio: '16:9' }),
  )
  const path = imageWorkflowsPath(sc, project.id) + '/bindings'
  const body = {
    templateId: template.templateId,
    templateVersion: 1,
    canvasId: canvas.id,
    nodeId: 'config-node',
    expectedCanvasVersion: canvas.version,
  }
  const before = await h.request(path, { cookie })
  assert.equal(before.status, 200)
  const denied = await post(h, cookie, path, body)
  assert.equal(denied.status, 403, denied.text)
  assert.deepEqual((await h.request(path, { cookie })).body, before.body)
  const accepted = await post(h, sc.group.account.cookie, path, body)
  assert.equal(accepted.status, 201, accepted.text)
})

test('SH-ROLES 管理员按姓名核对授权且看不到邮箱，撤权后成员从本台列表消失', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const admin = await harnessAdminSession(h)
  const sc = await h.newScenario('ic')
  const manager = sc.group.account
  const member = await h.addMember(sc)
  const path = '/v1/workspaces/' + sc.group.workspaceId + '/roles'
  const opened = await post(h, admin.cookie, path + '/opening', { workbench: 'cy', entitlementId: null })
  assert.equal(opened.status, 200, opened.text)
  const { entitlementId } = opened.body as { entitlementId: string }
  const assign = async (userId: string, role: 'admin' | 'member' | null) => {
    const result = await post(h, admin.cookie, path + '/assign', {
      workbench: 'cy',
      entitlementId,
      userId,
      role,
    })
    assert.equal(result.status, 200, result.text)
  }
  type Row = { userId: string; name: string; role: string }
  type Opening = { workbench: string; entitlementId: string; members: Row[] }
  const read = async (cookie: string) => {
    const result = await h.request(path, { cookie })
    assert.equal(result.status, 200, result.text)
    assert.ok(!result.text.includes(member.email))
    const { workbenches } = result.body as { workbenches: Opening[] }
    const cy = workbenches.find((w) => w.workbench === 'cy')
    assert.ok(cy)
    assert.equal(cy.entitlementId, entitlementId)
    return cy.members.find((row) => row.userId === member.userId)
  }
  await assign(manager.userId, 'admin')
  assert.equal(await read(manager.cookie), undefined)
  await assign(member.userId, 'member')
  const expected = { userId: member.userId, name: '模型成员', role: 'member' }
  assert.deepEqual(await read(admin.cookie), expected)
  assert.deepEqual(await read(manager.cookie), expected)
  assert.equal((await h.request(path, { cookie: member.cookie })).status, 403)
  await assign(member.userId, null)
  assert.equal(await read(admin.cookie), undefined)
  assert.equal(await read(manager.cookie), undefined)
})
