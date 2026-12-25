import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { editorStateOf, requestEditor, saveEditorRevision, type EditorGroup } from './editor-http-flow.mts'
import {
  createDeliveryGroup,
  deliveryMedia,
  exportOf,
  handoffListOf,
  handoffPayloadOf,
  handoffResultOf,
  listedProjectIds,
  targetEditorOf,
  type DeliveryMedia,
  type ExportView,
  type HandoffPayload,
  type HandoffResult,
} from './editor-delivery-fixtures.mts'
type Media = DeliveryMedia

import {
  SOURCE_TASK,
  assertExportOneFault,
  verifyDownloadsOne,
  verifyFailedRetry,
  verifyReExport,
} from './editor-delivery-http-auto-verify.mts'

type AutoSource = {
  origin: Awaited<ReturnType<typeof createDeliveryGroup>>
  media: Media
  payload: HandoffPayload
}

async function seedAutoSource(ctx: FlowContext): Promise<AutoSource> {
  const origin = await createDeliveryGroup(ctx, 'auto')
  const media = await deliveryMedia()
  const source = await uploadNewAsset(ctx, origin.group, origin.project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes: media.sourceMp4,
    name: '合成源成片',
    category: 'video',
    purpose: 'source',
  })
  const payload = handoffPayloadOf({
    kind: 'auto-edit',
    sourceId: SOURCE_TASK.id,
    sourceTitle: SOURCE_TASK.title,
    asset: source.asset,
    version: source.version,
    projectName: '自动剪辑成片工程',
  })
  return { origin, media, payload }
}

async function createAutoHandoff(ctx: FlowContext, source: AutoSource): Promise<HandoffResult> {
  const created = handoffResultOf(
    await requestEditor(ctx, source.origin.group, source.origin.project.id, '/handoffs', {
      method: 'POST',
      body: source.payload,
    }),
    201,
  )
  assert.equal(created.reused, false)
  assert.equal(created.handoff.sourceKind, 'auto-edit')
  assert.equal(created.handoff.sourceId, SOURCE_TASK.id)
  assert.equal(created.handoff.sourceTitle, SOURCE_TASK.title)
  assert.equal(created.handoff.sourceProjectId, source.origin.project.id)
  assert.equal(created.handoff.metadata.module, 'auto-edit')
  assert.equal(created.handoff.metadata.book, undefined)
  assert.equal(created.handoff.relation, 'source')
  assert.equal(created.project.name, '自动剪辑成片工程')
  assert.equal(created.editor.currentRevision, 0)
  assert.equal(created.editor.active?.snapshot.subtitles.length, 2)
  assert.equal(created.editor.active?.snapshot.source.asset.assetId, source.payload.sourceAsset.assetId)
  assert.equal(created.editor.active?.snapshot.audio.preserved, true)
  return created
}

async function assertAutoHandoffListed(
  ctx: FlowContext,
  origin: AutoSource['origin'],
  created: HandoffResult,
  target: EditorGroup,
): Promise<void> {
  const projectIds = await listedProjectIds(ctx, origin.group)
  assert.ok(projectIds.includes(origin.project.id))
  assert.ok(projectIds.includes(target.project.id))
  const sourceHandoffs = handoffListOf(await requestEditor(ctx, origin.group, origin.project.id, '/handoffs'))
  assert.equal(sourceHandoffs.length, 1)
  assert.equal(sourceHandoffs[0]?.relation, 'source')
  const targetHandoffs = handoffListOf(await requestEditor(ctx, origin.group, target.project.id, '/handoffs'))
  assert.equal(targetHandoffs.length, 1)
  assert.equal(targetHandoffs[0]?.relation, 'target')
  assert.equal(targetHandoffs[0]?.sourceId, SOURCE_TASK.id)
  assert.equal(targetHandoffs[0]?.id, created.handoff.id)
}

async function editAutoTarget(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  origin: AutoSource['origin'],
  target: EditorGroup,
  media: Media,
): Promise<ExportView> {
  const image = await uploadNewAsset(ctx, origin.group, target.project, {
    fileName: 'replacement.png',
    contentType: 'image/png',
    bytes: media.sourceImage,
    name: '替换图',
    category: 'image',
    purpose: 'reference',
  })
  const saved = await saveEditorRevision(ctx, target, {
    expectedRevision: 0,
    replacements: [
      { fromFrame: 12, toFrame: 24, assetId: image.asset.id, versionId: image.version.versionId },
    ],
    subtitles: [
      { fromFrame: 0, toFrame: 18, text: '改稿第一句' },
      { fromFrame: 24, toFrame: 36, text: '第二句' },
    ],
  })
  assert.equal(saved.status, 201, `保存修订失败: ${saved.text}`)
  const reloaded = editorStateOf(await requestEditor(ctx, origin.group, target.project.id, ''), 200)
  assert.equal(reloaded.currentRevision, 1)
  assert.equal(reloaded.active?.summary.replacementCount, 1)
  assert.equal(reloaded.active?.snapshot.subtitles[0]?.text, '改稿第一句')
  env.platform.failNext('writeComplete')
  const raw = exportOf(
    await requestEditor(ctx, origin.group, target.project.id, '/exports', { method: 'POST', body: {} }),
    201,
  )
  assertExportOneFault(raw)
  return raw
}

async function assertRepeatedAutoHandoff(
  ctx: FlowContext,
  source: AutoSource,
  created: HandoffResult,
  target: EditorGroup,
): Promise<void> {
  const repeated = handoffResultOf(
    await requestEditor(ctx, source.origin.group, source.origin.project.id, '/handoffs', {
      method: 'POST',
      body: source.payload,
    }),
    200,
  )
  assert.equal(repeated.reused, true)
  assert.equal(repeated.handoff.id, created.handoff.id)
  assert.equal(repeated.project.id, target.project.id)
  assert.equal(repeated.editor.currentRevision, 2)
  assert.equal(repeated.editor.revisions.length, 3)
  const finalProjects = await listedProjectIds(ctx, source.origin.group)
  assert.equal(finalProjects.length, 2)
}

export async function runAutoEditDeliveryScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
): Promise<void> {
  const source = await seedAutoSource(ctx)
  const created = await createAutoHandoff(ctx, source)
  const target = targetEditorOf(source.origin.group, created)
  await assertAutoHandoffListed(ctx, source.origin, created, target)
  const raw = await editAutoTarget(ctx, env, source.origin, target, source.media)
  const afterRetry = await verifyFailedRetry(ctx, target, raw)
  const firstBytes = await verifyDownloadsOne(ctx, source.origin.group, afterRetry.export1, source.media)
  const reopened = editorStateOf(await requestEditor(ctx, source.origin.group, target.project.id, ''), 200)
  assert.equal(reopened.currentRevision, 1)
  await verifyReExport(ctx, target, source.media, afterRetry.export1, firstBytes)
  await assertRepeatedAutoHandoff(ctx, source, created, target)
}
