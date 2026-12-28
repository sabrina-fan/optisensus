import { staleDuringHold } from './edit-revision-layout-peer.mts'
import { checkLayout } from './edit-revision-layout.mts'
import { checkAutomatic } from './edit-revision-auto-frames.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import assert from 'node:assert/strict'
import { syntheticPng, uploadNewAsset } from './assets-http-flow.mts'
import { createLayoutFlow } from './edit-approval-http-flow.mts'
import { revReq, type RevTarget } from './edit-revision-http-flow.mts'
import { seedPatchVision } from './edit-revision-frames.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'

type Scenario = {
  ctx: PermissionContext
  proposalId: string
  target: RevTarget
  base: { profileKey: string }
  snapshot: { snapshotId: string; input: { asset: { versionId: string } } }
  submits: () => Mp005Simulator['requests']
  req: (path: string, body?: unknown) => Promise<{ status: number; body: unknown }>
}

async function manualImages(s: Scenario, post: (path: string, body: unknown) => ReturnType<typeof revReq>) {
  const {
    ctx,
    target: { group, project },
  } = s
  const upload = (seed: number) =>
    uploadNewAsset(ctx, group, project, {
      name: '合成图',
      fileName: 'image.png',
      bytes: syntheticPng(seed),
      contentType: 'image/png',
      category: 'image',
      purpose: 'reference',
    })
  const images = [await upload(18), await upload(19), await upload(20)]
  const annotate = async (index: number, sourceVersionId?: string) => {
    const img = images[index]!
    const result = await post('/annotations', {
      targetRevision: 1,
      targetFlowVersion: 1,
      body: '按图调整',
      attachments: [
        {
          id: 'figure-' + index,
          assetId: img.asset.id,
          versionId: img.version.versionId,
          width: 160,
          height: 90,
          ...(sourceVersionId
            ? { kind: 'player_capture', seconds: String(index + 1), sourceVersionId }
            : { kind: 'static' }),
        },
      ],
    })
    assert.equal(result.status, 201)
    return (result.body as { annotationId: string }).annotationId
  }
  const current = s.snapshot.input.asset.versionId
  const newer = await annotate(2, current)
  const old = await annotate(0, 'old-output')
  const still = await annotate(1)
  const annotationIds = [old, still, newer]
  return { images, annotationIds, current, extraId: await annotate(2) }
}

export async function checkOriginalVision(s: Scenario, env: ApiHttpTestEnvironment) {
  const sim = env.modelsSimulator!
  const { ctx, target } = s
  const { group } = target
  const profileKey = seedPatchVision(sim, group.namespace)
  const workspace = (await s.req('/revisions')).body as {
    workspace: { patchVisionVersion: number; patchInputVersion: number }
  }
  assert.equal(workspace.workspace.patchInputVersion, 2)
  assert.equal(workspace.workspace.patchVisionVersion, 1)
  const { editId } = await createLayoutFlow(ctx, target, s.snapshot.snapshotId, s.proposalId)
  const post = (path: string, body: unknown) => revReq(ctx, target, editId, path, { method: 'POST', body })
  const { images, annotationIds, current, extraId } = await manualImages(s, post)
  const generate = (extra = {}) =>
    post('/patches/generate', {
      ...s.base,
      profileKey,
      inputVersion: 2,
      visionMode: 'original',
      expectedFlowVersion: 1,
      idempotencyKey: 'original-manual',
      annotationIds,
      ...extra,
    })
  const before = s.submits().length
  for (const extra of [
    { inputVersion: undefined },
    { includeCurrentFrames: true },
    { includeCurrentFrames: false },
    { visionMode: 'other' },
    { profileKey: s.base.profileKey },
  ])
    assert.equal((await generate(extra)).status, 400)
  assert.equal((await generate({ annotationIds: [...annotationIds, extraId] })).status, 422)
  assert.equal(s.submits().length, before)
  const response = await generate()
  assert.equal(response.status, 201, response.text.slice(0, 120))
  checkOrder(s, images, current)
  assert.equal((await generate()).status, 200)
  assert.equal((await generate({ visionMode: undefined })).status, 409)
  assert.equal((await generate({ annotationIds: annotationIds.toReversed() })).status, 409)
  assert.equal(s.submits().length, before + 1)
  await checkAutomatic(env, { ...s, profileKey, editId, annotationIds })
  const retry = await createLayoutFlow(ctx, target, s.snapshot.snapshotId, s.proposalId)
  await staleDuringHold(env, { ...s, profileKey, editId: retry.editId, annotationIds: [] }, true)
  const next = await createLayoutFlow(ctx, target, s.snapshot.snapshotId, s.proposalId)
  await checkLayout(env, { ...s, profileKey, editId: next.editId, annotationIds: [] })
}

function checkOrder(s: Scenario, images: Awaited<ReturnType<typeof uploadNewAsset>>[], current: string) {
  const body = s.submits().at(-1)!.body as {
    input: { messages: { content: [{ text: string }, ...unknown[]] }[] }
  }
  const [text, ...pictures] = body.input.messages[1]!.content
  assert.deepEqual(
    pictures,
    images.map(({ version: v }) => ({
      type: 'image_asset',
      sample: { assetVersionId: v.versionId, digest: v.sha256, mediaType: v.contentType },
    })),
  )
  assert.ok(
    text.text.includes(
      '仅用于定位）：[{"image": 1, "seconds": 1, "version": "old-output"}, {"image": 3, "seconds": 3, "version": "' +
        current +
        '"}]',
    ),
  )
  assert.match(text.text, /"currentRevision":1/u)
  assert.match(text.text, /"isHistorical":true/u)
}
