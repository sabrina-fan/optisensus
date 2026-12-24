import assert from 'node:assert/strict'
import { createGroupProject, syntheticPng, uploadNewAsset, type UploadedAsset } from './assets-http-flow.mts'
import type { AssetTestContext } from './assets-http-scenarios.mts'
import { createSyntheticGroup } from './projects-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import {
  assertDraftFailure,
  assertNoDraftLeak,
  createDraft,
  draftGrant,
  draftsPath,
  readDraft,
  readGrantRequestCount,
  reconcileDraft,
  postDraftAction,
  saveVersion,
  type DraftGrantResult,
  type DraftTarget,
  type DraftView,
} from './drafts-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'

export function draftTarget(s: DraftScenario, project: ProjectIdentity): DraftTarget {
  return { ctx: s.ctx, group: s.group, project }
}

export type DraftScenario = {
  ctx: AssetTestContext
  platform: AssetsPlatformStub
  group: SyntheticGroup
  project1: ProjectIdentity
  project2: ProjectIdentity
}

export async function prepareDraftScenario(
  ctx: AssetTestContext,
  platform: AssetsPlatformStub,
  label: string,
): Promise<DraftScenario> {
  const group = await createSyntheticGroup(ctx, label, 'ic')
  const project1 = await createGroupProject(ctx, group, `${label} 主项目`)
  const project2 = await createGroupProject(ctx, group, `${label} 补登项目`)
  return { ctx, platform, group, project1, project2 }
}

export async function uploadDraftAsset(
  s: DraftScenario,
  project: ProjectIdentity,
  input: { seed: number; fileName: string; name: string },
): Promise<UploadedAsset> {
  return uploadNewAsset(s.ctx, s.group, project, {
    fileName: input.fileName,
    bytes: syntheticPng(input.seed),
    name: input.name,
    category: 'image',
    purpose: 'reference',
  })
}

export function forbidden(s: DraftScenario, extra: readonly string[] = []): string[] {
  return [s.group.namespace, s.group.workspaceId, s.group.account.userId, ...extra]
}

async function createOfflinePendingDraft(s: DraftScenario, asset: UploadedAsset): Promise<DraftView> {
  s.platform.failNext('hold')
  const { response, draft } = await createDraft(draftTarget(s, s.project2), {
    title: '离线草稿',
    text: '第一版文字',
    references: [{ assetId: asset.asset.id }],
  })
  assertNoDraftLeak(response, forbidden(s))
  assert.equal(draft.currentVersion, 1)
  assert.equal(draft.title, '离线草稿')
  assert.equal(draft.referenceCount, 1)
  assert.equal(draft.references[0]?.state, 'pending_hold')
  assert.equal(draft.references[0]?.publishable, false)
  assert.equal(draft.publishable, false)
  assert.equal(draft.renderable, false)
  assert.equal(draft.pendingReferenceCount, 1)
  assert.equal(draft.authorization.state, 'active')
  assert.ok(
    !s.platform.activeHolds(asset.version.versionId).includes(`ref:${draft.references[0]!.referenceId}`),
  )
  return draft
}

async function saveOfflineSecondVersion(
  s: DraftScenario,
  draft: DraftView,
  asset: UploadedAsset,
): Promise<DraftView> {
  const saved = await saveVersion(draftTarget(s, s.project2), draft.draftId, {
    title: '离线草稿·第二版',
    text: '第二版文字',
    references: [{ assetId: asset.asset.id }],
  })
  assert.equal(saved.draft.currentVersion, 2)
  assert.equal(saved.draft.title, '离线草稿·第二版')
  assert.equal(saved.draft.references.length, 1)
  assert.equal(saved.draft.references[0]?.referenceId, draft.references[0]?.referenceId)
  assert.equal(saved.draft.references[0]?.state, 'pending_hold')
  assert.deepEqual(
    saved.draft.versions.map((version) => [version.version, version.text]),
    [
      [2, '第二版文字'],
      [1, '第一版文字'],
    ],
  )
  return saved.draft
}

