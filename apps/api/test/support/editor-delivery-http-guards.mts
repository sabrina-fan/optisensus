import assert from 'node:assert/strict'
import { uploadNewAsset } from './assets-http-flow.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { requestEditor } from './editor-http-flow.mts'
import {
  createDeliveryGroup,
  deliveryMedia,
  downloadExportItem,
  errorOf,
  exportListOf,
  exportOf,
  handoffListOf,
  handoffPayloadOf,
  handoffResultOf,
  itemOf,
  listedProjectIds,
  targetEditorOf,
  viewerAccount,
  type HandoffPayload,
} from './editor-delivery-fixtures.mts'

type GuardSource = {
  origin: Awaited<ReturnType<typeof createDeliveryGroup>>
  payload: HandoffPayload
}

async function seedGuardSource(ctx: FlowContext): Promise<GuardSource> {
  const origin = await createDeliveryGroup(ctx, 'guards')
  const media = await deliveryMedia()
  const source = await uploadNewAsset(ctx, origin.group, origin.project, {
    fileName: 'guard-source.mp4',
    contentType: 'video/mp4',
    bytes: media.sourceMp4,
    name: '权限测试源片',
    category: 'video',
    purpose: 'source',
  })
  const payload = handoffPayloadOf({
    kind: 'auto-edit',
    sourceId: 'guard-task',
    sourceTitle: '权限测试任务',
    asset: source.asset,
    version: source.version,
  })
  return { origin, payload }
}

async function verifyAnonymousDenied(ctx: FlowContext, source: GuardSource): Promise<void> {
  const { origin, payload } = source
  const anonymousCases = [
    requestEditor(ctx, origin.group, origin.project.id, '/handoffs', { cookie: null }),
    requestEditor(ctx, origin.group, origin.project.id, '/exports', { cookie: null }),
    requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
      method: 'POST',
      cookie: null,
      body: payload,
    }),
    requestEditor(ctx, origin.group, origin.project.id, '/exports', {
      method: 'POST',
      cookie: null,
      body: {},
    }),
  ]
  for (const response of await Promise.all(anonymousCases)) {
    await errorOf(response, { status: 401, code: 'SESSION_REQUIRED' })
  }
}

async function verifyScopeDenied(ctx: FlowContext, source: GuardSource): Promise<void> {
  const { origin, payload } = source
  const ic = await createDeliveryGroup(ctx, 'guardic', 'ic')
  const icHandoff = await requestEditor(ctx, ic.group, ic.project.id, '/handoffs', {
    method: 'POST',
    body: payload,
  })
  await errorOf(icHandoff, { status: 403, code: 'DELIVERY_WORKBENCH_FORBIDDEN' })
  const icExports = await requestEditor(ctx, ic.group, ic.project.id, '/exports')
  await errorOf(icExports, { status: 403, code: 'DELIVERY_WORKBENCH_FORBIDDEN' })
  const other = await createDeliveryGroup(ctx, 'guardother')
  const foreign = await requestEditor(ctx, other.group, origin.project.id, '/handoffs')
  await errorOf(foreign, { status: 403, code: 'PROJECT_FORBIDDEN' })
  assert.ok(!foreign.text.includes(origin.group.namespace))
}

async function verifyInputDenied(ctx: FlowContext, source: GuardSource): Promise<void> {
  const { origin, payload } = source
  const tampered = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    body: { ...payload, workspaceId: origin.group.workspaceId },
  })
  await errorOf(tampered, { status: 400, code: 'DELIVERY_INVALID_INPUT' })
  const missingBook = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    body: { ...payload, sourceKind: 'book-draft' },
  })
  await errorOf(missingBook, { status: 400, code: 'DELIVERY_INVALID_INPUT' })
  const extraBook = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    body: { ...payload, bookId: 'book_not_allowed' },
  })
  await errorOf(extraBook, { status: 400, code: 'DELIVERY_INVALID_INPUT' })
  const uninitialized = await requestEditor(ctx, origin.group, origin.project.id, '/exports', {
    method: 'POST',
    body: {},
  })
  await errorOf(uninitialized, { status: 409, code: 'EXPORT_NOT_INITIALIZED' })
  assert.deepEqual(await listedProjectIds(ctx, origin.group), [origin.project.id])
  assert.equal(
    handoffListOf(await requestEditor(ctx, origin.group, origin.project.id, '/handoffs')).length,
    0,
  )
}

async function verifyViewerDeniedWrites(
  ctx: FlowContext,
  source: GuardSource,
  targetId: string,
  exportId: string,
  viewerCookie: string,
): Promise<void> {
  const { origin, payload } = source
  for (const suffix of ['', '/exports', '/handoffs']) {
    const read = await requestEditor(ctx, origin.group, targetId, suffix, { cookie: viewerCookie })
    assert.equal(read.status, 200)
  }
  const deniedHandoff = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    cookie: viewerCookie,
    body: { ...payload, sourceId: 'viewer-denied', sourceTitle: '查看者禁止交接' },
  })
  await errorOf(deniedHandoff, { status: 403, code: 'ROLE_FORBIDDEN' })
  const deniedExport = await requestEditor(ctx, origin.group, targetId, '/exports', {
    method: 'POST',
    cookie: viewerCookie,
    body: {},
  })
  await errorOf(deniedExport, { status: 403, code: 'ROLE_FORBIDDEN' })
  const deniedRetry = await requestEditor(
    ctx,
    origin.group,
    targetId,
    `/exports/${exportId}/items/exi_any/retry`,
    { method: 'POST', cookie: viewerCookie, body: {} },
  )
  await errorOf(deniedRetry, { status: 403, code: 'ROLE_FORBIDDEN' })
  const listed = await listedProjectIds(ctx, origin.group)
  assert.equal(listed.length, 2)
}

