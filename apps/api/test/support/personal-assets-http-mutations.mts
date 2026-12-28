import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, saveCanvasDocument } from './canvas-http-client.mts'
import {
  fetchReadGrant,
  listPersonal,
  requestPersonal,
  sha256Hex,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
  type PersonalAssetReceipt,
} from './personal-assets-http-setup.mts'

type MutationBody = {
  entry?: PersonalAssetEntryView
  entries?: PersonalAssetEntryView[]
  reference?: { id: string; target: string; state: string }
  receipt: PersonalAssetReceipt
  outbox?: { drained: number; pending: number }
  edited?: string[]
  removed?: string[]
  missing?: Record<string, boolean>
}

type MutationEnv = {
  ctx: FlowContext
  cookie: string
  workspaceId: string
  platform: AssetsPlatformStub
  canvasId: string
  nodeOne: string
  nodeTwo: string
}

function bodyOf(response: { status: number; body: unknown; text: string }, status: number): MutationBody {
  assert.equal(response.status, status)
  return response.body as MutationBody
}

async function createText(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
): Promise<PersonalAssetEntryView> {
  const created = bodyOf(
    await requestPersonal(ctx, cookie, workspaceId, '/entries', {
      body: {
        kind: 'text',
        title: '场景一提示词',
        content: '窗边书桌',
        tags: ['场景', '室内'],
        category: '提示词',
        source: '手工',
        metadata: { model: 'synthetic' },
      },
    }),
    201,
  )
  assert.ok(created.entry)
  assert.equal(created.entry.kind, 'text')
  assert.equal(created.entry.content, '窗边书桌')
  assert.equal(created.entry.file, null)
  assert.equal(created.receipt.entryCount, 1)
  assert.equal(created.receipt.revision, 1)
  return created.entry
}

async function rejectInvalidInputs(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  baseline: PersonalAssetReceipt,
): Promise<void> {
  const unknown = await requestPersonal(ctx, cookie, workspaceId, '/entries', {
    body: { kind: 'text', title: 'x', content: 'y', unknown: true },
  })
  assert.equal(unknown.status, 400)
  assert.equal((unknown.body as { code: string }).code, 'PERSONAL_ASSET_INVALID_INPUT')
  const badKind = await requestPersonal(ctx, cookie, workspaceId, '/entries', {
    body: { kind: 'document', title: 'x' },
  })
  assert.equal(badKind.status, 400)
  const badMedia = await requestPersonal(ctx, cookie, workspaceId, '/entries', {
    body: {
      kind: 'image',
      title: '坏图',
      fileName: 'bad.png',
      contentType: 'image/png',
      contentBase64: 'not-base64%%',
    },
  })
  assert.equal(badMedia.status, 400)
  const listed = await listPersonal(ctx, cookie, workspaceId)
  assert.equal(listed.entries.length, 1)
  assert.deepEqual(listed.receipt, baseline)
}

async function createImage(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  platform: AssetsPlatformStub,
): Promise<{ entry: PersonalAssetEntryView; png: Buffer; receipt: PersonalAssetReceipt }> {
  const png = syntheticPng(11)
  const response = await requestPersonal(ctx, cookie, workspaceId, '/entries', {
    body: {
      kind: 'image',
      title: '合成图',
      fileName: 'mask.png',
      contentType: 'image/png',
      contentBase64: png.toString('base64'),
      width: 120,
      height: 80,
      tags: ['参考'],
      category: '参考图',
    },
  })
  const created = bodyOf(response, 201)
  assert.ok(created.entry)
  assert.equal(created.entry.file?.sha256, sha256Hex(png))
  assert.equal(created.entry.file?.width, 120)
  assert.equal(created.entry.file?.height, 80)
  assert.equal(created.receipt.entryCount, 2)
  const versionId = created.entry.assetVersionId!
  assert.equal(platform.isHeld(versionId, `personal-entry:${created.entry.id}`), true)
  // 图片内容不允许被当作文字内容更新。
  const invalidUpdate = await requestPersonal(
    ctx,
    cookie,
    workspaceId,
    `/entries/${created.entry.id}/update`,
    { body: { content: '不允许写入媒体内容' } },
  )
  assert.equal(invalidUpdate.status, 400)
  return { entry: created.entry, png, receipt: created.receipt }
}

