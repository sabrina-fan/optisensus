import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { editorStateOf, requestEditor, saveEditorRevision, type EditorGroup } from './editor-http-flow.mts'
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
  type DeliveryMedia,
  type ExportView,
  type HandoffResult,
} from './editor-delivery-fixtures.mts'

type DeliverySeed = {
  origin: Awaited<ReturnType<typeof createDeliveryGroup>>
  target: EditorGroup
  created: HandoffResult
  media: DeliveryMedia
}

async function seedMissingExportTarget(ctx: FlowContext): Promise<DeliverySeed> {
  const origin = await createDeliveryGroup(ctx, 'missing-export')
  const media = await deliveryMedia()
  const source = await uploadNewAsset(ctx, origin.group, origin.project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes: media.sourceMp4,
    name: '缺失测试源片',
    category: 'video',
    purpose: 'source',
  })
  const created = handoffResultOf(
    await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
      method: 'POST',
      body: handoffPayloadOf({
        kind: 'auto-edit',
        sourceId: 'missing-export-task',
        sourceTitle: '缺失素材任务',
        asset: source.asset,
        version: source.version,
        projectName: '缺失素材工程',
      }),
    }),
    201,
  )
  return { origin, target: targetEditorOf(origin.group, created), created, media }
}

async function prepareMissingExport(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  seed: DeliverySeed,
): Promise<{ firstExport: ExportView; zipBefore: Buffer }> {
  const image = await uploadNewAsset(ctx, seed.origin.group, seed.target.project, {
    fileName: 'replacement.png',
    contentType: 'image/png',
    bytes: seed.media.sourceImage,
    name: '缺失测试替换图',
    category: 'image',
    purpose: 'reference',
  })
  const saved = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 0,
    replacements: [
      { fromFrame: 12, toFrame: 24, assetId: image.asset.id, versionId: image.version.versionId },
    ],
    subtitles: [{ fromFrame: 0, toFrame: 12, text: '保留原稿字幕' }],
  })
  assert.equal(saved.status, 201)
  const firstExport = exportOf(
    await requestEditor(ctx, seed.origin.group, seed.target.project.id, '/exports', {
      method: 'POST',
      body: {},
    }),
    201,
  )
  for (const item of firstExport.items) assert.equal(item.status, 'ready')
  const zipBefore = await downloadExportItem(ctx, seed.origin.group, {
    projectId: seed.target.project.id,
    exportId: firstExport.id,
    itemId: itemOf(firstExport, 'project').id,
  })
  assert.equal(env.platform.markPendingDelete(image.version.versionId), true)
  return { firstExport, zipBefore: zipBefore.bytes }
}

async function assertMissingExportState(
  ctx: FlowContext,
  seed: DeliverySeed,
  firstExport: ExportView,
  zipBefore: Buffer,
): Promise<void> {
  const rejected = await requestEditor(ctx, seed.origin.group, seed.target.project.id, '/exports', {
    method: 'POST',
    body: {},
  })
  await errorOf(rejected, {
    status: 409,
    code: 'EXPORT_ASSET_MISSING',
    includes: '素材缺失',
  })
  const history = exportListOf(
    await requestEditor(ctx, seed.origin.group, seed.target.project.id, '/exports'),
  )
  assert.equal(history.length, 1)
  assert.equal(history[0]?.id, firstExport.id)
  const state = editorStateOf(await requestEditor(ctx, seed.origin.group, seed.target.project.id, ''), 200)
  assert.equal(state.currentRevision, 1)
  assert.equal(state.revisions.length, 2)
  assert.equal(state.active?.snapshot.subtitles[0]?.text, '保留原稿字幕')
  const handoffs = handoffListOf(
    await requestEditor(ctx, seed.origin.group, seed.origin.project.id, '/handoffs'),
  )
  assert.equal(handoffs.length, 1)
  assert.equal(handoffs[0]?.id, seed.created.handoff.id)
  const zipAfter = await downloadExportItem(ctx, seed.origin.group, {
    projectId: seed.target.project.id,
    exportId: firstExport.id,
    itemId: itemOf(firstExport, 'project').id,
  })
  assert.equal(zipAfter.status, 200)
  assert.deepEqual(zipAfter.bytes, zipBefore)
}

async function runMissingExportScenario(ctx: FlowContext, env: ApiHttpTestEnvironment): Promise<void> {
  const seed = await seedMissingExportTarget(ctx)
  const { firstExport, zipBefore } = await prepareMissingExport(ctx, env, seed)
  await assertMissingExportState(ctx, seed, firstExport, zipBefore)
}

async function seedMissingSource(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  media: DeliveryMedia,
): Promise<{
  origin: Awaited<ReturnType<typeof createDeliveryGroup>>
  source: Awaited<ReturnType<typeof uploadNewAsset>>
  payload: ReturnType<typeof handoffPayloadOf>
}> {
  const origin = await createDeliveryGroup(ctx, 'missing-handoff')
  const source = await uploadNewAsset(ctx, origin.group, origin.project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes: media.sourceMp4,
    name: '待清理源片',
    category: 'video',
    purpose: 'source',
  })
  assert.equal(env.platform.markPendingDelete(source.version.versionId), true)
  const payload = handoffPayloadOf({
    kind: 'auto-edit',
    sourceId: 'missing-handoff-task',
    sourceTitle: '源素材缺失任务',
    asset: source.asset,
    version: source.version,
  })
  return { origin, source, payload }
}

async function assertMissingSourceErrors(
  ctx: FlowContext,
  seed: Awaited<ReturnType<typeof seedMissingSource>>,
  media: DeliveryMedia,
): Promise<void> {
  const { origin, source, payload } = seed
  const missingSource = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    body: payload,
  })
  await errorOf(missingSource, {
    status: 409,
    code: 'HANDOFF_SOURCE_MISSING',
    includes: '源素材缺失',
  })
  const missingVersion = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    body: {
      ...payload,
      sourceId: 'missing-version-task',
      sourceAsset: { assetId: source.asset.id, versionId: 'av_missing_version' },
    },
  })
  await errorOf(missingVersion, { status: 409, code: 'HANDOFF_SOURCE_MISSING' })
  const imageOnly = await uploadNewAsset(ctx, origin.group, origin.project, {
    fileName: 'only.png',
    contentType: 'image/png',
    bytes: media.sourceImage,
    name: '仅图片素材',
    category: 'image',
    purpose: 'reference',
  })
  const unsupported = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    body: handoffPayloadOf({
      kind: 'auto-edit',
      sourceId: 'image-source-task',
      sourceTitle: '图片不能作为源片',
      asset: imageOnly.asset,
      version: imageOnly.version,
    }),
  })
  await errorOf(unsupported, { status: 422, code: 'HANDOFF_SOURCE_UNSUPPORTED' })
  const sourceProjects = await listedProjectIds(ctx, origin.group)
  assert.deepEqual(sourceProjects, [origin.project.id])
  const sourceHandoffs = handoffListOf(await requestEditor(ctx, origin.group, origin.project.id, '/handoffs'))
  assert.equal(sourceHandoffs.length, 0)
}

async function runMissingSourceScenario(ctx: FlowContext, env: ApiHttpTestEnvironment): Promise<void> {
  const media = await deliveryMedia()
  const seed = await seedMissingSource(ctx, env, media)
  await assertMissingSourceErrors(ctx, seed, media)
}

export async function runMissingAssetScenario(ctx: FlowContext, env: ApiHttpTestEnvironment): Promise<void> {
  await runMissingExportScenario(ctx, env)
  await runMissingSourceScenario(ctx, env)
}
