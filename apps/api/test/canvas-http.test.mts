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
import { createCanvas, openCanvas } from './support/canvas-http-client.mts'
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