async function verifyTargetExportGuards(
  ctx: FlowContext,
  source: GuardSource,
  target: ReturnType<typeof targetEditorOf>,
): Promise<void> {
  const viewer = await viewerAccount(ctx, source.origin.group, 'guards')
  const rejectedExport = await requestEditor(ctx, source.origin.group, target.project.id, '/exports', {
    method: 'POST',
    body: { force: true },
  })
  await errorOf(rejectedExport, { status: 400, code: 'DELIVERY_INVALID_INPUT' })
  const exported = exportOf(
    await requestEditor(ctx, source.origin.group, target.project.id, '/exports', {
      method: 'POST',
      body: {},
    }),
    201,
  )
  for (const item of exported.items) assert.equal(item.status, 'ready')
  await verifyViewerDeniedWrites(ctx, source, target.project.id, exported.id, viewer.cookie)
  const viewerDownload = await downloadExportItem(ctx, source.origin.group, {
    projectId: target.project.id,
    exportId: exported.id,
    itemId: itemOf(exported, 'subtitle').id,
    cookie: viewer.cookie,
  })
  assert.equal(viewerDownload.status, 200)
  assert.ok(viewerDownload.bytes.length > 0)
}

async function verifyExportLookupErrors(
  ctx: FlowContext,
  source: GuardSource,
  target: ReturnType<typeof targetEditorOf>,
  exportId: string,
  videoItemId: string,
): Promise<void> {
  const { origin } = source
  const missingExport = await requestEditor(ctx, origin.group, target.project.id, '/exports/exp_missing')
  await errorOf(missingExport, { status: 404, code: 'EXPORT_NOT_FOUND' })
  const missingItem = await requestEditor(
    ctx,
    origin.group,
    target.project.id,
    `/exports/${exportId}/items/exi_missing/retry`,
    { method: 'POST', body: {} },
  )
  await errorOf(missingItem, { status: 404, code: 'EXPORT_ITEM_NOT_FOUND' })
  const missingDownload = await downloadExportItem(ctx, origin.group, {
    projectId: target.project.id,
    exportId,
    itemId: 'exi_missing',
  })
  await errorOf(missingDownload, { status: 404, code: 'EXPORT_ITEM_NOT_FOUND' })
  const alreadyReady = await requestEditor(
    ctx,
    origin.group,
    target.project.id,
    `/exports/${exportId}/items/${videoItemId}/retry`,
    { method: 'POST', body: {} },
  )
  await errorOf(alreadyReady, { status: 409, code: 'EXPORT_ITEM_ALREADY_READY' })
  const tamperedRetry = await requestEditor(
    ctx,
    origin.group,
    target.project.id,
    `/exports/${exportId}/items/${videoItemId}/retry`,
    { method: 'POST', body: { force: true } },
  )
  await errorOf(tamperedRetry, { status: 400, code: 'DELIVERY_INVALID_INPUT' })
  const crossProjectExport = await requestEditor(ctx, origin.group, origin.project.id, `/exports/${exportId}`)
  await errorOf(crossProjectExport, { status: 404, code: 'EXPORT_NOT_FOUND' })
}

async function verifyExportIsolation(
  ctx: FlowContext,
  source: GuardSource,
  target: ReturnType<typeof targetEditorOf>,
): Promise<void> {
  const { origin } = source
  const originExports = exportListOf(await requestEditor(ctx, origin.group, origin.project.id, '/exports'))
  assert.equal(originExports.length, 0)
  const targetHandoffs = handoffListOf(await requestEditor(ctx, origin.group, target.project.id, '/handoffs'))
  assert.equal(targetHandoffs.length, 1)
  assert.equal(targetHandoffs[0]?.relation, 'target')
  assert.deepEqual(await listedProjectIds(ctx, origin.group), [origin.project.id, target.project.id])
}

async function createGuardTarget(
  ctx: FlowContext,
  source: GuardSource,
): Promise<{
  target: ReturnType<typeof targetEditorOf>
  exported: ReturnType<typeof exportOf>
}> {
  const created = handoffResultOf(
    await requestEditor(ctx, source.origin.group, source.origin.project.id, '/handoffs', {
      method: 'POST',
      body: { ...source.payload, projectName: '权限测试交接工程' },
    }),
    201,
  )
  const target = targetEditorOf(source.origin.group, created)
  await verifyTargetExportGuards(ctx, source, target)
  const exported = exportListOf(
    await requestEditor(ctx, source.origin.group, target.project.id, '/exports'),
  )[0]
  assert.ok(exported)
  return { target, exported }
}

export async function runDeliveryGuardsScenario(ctx: FlowContext): Promise<void> {
  const source = await seedGuardSource(ctx)
  await verifyAnonymousDenied(ctx, source)
  await verifyScopeDenied(ctx, source)
  await verifyInputDenied(ctx, source)
  const { target, exported } = await createGuardTarget(ctx, source)
  await verifyExportLookupErrors(ctx, source, target, exported.id, itemOf(exported, 'video').id)
  await verifyExportIsolation(ctx, source, target)
}