async function pendingBlocksPublishAndRender(s: DraftScenario, draftId: string): Promise<void> {
  const requestsBefore = s.platform.requests.length
  const publish = await postDraftAction(draftTarget(s, s.project2), draftId, 'publish')
  assertDraftFailure(publish, 409, 'REFERENCE_PENDING_CONFIRMATION', forbidden(s))
  const render = await postDraftAction(draftTarget(s, s.project2), draftId, 'render-requests', {
    body: { requestKey: 'pending-render' },
  })
  assertDraftFailure(render, 409, 'REFERENCE_PENDING_CONFIRMATION', forbidden(s))
  assert.equal(s.platform.requests.length, requestsBefore, '未确认引用不得发布或渲染，也不应调用中台')
  const read = await readDraft(draftTarget(s, s.project2), draftId)
  assert.equal(read.draft?.renderRequests.length, 0)
  assert.equal(read.draft?.status, 'draft')
}

async function replayOutboxIdempotently(
  s: DraftScenario,
  draft: DraftView,
  asset: UploadedAsset,
): Promise<void> {
  const holder = `ref:${draft.references[0]!.referenceId}`
  const eventsBefore = s.platform.holdEvents.length
  const first = await reconcileDraft(draftTarget(s, s.project2), draft.draftId)
  assert.deepEqual(first.outbox, { drained: 1, pending: 0 })
  assert.equal(first.draft.references[0]?.state, 'active')
  assert.equal(first.draft.publishable, true)
  assert.ok(s.platform.activeHolds(asset.version.versionId).includes(holder))
  const activeEvents = s.platform.holdEvents
    .slice(eventsBefore)
    .filter((event) => event.versionId === asset.version.versionId && event.holderId === holder)
  assert.deepEqual(
    activeEvents.map((event) => [event.action, event.outcome]),
    [['acquire', 'active']],
  )
  const requestsAfterFirst = s.platform.requests.length
  const second = await reconcileDraft(draftTarget(s, s.project2), draft.draftId)
  assert.deepEqual(second.outbox, { drained: 0, pending: 0 })
  assert.equal(s.platform.holdEvents.length, eventsBefore + activeEvents.length)
  assert.equal(s.platform.requests.length, requestsAfterFirst, '重复恢复不得重复登记或调用中台')
  assert.equal(second.draft.references[0]?.referenceId, draft.references[0]?.referenceId)
  const list = await s.ctx.client.request(draftsPath(s.group, s.project2), {
    cookie: s.group.account.cookie,
  })
  assert.equal(list.status, 200)
  assert.equal((list.body as { drafts: DraftView[] }).drafts.length, 1)
}

async function publishAndRender(s: DraftScenario, draftId: string): Promise<DraftView> {
  const publishedResponse = await postDraftAction(draftTarget(s, s.project2), draftId, 'publish', {
    expectedStatus: 200,
  })
  const published = (publishedResponse.body as { draft: DraftView }).draft
  assert.equal(published.status, 'published')
  assert.equal(published.publishedVersion, 2)
  assert.ok(published.publishedAt)
  const first = await postDraftAction(draftTarget(s, s.project2), draftId, 'render-requests', {
    body: { requestKey: 'render-1' },
    expectedStatus: 201,
  })
  const firstRequest = (first.body as { renderRequest: { requestId: string } }).renderRequest
  const retry = await postDraftAction(draftTarget(s, s.project2), draftId, 'render-requests', {
    body: { requestKey: 'render-1' },
    expectedStatus: 200,
  })
  const retryRequest = (retry.body as { renderRequest: { requestId: string } }).renderRequest
  assert.equal(retryRequest.requestId, firstRequest.requestId)
  const detail = (await readDraft(draftTarget(s, s.project2), draftId)).draft
  assert.equal(detail?.renderRequests.length, 1)
  return detail!
}

async function verifyExistingRefOfflineSave(s: DraftScenario, asset: UploadedAsset): Promise<void> {
  const requestsBefore = s.platform.requests.length
  const { draft } = await createDraft(draftTarget(s, s.project1), {
    title: '已持有引用离线草稿',
    text: '无需调用中台的文字',
    references: [{ assetId: asset.asset.id }],
  })
  assert.equal(draft.references[0]?.state, 'active')
  assert.equal(draft.references[0]?.referenceId, asset.reference.id)
  assert.equal(draft.publishable, true)
  assert.equal(s.platform.requests.length, requestsBefore, '已持有引用离线保存不应调用中台')
}