type ReferencePair = {
  first: NonNullable<MutationBody['reference']>
  second: NonNullable<MutationBody['reference']>
}

async function addReferencePair(env: MutationEnv, image: PersonalAssetEntryView): Promise<ReferencePair> {
  const { ctx, cookie, workspaceId, platform, canvasId, nodeOne, nodeTwo } = env
  const versionId = image.assetVersionId!
  const targetOne = `canvas:${canvasId}:node:${nodeOne}`
  const targetTwo = `canvas:${canvasId}:node:${nodeTwo}`
  const first = bodyOf(
    await requestPersonal(ctx, cookie, workspaceId, `/entries/${image.id}/references`, {
      body: { target: targetOne },
    }),
    201,
  )
  assert.ok(first.reference)
  assert.equal(first.reference.state, 'active')
  const refHolder = `personal-ref:${first.reference.id}`
  assert.equal(platform.isHeld(versionId, refHolder), true)
  const duplicate = bodyOf(
    await requestPersonal(ctx, cookie, workspaceId, `/entries/${image.id}/references`, {
      body: { target: targetOne },
    }),
    200,
  )
  assert.equal(duplicate.reference?.id, first.reference.id)
  assert.deepEqual(duplicate.receipt, first.receipt)
  const second = bodyOf(
    await requestPersonal(ctx, cookie, workspaceId, `/entries/${image.id}/references`, {
      body: { target: targetTwo },
    }),
    201,
  )
  assert.ok(second.reference)
  const secondHolder = `personal-ref:${second.reference.id}`
  assert.deepEqual(
    platform.activeHolds(versionId).sort(),
    [`personal-entry:${image.id}`, refHolder, secondHolder].sort(),
  )
  return { first: first.reference, second: second.reference }
}

async function releaseFirstReference(
  env: MutationEnv,
  image: PersonalAssetEntryView,
  pair: ReferencePair,
): Promise<PersonalAssetReceipt> {
  const { ctx, cookie, workspaceId, platform, canvasId, nodeTwo } = env
  const versionId = image.assetVersionId!
  const firstHolder = `personal-ref:${pair.first.id}`
  const secondHolder = `personal-ref:${pair.second.id}`
  const released = bodyOf(
    await requestPersonal(
      ctx,
      cookie,
      workspaceId,
      `/entries/${image.id}/references/${pair.first.id}/delete`,
      { body: {} },
    ),
    200,
  )
  assert.equal(released.outbox?.pending, 0)
  assert.equal(platform.isHeld(versionId, firstHolder), false)
  assert.equal(platform.isHeld(versionId, secondHolder), true)
  const listed = await listPersonal(ctx, cookie, workspaceId)
  assert.deepEqual(
    listed.entries.find((entry) => entry.id === image.id)?.references.map((ref) => ref.target),
    [`canvas:${canvasId}:node:${nodeTwo}`],
  )
  const missing = await requestPersonal(ctx, cookie, workspaceId, '/entries/cae_missing/references', {
    body: { target: `canvas:${canvasId}:node:${nodeTwo}` },
  })
  assert.equal(missing.status, 404)
  return listed.receipt
}

async function exerciseReferences(
  env: MutationEnv,
  image: PersonalAssetEntryView,
): Promise<PersonalAssetReceipt> {
  const pair = await addReferencePair(env, image)
  return releaseFirstReference(env, image, pair)
}

