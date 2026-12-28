import assert from 'node:assert/strict'
import {
  assetsPath,
  createGroupProject,
  referenceOf,
  syntheticPng,
  uploadNewAsset,
} from './assets-http-flow.mts'
import { revReq, type RevTarget } from './edit-revision-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'

type Workspace = {
  currentRevision: { templateId: string; templateVersion: number }
  annotations: { id: string; attachments: { previewUrl: string | null }[] }[]
  availableAssets: { assetId: string; versionId: string }[]
}

function unavailable(response: { status: number; body: unknown }) {
  assert.equal(response.status, 409)
  assert.equal((response.body as { code: string }).code, 'EDIT_REVISION_ASSET_UNAVAILABLE')
}

async function shareFirstVersion(ctx: PermissionContext, target: RevTarget) {
  const { group, project } = target
  const home = await createGroupProject(ctx, group, '图像授权来源')
  const upload = (seed: number, assetId?: string) =>
    uploadNewAsset(ctx, group, home, {
      name: '批注图',
      fileName: 'capture.png',
      bytes: syntheticPng(seed),
      contentType: 'image/png',
      category: 'image',
      purpose: 'reference',
      ...(assetId ? { assetId } : {}),
    })
  const first = await upload(11)
  const assetId = first.asset.id
  const path = assetsPath(group, project.id) + '/' + assetId + '/references'
  const cookie = group.account.cookie
  const ref = referenceOf(await ctx.client.request(path, { method: 'POST', cookie, body: {} }), 201)
  assert.equal(ref.versionId, first.version.versionId)
  const second = await upload(12, assetId)
  return { assetId, path, cookie, ref, second }
}

async function readGrantState(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  annotationId: string,
  assetId: string,
) {
  const res = await revReq(ctx, target, editId, '/revisions')
  assert.equal(res.status, 200)
  const { workspace } = res.body as { workspace: Workspace }
  const ann = workspace.annotations.find((item) => item.id === annotationId)
  assert.ok(ann)
  return {
    preview: ann.attachments[0]!.previewUrl,
    versions: workspace.availableAssets.filter((a) => a.assetId === assetId).map((a) => a.versionId),
    ...workspace.currentRevision,
  }
}

function captureBody(assetId: string, versionId: string, sourceVersionId: string) {
  return {
    body: '共享图片批注',
    targetRevision: 1,
    targetFlowVersion: 3,
    attachments: [
      {
        id: 'shared-capture',
        kind: 'player_capture',
        assetId,
        versionId,
        sourceVersionId,
        seconds: '0.1',
        width: 160,
        height: 90,
      },
    ],
  }
}

async function checkWithdrawnCapture(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
  template: Workspace['currentRevision'],
  annotationId: string,
) {
  for (const choice of [{ includeCurrentFrames: true }, { visionMode: 'original' }])
    unavailable(
      await revReq(ctx, target, editId, '/patches/generate', {
        method: 'POST',
        body: {
          templateId: template.templateId,
          templateVersion: template.templateVersion,
          expectedRevision: 1,
          expectedFlowVersion: 3,
          idempotencyKey: 'withdrawn-capture-v2',
          profileKey: 'recipe-patch-vision',
          inputVersion: 2,
          ...choice,
          annotationIds: [annotationId],
          prompt: '按已保存批注修改标题',
        },
      }),
    )
}

export async function checkRevisionImageGrants(
  ctx: PermissionContext,
  target: RevTarget,
  input: { editId: string; finalOutputVersionId: string; assetId: string; assetVersionId: string },
) {
  const { assetId, path, cookie, ref, second } = await shareFirstVersion(ctx, target)
  const annotate = (versionId: string, imageId = assetId) =>
    revReq(ctx, target, input.editId, '/annotations', {
      method: 'POST',
      body: captureBody(imageId, versionId, input.finalOutputVersionId),
    })
  const saved = await annotate(ref.versionId)
  assert.equal(saved.status, 201)
  const { annotationId } = saved.body as { annotationId: string }
  const reopen = () => readGrantState(ctx, target, input.editId, annotationId, assetId)
  const active = await reopen()
  assert.ok(active.preview)
  unavailable(await annotate(second.version.versionId))
  assert.deepEqual(active.versions, [ref.versionId])
  const replace = (versionId: string) =>
    revReq(ctx, target, input.editId, '/patches/generate', {
      method: 'POST',
      body: {
        templateId: active.templateId,
        templateVersion: active.templateVersion,
        expectedRevision: 1,
        expectedFlowVersion: 3,
        idempotencyKey: 'denied-' + versionId,
        profileKey: 'recipe-patch-default',
        annotationIds: [],
        prompt: '第二轮替换新上传素材',
        replacementAsset: { assetId, versionId },
      },
    })
  unavailable(await replace(second.version.versionId))
  assert.equal((await ctx.client.request(path + '/' + ref.id, { method: 'DELETE', cookie })).status, 200)
  const detached = await reopen()
  assert.equal(detached.preview, null)
  assert.deepEqual(detached.versions, [])
  unavailable(await annotate(ref.versionId))
  unavailable(await replace(ref.versionId))
  await checkWithdrawnCapture(ctx, target, input.editId, active, annotationId)
  // 同一附件编号可以出现在不同批注中，不能把本项目图片链接借给已撤回的附件。
  assert.equal((await annotate(input.assetVersionId, input.assetId)).status, 201)
  assert.equal((await reopen()).preview, null)
}
