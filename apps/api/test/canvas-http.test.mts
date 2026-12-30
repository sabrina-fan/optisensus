import './canvas-clipboard-http.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createActiveAccount, createWorkspace, grantEntitlement } from './support/permissions-http-flow.mts'
import { startCanvasApiHarness, type CanvasApiHarness } from './support/canvas-http-setup.mts'
import {
  verifyCanvasLifecycle,
  verifyCanvasRestored,
  type CanvasLifecycleState,
} from './support/canvas-http-lifecycle.mts'
import { verifyPackageRoundTrip, verifySameNameIndependent } from './support/canvas-http-package.mts'
import {
  verifyCrossWorkspaceDenial,
  verifyNamespaceRotationDenial,
  verifyTamperedInputs,
  verifyUnauthenticated,
  verifyViewerReadOnly,
  verifyWorkbenchAndEntitlementDenial,
} from './support/canvas-http-isolation.mts'
import { verifyConcurrentDocumentSaves, verifyConcurrentRenames } from './support/canvas-http-concurrency.mts'
import { canvasPath, createCanvas, listCanvases, openCanvas } from './support/canvas-http-client.mts'
import { canvasFixtureDocument } from './support/canvas-http-fixture.mts'

let harness: CanvasApiHarness
let ctx: FlowContext

async function createGroup(context: FlowContext, label: string): Promise<SyntheticGroup> {
  const account = await createActiveAccount(context, `ic001-${label}@example.test`, `IC001 ${label}`)
  const workspaceId = await createWorkspace(context, `IC-001 ${label} 空间`, account.email)
  const namespace = await grantEntitlement(context, account.cookie, workspaceId, 'ic')
  return { account, workspaceId, namespace, workbench: 'ic' }
}

before(async () => {
  harness = await startCanvasApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

test('IC-001 画布生命周期、乐观并发与重启恢复', async () => {
  const group = await createGroup(ctx, 'lifecycle')
  const state: CanvasLifecycleState = await verifyCanvasLifecycle(ctx, group)
  const restored = await harness.restart()
  ctx = restored
  await verifyCanvasRestored(ctx, group, state)
  await verifyConcurrentDocumentSaves(ctx, group)
  await verifyConcurrentRenames(ctx, group)
})

test('IC-001 同名独立、删除副本不改原件与包导入导出', async () => {
  const sameNameGroup = await createGroup(ctx, 'same-name')
  await verifySameNameIndependent(ctx, sameNameGroup)
  const packageGroup = await createGroup(ctx, 'package')
  await verifyPackageRoundTrip(ctx, packageGroup)
})

test('IC-001 跨空间、跨工作台、命名空间轮换与权限隔离', async () => {
  const group = await createGroup(ctx, 'access')
  const canvas = await createCanvas(ctx, group, {
    name: '访问控制画布',
    document: canvasFixtureDocument(),
  })
  await verifyUnauthenticated(ctx, group)
  await verifyCrossWorkspaceDenial(ctx)
  await verifyWorkbenchAndEntitlementDenial(ctx)
  await verifyNamespaceRotationDenial(ctx)
  await verifyViewerReadOnly(ctx, group, canvas)
  await verifyTamperedInputs(ctx, group, canvas)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
})

test('IC-001 未配置素材角色时，画布删除返回真实提交状态并且重启后版本只增加一次', async () => {
  const group = await createGroup(ctx, 'without-assets')
  const canvas = await createCanvas(ctx, group, { name: '隔离回收服务' })
  const suspended = await harness.restart({ withoutAssetRole: true })
  try {
    const response = await suspended.client.request(canvasPath(group, canvas.id), {
      method: 'DELETE',
      cookie: group.account.cookie,
      body: { expectedVersion: canvas.version },
    })
    const rows = await listCanvases(suspended, group, { includeDeleted: true })
    const stored = rows.find((row) => row.id === canvas.id)
    assert.equal(stored?.status, 'deleted')
    assert.equal(stored.version, canvas.version + 1)
    assert.equal(response.status, 200, response.text)
  } finally {
    ctx = await harness.restart()
  }
  const restored = await listCanvases(ctx, group, { includeDeleted: true })
  assert.equal(restored.find((row) => row.id === canvas.id)?.version, canvas.version + 1)
})

test('IC-DIR-SHOT 画布文档按 UTF-8 字节限流，超限或未登录不改版本，缩小后可重试', async () => {
  const group = await createGroup(ctx, 'shots')
  const prior = await createCanvas(ctx, group, { name: '导演台容量' })
  const path = canvasPath(group, prior.id) + '/document'
  const limit = 4 * 1024 * 1024 - 32 * 1024
  const json = JSON.stringify({ expectedVersion: prior.version, document: canvasFixtureDocument() })
  const put = (bytes: number, cookie: string) =>
    ctx.client.request(path, {
      method: 'PUT',
      cookie,
      headers: { 'Content-Type': 'application/json' },
      rawBody: Buffer.from(json + ' '.repeat(bytes - Buffer.byteLength(json))),
    })
  const over = await put(limit + 1, group.account.cookie)
  assert.equal(over.status, 413)
  assert.equal((over.body as { code: string }).code, 'FST_ERR_CTP_BODY_TOO_LARGE')
  assert.equal((await put(limit, '')).status, 401)
  assert.deepEqual(await openCanvas(ctx, group, prior.id), prior)
  const saved = await put(limit, group.account.cookie)
  assert.equal(saved.status, 200, saved.text)
  const reopened = await openCanvas(ctx, group, prior.id)
  assert.equal(reopened.version, prior.version + 1)
  assert.deepEqual(reopened.document, canvasFixtureDocument())
})
