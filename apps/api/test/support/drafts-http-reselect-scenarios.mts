import assert from 'node:assert/strict'
import { assetsPath } from './assets-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import {
  assertDraftFailure,
  createDraft,
  draftsPath,
  postDraftAction,
  readDraft,
  saveVersion,
  type DraftView,
} from './drafts-http-flow.mts'
import { draftTarget, forbidden, uploadDraftAsset, type DraftScenario } from './drafts-http-scenarios.mts'

async function verifyPendingDeleteReselect(s: DraftScenario): Promise<void> {
  const assetA = await uploadDraftAsset(s, s.project1, {
    seed: 41,
    fileName: '待删除素材.png',
    name: '待删除素材',
  })
  const assetB = await uploadDraftAsset(s, s.project1, {
    seed: 42,
    fileName: '替换素材.png',
    name: '替换素材',
  })
  const { draft } = await createDraft(draftTarget(s, s.project1), {
    title: '待删除草稿',
    text: '第一版A',
    references: [{ assetId: assetA.asset.id }],
  })
  assert.equal(s.platform.markPendingDelete(assetA.version.versionId), true)
  const render = await postDraftAction(draftTarget(s, s.project1), draft.draftId, 'render-requests', {
    body: { requestKey: 'must-not-render' },
  })
  assertDraftFailure(render, 409, 'REFERENCE_NEEDS_RESELECT', forbidden(s))
  const detail = (await readDraft(draftTarget(s, s.project1), draft.draftId)).draft
  assert.equal(detail?.references[0]?.state, 'needs_reselect')
  assert.equal(detail?.renderRequests.length, 0)
  const saved = await saveVersion(draftTarget(s, s.project1), draft.draftId, {
    title: '重新选择草稿',
    text: '第二版B',
    references: [{ assetId: assetB.asset.id }],
  })
  assert.equal(saved.draft.currentVersion, 2)
  assert.equal(saved.draft.references[0]?.state, 'active')
  assert.equal(saved.draft.references[0]?.assetId, assetB.asset.id)
  assert.equal(saved.draft.versions.length, 2)
  assert.ok(saved.draft.versions.some((version) => version.version === 1 && version.text === '第一版A'))
  const publish = await postDraftAction(draftTarget(s, s.project1), draft.draftId, 'publish', {
    expectedStatus: 200,
  })
  assert.equal((publish.body as { draft: DraftView }).draft.status, 'published')
  await postDraftAction(draftTarget(s, s.project1), draft.draftId, 'render-requests', {
    body: { requestKey: 'reselect-render' },
    expectedStatus: 201,
  })
}

async function verifyDeletedAssetReselect(s: DraftScenario): Promise<void> {
  const assetC = await uploadDraftAsset(s, s.project1, {
    seed: 43,
    fileName: '业务删除素材.png',
    name: '业务删除素材',
  })
  const { draft } = await createDraft(draftTarget(s, s.project1), {
    title: '业务删除草稿',
    text: '素材被删除后必须重新选择',
    references: [{ assetId: assetC.asset.id }],
  })
  const deleted = await s.ctx.client.request(`${assetsPath(s.group, s.project1.id)}/${assetC.asset.id}`, {
    method: 'DELETE',
    cookie: s.group.account.cookie,
  })
  assert.equal(deleted.status, 200)
  const detail = (await readDraft(draftTarget(s, s.project1), draft.draftId)).draft
  assert.equal(detail?.references[0]?.state, 'needs_reselect')
  assert.equal(detail?.publishable, false)
  const render = await postDraftAction(draftTarget(s, s.project1), draft.draftId, 'render-requests', {
    body: { requestKey: 'deleted-render' },
  })
  assertDraftFailure(render, 409, 'REFERENCE_NEEDS_RESELECT', forbidden(s))
  const after = (await readDraft(draftTarget(s, s.project1), draft.draftId)).draft
  assert.equal(after?.renderRequests.length, 0)
}

export async function verifyReselectMissingAssets(s: DraftScenario): Promise<void> {
  await verifyPendingDeleteReselect(s)
  await verifyDeletedAssetReselect(s)
}

export async function verifyIsolationAndTamper(s: DraftScenario): Promise<void> {
  const asset = await uploadDraftAsset(s, s.project1, {
    seed: 51,
    fileName: '隔离素材.png',
    name: '隔离素材',
  })
  const { draft } = await createDraft(draftTarget(s, s.project1), {
    title: '隔离草稿标题',
    text: '仅本工作空间可见',
    references: [{ assetId: asset.asset.id }],
  })
  const path = `${draftsPath(s.group, s.project1)}/${draft.draftId}`
  const unauth = await s.ctx.client.request(path)
  assert.equal(unauth.status, 401)
  assert.ok(!unauth.text.includes('隔离草稿标题'))
  const crossProject = await readDraft(draftTarget(s, s.project2), draft.draftId)
  assertDraftFailure(crossProject.response, 404, 'DRAFT_NOT_FOUND', forbidden(s, ['隔离草稿标题']))
  const tampered = await s.ctx.client.request(draftsPath(s.group, s.project1), {
    method: 'POST',
    cookie: s.group.account.cookie,
    body: { title: '篡改', text: '内容', ownerNamespace: 'synthetic-owner-evil' },
  })
  assertDraftFailure(tampered, 400, 'INVALID_INPUT', ['synthetic-owner-evil'])
  const unknown = await s.ctx.client.request(draftsPath(s.group, s.project1), {
    method: 'POST',
    cookie: s.group.account.cookie,
    body: { title: '未知字段', text: '内容', extra: true },
  })
  assertDraftFailure(unknown, 400, 'INVALID_INPUT')
}

export async function verifyViewerReadOnly(s: DraftScenario): Promise<void> {
  const asset = await uploadDraftAsset(s, s.project1, {
    seed: 52,
    fileName: '只读素材.png',
    name: '只读素材',
  })
  const { draft } = await createDraft(draftTarget(s, s.project1), {
    title: '只读成员草稿',
    text: '可读不可写',
    references: [{ assetId: asset.asset.id }],
  })
  const viewer = await createActiveAccount(s.ctx, 'draft-viewer@example.test', '草稿只读成员')
  const invitationId = await inviteMember(
    s.ctx,
    s.group.account.cookie,
    s.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(s.ctx, viewer.cookie, invitationId)
  const read = await readDraft(draftTarget(s, s.project1), draft.draftId, viewer.cookie)
  assert.equal(read.response.status, 200)
  const write = await s.ctx.client.request(draftsPath(s.group, s.project1), {
    method: 'POST',
    cookie: viewer.cookie,
    body: { title: '越权写入', text: '不应成功', references: [] },
  })
  assertDraftFailure(write, 403, 'ROLE_FORBIDDEN', forbidden(s))
  const reauth = await postDraftAction(draftTarget(s, s.project1), draft.draftId, 'authorization', {
    cookie: viewer.cookie,
  })
  assertDraftFailure(reauth, 403, 'ROLE_FORBIDDEN', forbidden(s))
}