export async function verifyOfflineSaveAndReplay(s: DraftScenario): Promise<void> {
  const asset = await uploadDraftAsset(s, s.project1, {
    seed: 31,
    fileName: '离线素材.png',
    name: '离线素材',
  })
  await verifyExistingRefOfflineSave(s, asset)
  const created = await createOfflinePendingDraft(s, asset)
  const saved = await saveOfflineSecondVersion(s, created, asset)
  await pendingBlocksPublishAndRender(s, saved.draftId)
  await replayOutboxIdempotently(s, saved, asset)
  await publishAndRender(s, saved.draftId)
}

async function readDraftGrantBytes(grant: DraftGrantResult): Promise<Buffer> {
  const fetched = await fetch(grant.body.grant.url, { method: 'GET' })
  assert.equal(fetched.status, 200)
  return Buffer.from(await fetched.arrayBuffer())
}

async function verifyGrantsRoundTrip(
  s: DraftScenario,
  draftId: string,
  referenceId: string,
  asset: UploadedAsset,
): Promise<void> {
  const playback = await draftGrant(draftTarget(s, s.project1), draftId, 'playback-grants', referenceId)
  assert.equal(playback.body.grant.purpose, 'preview')
  assert.equal(playback.body.grant.method, 'GET')
  assert.deepEqual(await readDraftGrantBytes(playback), asset.bytes)
  const download = await draftGrant(draftTarget(s, s.project1), draftId, 'download-grants', referenceId)
  assert.equal(download.body.grant.purpose, 'transfer')
  assert.deepEqual(await readDraftGrantBytes(download), asset.bytes)
}

async function verifyExpiredPauses(s: DraftScenario, draftId: string, referenceId: string): Promise<void> {
  await new Promise((resolveWait) => setTimeout(resolveWait, 2200))
  const before = readGrantRequestCount(s.platform)
  const playback = await postDraftAction(draftTarget(s, s.project1), draftId, 'playback-grants', {
    body: { referenceId },
  })
  assertDraftFailure(playback, 409, 'AUTHORIZATION_EXPIRED', forbidden(s))
  const download = await postDraftAction(draftTarget(s, s.project1), draftId, 'download-grants', {
    body: { referenceId },
  })
  assertDraftFailure(download, 409, 'AUTHORIZATION_EXPIRED', forbidden(s))
  assert.equal(readGrantRequestCount(s.platform), before, '授权过期时应暂停且不向中台申请短时授权')
  const detail = (await readDraft(draftTarget(s, s.project1), draftId)).draft
  assert.equal(detail?.authorization.state, 'expired')
  assert.equal(detail?.authorization.playbackPaused, true)
  assert.equal(detail?.authorization.downloadPaused, true)
  assert.equal(detail?.publishable, false)
  const publish = await postDraftAction(draftTarget(s, s.project1), draftId, 'publish')
  assertDraftFailure(publish, 409, 'AUTHORIZATION_EXPIRED', forbidden(s))
}

async function verifyReauthorizeRestores(
  s: DraftScenario,
  draftId: string,
  referenceId: string,
  asset: UploadedAsset,
): Promise<void> {
  const reauthorized = await postDraftAction(draftTarget(s, s.project1), draftId, 'authorization', {
    expectedStatus: 200,
  })
  const detail = (reauthorized.body as { draft: DraftView }).draft
  assert.equal(detail.authorization.state, 'active')
  assert.equal(detail.authorization.playbackPaused, false)
  assert.equal(detail.authorization.downloadPaused, false)
  await verifyGrantsRoundTrip(s, draftId, referenceId, asset)
}

export async function verifyAuthorizationExpiry(s: DraftScenario): Promise<void> {
  const asset = await uploadDraftAsset(s, s.project1, {
    seed: 32,
    fileName: '授权素材.png',
    name: '授权素材',
  })
  const { draft } = await createDraft(draftTarget(s, s.project1), {
    title: '授权过期草稿',
    text: '授权与重新授权',
    references: [{ assetId: asset.asset.id }],
  })
  const referenceId = draft.references[0]!.referenceId
  await verifyGrantsRoundTrip(s, draft.draftId, referenceId, asset)
  await verifyExpiredPauses(s, draft.draftId, referenceId)
  await verifyReauthorizeRestores(s, draft.draftId, referenceId, asset)
}