async function exerciseSync(env: MutationEnv, textId: string, image: PersonalAssetEntryView): Promise<void> {
  const { ctx, cookie, workspaceId, platform } = env
  const versionId = image.assetVersionId!
  const synced = bodyOf(
    await requestPersonal(ctx, cookie, workspaceId, '/sync', {
      body: {
        edits: { [textId]: { title: '同步标题', tags: ['同步'] } },
        removed: [image.id],
        reportMissing: false,
      },
    }),
    200,
  )
  assert.deepEqual(synced.edited, [textId])
  assert.deepEqual(synced.removed, [image.id])
  assert.deepEqual(synced.missing, {})
  assert.equal(synced.receipt.entryCount, 1)
  assert.equal(synced.entries?.[0]?.title, '同步标题')
  assert.equal(synced.outbox?.pending, 0)
  assert.deepEqual(platform.activeHolds(versionId), [])
  const unknown = bodyOf(
    await requestPersonal(ctx, cookie, workspaceId, '/sync', {
      body: { edits: { cae_unknown: { title: '缺失' } }, removed: ['cae_unknown'], reportMissing: false },
    }),
    200,
  )
  assert.equal(unknown.missing?.cae_unknown, true)
  assert.equal(unknown.receipt.entryCount, 1)
  const grant = await fetchReadGrant(ctx, cookie, workspaceId, textId, 'preview')
  assert.equal(grant.status, 400)
}

async function createMutationEnv(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
): Promise<MutationEnv> {
  const { workspaceId } = workspace
  const cookie = workspace.account.cookie
  const group = {
    account: workspace.account,
    workspaceId,
    namespace: workspace.namespace,
    workbench: 'ic' as const,
  }
  const createdCanvas = await createCanvas(ctx, group, { name: '个人素材引用画布' })
  const nodeOne = randomUUID()
  const nodeTwo = randomUUID()
  const nodes = [nodeOne, nodeTwo].map((id, index) => ({
    id,
    type: 'text',
    title: `引用节点 ${index + 1}`,
    position: { x: 80 + index * 340, y: 80 },
    width: 288,
    height: 168,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: { content: `节点 ${index + 1}` },
  }))
  await saveCanvasDocument(ctx, group, {
    canvasId: createdCanvas.id,
    expectedVersion: createdCanvas.version,
    document: { ...createdCanvas.document, nodes },
  })
  return {
    ctx,
    cookie,
    workspaceId,
    platform,
    canvasId: createdCanvas.id,
    nodeOne,
    nodeTwo,
  }
}

async function updateTextEntry(
  ctx: FlowContext,
  workspaceId: string,
  cookie: string,
  textId: string,
): Promise<void> {
  const updated = bodyOf(
    await requestPersonal(ctx, cookie, workspaceId, `/entries/${textId}/update`, {
      body: {
        title: '场景二提示词',
        content: '窗边书桌与台灯',
        tags: ['场景', '夜景'],
        category: '场景',
      },
    }),
    200,
  )
  assert.equal(updated.entry?.title, '场景二提示词')
  assert.equal(updated.entry?.content, '窗边书桌与台灯')
  assert.equal(updated.receipt.revision, 2)
}

export async function runMutationScenario(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
): Promise<void> {
  const env = await createMutationEnv(ctx, platform, workspace)
  const { cookie, workspaceId } = env
  const text = await createText(ctx, cookie, workspaceId)
  const textCreated = await listPersonal(ctx, cookie, workspaceId)
  await rejectInvalidInputs(ctx, cookie, workspaceId, textCreated.receipt)
  await updateTextEntry(ctx, workspaceId, cookie, text.id)
  const image = await createImage(ctx, cookie, workspaceId, platform)
  await exerciseReferences(env, image.entry)
  await exerciseSync(env, text.id, image.entry)
  const missingUpdate = await requestPersonal(ctx, cookie, workspaceId, `/entries/${image.entry.id}/update`, {
    body: { title: '已删除' },
  })
  assert.equal(missingUpdate.status, 404)
}
