import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  assetsPath,
  referenceOf,
  uploadNewAsset,
  readGrantBytes,
  requestReadGrant,
  sha256Hex as sha,
} from './support/assets-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  canvasOf,
  canvasPath,
  createCanvas,
  deleteCanvas,
  saveCanvasDocument,
} from './support/canvas-http-client.mts'
import {
  createActiveAccount,
  inviteMember,
  acceptInvitation,
  revokeEntitlement,
  updateMemberRole,
  removeMember,
} from './support/permissions-http-flow.mts'
import { png, setup, connectAssets, binding } from './canvas-png-http.mts'

type Env = Awaited<ReturnType<typeof startApiHttpTestEnvironment>>
test('IC-002/003 项目引用来源', async (t) => {
  const env = await startApiHttpTestEnvironment({ batch: 'pngscope', label: 'png-scope' })
  try {
    const assets = await connectAssets(env)
    try {
      await t.test('同域项目素材授权保持，画布只读、跨人跨空间及移除成员拒绝', () =>
        accountScope(env, assets),
      )
      await t.test('原件异常、错版、错节点和身份字段不得新增持有', () => badSource(env, assets))
      await t.test('读取期间撤权，提交和重放均拒绝', () => revokedAccess(env, assets))
      await t.test('持有期间变版回收临时持有，撤权后替换重放不得重获持有', () => changedSource(env, assets))
      await t.test('原图节点已移除，省略来源仍不得重建引用', () => removedNode(env, assets))
      await t.test('画布候选目标错版不得持有，同版并发保留胜方持有', () => concurrentReplace(env, assets))
      await t.test('原引用单独撤销后不得用版本、摘要或旧引用重放', () => releasedOrigin(env, assets))
      await t.test('同摘要多候选不得自动选取，删除画布后项目独立副本仍可用', () =>
        ambiguousSource(env, assets),
      )
      await t.test('删除画布后候选版本和摘要均不可替换', () => replacedSource(env, assets))
      await t.test('复制到别处的节点不能冒用原画布引用', () => copiedSource(env, assets))
      await t.test('旧请求可用本空间原件，原画布删除后拒绝新增及重放', () => legacySource(env, assets))
      await t.test('指定保存版本和节点，重放也须核验', () => explicitSource(env, assets))
    } finally {
      await assets.disconnect()
    }
  } finally {
    await env.stop()
  }
})

type Assets = Awaited<ReturnType<typeof connectAssets>>
async function sourceFixture(env: Env, assets: Assets, label: string) {
  const scenario = await setup(env, label)
  const { ctx, owner, cookie, post, board } = scenario
  const bytes = png()
  const saved = canvasOf(await post('expectedVersion=1&nodeId=photo&x=0&y=1&sha256=' + sha(bytes), bytes))
  const { assetId, versionId } = binding(saved, 0)
  const target = await createNamedProject(ctx, owner, '接收项目')
  const sourceCanvas = { canvasId: board.id, version: saved.version, nodeId: 'photo' }
  const attach = (body: unknown, actor = cookie, id = target.id) =>
    ctx.client.request(assetsPath(owner, id) + '/' + assetId + '/references', {
      method: 'POST',
      cookie: actor,
      body,
    })
  const read = (id = target.id) => assets.referenceFor(id, assetId, owner.workspaceId, owner.namespace)
  const events = () => env.platform.holdEvents.length
  return { ...scenario, saved, target, sourceCanvas, attach, read, events, versionId, assetId, bytes }
}

async function copiedSource(env: Env, assets: Assets) {
  const { ctx, owner, cookie, saved, sourceCanvas, versionId, attach, read, events } = await sourceFixture(
    env,
    assets,
    'png-copy',
  )
  const copy = await createCanvas(ctx, owner, { name: '复制元数据', document: saved.document })
  const path = canvasPath(owner, copy.id) + '/media/preview?version=' + copy.version + '&nodeId=photo'
  assert.equal((await ctx.client.request(path, { cookie })).status, 404)
  const before = events()
  const spoof = { versionId, sourceCanvas: { ...sourceCanvas, canvasId: copy.id, version: copy.version } }
  assert.equal((await attach(spoof)).status, 403)
  assert.equal(events(), before)
  assert.equal(await read(), null)
  const allowed = referenceOf(await attach({ versionId }), 201)
  assert.equal((await attach(spoof)).status, 403)
  assert.equal(events(), before + 1)
  assert.equal((await read())?.id, allowed.id)
}

async function legacySource(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-legacy')
  const { ctx, owner, board, versionId, attach, read, events, saved } = f
  const another = await createNamedProject(ctx, owner, '新项目')
  const ref = referenceOf(await attach({ versionId }), 201)
  assert.equal((await read())?.id, ref.id)
  await deleteCanvas(ctx, owner, { canvasId: board.id, expectedVersion: saved.version })
  const before = events()
  const replay = await attach({ versionId })
  const fresh = await attach({ versionId }, f.cookie, another.id)
  assert.deepEqual(
    [replay.status, fresh.status, events() - before, !!(await read(another.id))],
    [403, 403, 0, false],
  )
  assert.equal((await read())?.id, ref.id)
  assert.deepEqual(env.platform.activeHolds(versionId), ['ref:' + ref.id])
  const grant = await requestReadGrant(ctx, owner, f.target, f.assetId, versionId)
  assert.deepEqual((await readGrantBytes(grant)).bytes, f.bytes)
}

async function explicitSource(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-explicit')
  const { ctx, owner, sourceCanvas, versionId, attach, read, events } = f
  const request = { versionId, sourceCanvas }
  const before = events()
  const ref = referenceOf(await attach(request), 201)
  assert.equal(ref.versionId, versionId)
  assert.equal(ref.state, 'active')
  assert.equal((await read())?.id, ref.id)
  assert.deepEqual(referenceOf(await attach(request)), ref)
  assert.equal(events(), before + 1)
  await saveCanvasDocument(ctx, owner, {
    canvasId: sourceCanvas.canvasId,
    expectedVersion: sourceCanvas.version,
    document: f.saved.document,
  })
  assert.equal((await attach(request)).status, 412)
  assert.equal(events(), before + 1)
}

type SourceFixture = Awaited<ReturnType<typeof sourceFixture>>
async function replacement(f: SourceFixture, bytes = png()) {
  const { ctx, owner, target, cookie } = f
  const original = await uploadNewAsset(ctx, owner, target, {
    fileName: 'project.png',
    bytes,
    name: '项目原件',
    category: 'image',
    purpose: 'reference',
  })
  const path = assetsPath(owner, target.id) + '/' + original.asset.id + '/replace'
  const send = (body: unknown) => ctx.client.request(path, { method: 'POST', cookie, body })
  return { send, original }
}

async function replacedSource(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-replace')
  const { ctx, owner, board, versionId, events, saved, target } = f
  const { send, original } = await replacement(f)
  await deleteCanvas(ctx, owner, { canvasId: board.id, expectedVersion: saved.version })
  const before = events()
  const version = await send({ candidateVersionId: versionId })
  const digest = await send({ candidateSha256: sha(f.bytes) })
  const active = await assets.referenceFor(target.id, original.asset.id, owner.workspaceId, owner.namespace)
  assert.deepEqual(
    [
      version.status,
      digest.status,
      events() - before,
      active?.platformVersionId === original.version.versionId,
    ],
    [403, 403, 0, true],
  )
}

async function accountScope(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-rights')
  const { ctx, owner, cookie, versionId, assetId, sourceCanvas, attach, read, events } = f
  const other = await createSyntheticGroup(ctx, 'png-alien', 'ic')
  const outside = await createNamedProject(ctx, other, '其它空间')
  const account = await createActiveAccount(ctx, 'scope-check@example.test', '画布访客')
  const request = { versionId, sourceCanvas }
  const before = events()
  assert.equal((await attach(request, account.cookie)).status, 403)
  const foreign = await ctx.client.request(assetsPath(other, outside.id) + '/' + assetId + '/references', {
    method: 'POST',
    cookie: other.account.cookie,
    body: request,
  })
  assert.equal(foreign.status, 403)
  await acceptInvitation(
    ctx,
    account.cookie,
    await inviteMember(ctx, cookie, owner.workspaceId, account.email, 'viewer'),
  )
  assert.equal(
    (await ctx.client.request(f.path + '/media/preview?version=2&nodeId=photo', { cookie: account.cookie }))
      .status,
    200,
  )
  assert.equal((await attach(request, account.cookie)).status, 403)
  assert.equal(events(), before)
  assert.equal(await read(), null)
  await updateMemberRole(ctx, cookie, owner.workspaceId, account.userId, 'member')
  const ref = referenceOf(await attach(request, account.cookie), 201)
  assert.equal(env.platform.readGrants.at(-1)?.actorId, account.userId)
  await removeMember(ctx, cookie, owner.workspaceId, account.userId)
  for (const body of [request, { versionId }, {}])
    assert.equal((await attach(body, account.cookie)).status, 403)
  assert.deepEqual(referenceOf(await attach(request)), ref)
  assert.equal(events(), before + 1)
  const { original } = await replacement(f)
  const project = await createNamedProject(ctx, owner, '普通项目')
  const ordinary = await ctx.client.request(
    assetsPath(owner, project.id) + '/' + original.asset.id + '/references',
    {
      method: 'POST',
      cookie,
      body: {},
    },
  )
  assert.equal(referenceOf(ordinary, 201).versionId, original.version.versionId)
}

async function badSource(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-args')
  const { attach, sourceCanvas, versionId, read, events } = f
  const { original } = await replacement(f)
  const before = events()
  for (const body of [
    { sourceCanvas },
    { versionId, sourceCanvas: null },
    { versionId, sourceCanvas: { ...sourceCanvas, userId: 'forged' } },
    ...[0, -1, 1.2, '2', null, Number.MAX_SAFE_INTEGER + 1].map((version) => ({
      versionId,
      sourceCanvas: { ...sourceCanvas, version },
    })),
  ])
    assert.equal((await attach(body)).status, 400)
  assert.equal((await attach({ versionId: original.version.versionId, sourceCanvas })).status, 403)
  assert.equal((await attach({ versionId, sourceCanvas: { ...sourceCanvas, nodeId: 'absent' } })).status, 403)
  assert.equal((await attach({ versionId, sourceCanvas: { ...sourceCanvas, version: 1 } })).status, 412)
  env.platform.corruptNextRead('content-type')
  assert.equal((await attach({ versionId, sourceCanvas })).status, 502)
  assert.equal(await read(), null)
  assert.equal(events(), before)
}

async function revokedAccess(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-revoke')
  const { ctx, owner, cookie, attach, sourceCanvas, versionId, read, events } = f
  const request = { versionId, sourceCanvas }
  const before = events()
  const gate = env.platform.pauseNextRead()
  const pending = attach(request)
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未读原件 ' + r.status))])
    await revokeEntitlement(ctx, cookie, owner.workspaceId, 'ic')
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 403)
  assert.equal((await attach(request)).status, 403)
  assert.equal(events(), before)
  assert.equal(await read(), null)
}

async function changedSource(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-change')
  const { ctx, owner, cookie, saved, attach, sourceCanvas, versionId, read, events } = f
  const { send, original } = await replacement(f)
  const keep = env.platform.activeHolds(versionId)
  const gate = env.platform.pauseNextHold()
  const pending = attach({ versionId, sourceCanvas })
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未到持有 ' + r.status))])
    await saveCanvasDocument(ctx, owner, {
      canvasId: saved.id,
      expectedVersion: saved.version,
      document: saved.document,
    })
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 412)
  assert.deepEqual(env.platform.activeHolds(versionId), keep)
  assert.equal(await read(), null)
  const digest = { candidateSha256: sha(f.bytes) }
  const replaced = referenceOf(await send(digest))
  assert.equal(replaced.versionId, versionId)
  assert.equal(replaced.id, original.reference.id)
  assert.ok(env.platform.isHeld(versionId, 'ref:' + replaced.id))
  const count = events()
  const byVersion = { candidateVersionId: versionId }
  assert.deepEqual(referenceOf(await send(byVersion)), replaced)
  await revokeEntitlement(ctx, cookie, owner.workspaceId, 'ic')
  assert.equal((await send(digest)).status, 403)
  assert.equal((await send(byVersion)).status, 403)
  assert.equal(events(), count)
}

async function removedNode(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-gone')
  const { ctx, owner, board, saved, versionId, attach, read, events } = f
  await saveCanvasDocument(ctx, owner, {
    canvasId: board.id,
    expectedVersion: saved.version,
    document: board.document,
  })
  const count = events()
  for (const body of [{ versionId }, {}]) assert.equal((await attach(body)).status, 403)
  assert.equal(events(), count)
  assert.equal(await read(), null)
}

async function concurrentReplace(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-concurrent')
  const { send, original } = await replacement(f)
  const version = { candidateVersionId: f.versionId }
  const before = f.events()
  assert.equal((await send({ ...version, expectedCurrentVersionId: 'wrong' })).status, 409)
  const invalidEffects = f.events() - before
  const gate = env.platform.pauseNextHold()
  const pending = send(version)
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未到持有 ' + r.status))])
    assert.equal(referenceOf(await send({ candidateSha256: sha(f.bytes) })).versionId, f.versionId)
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 409)
  const holder = 'ref:' + original.reference.id
  assert.deepEqual(
    { invalidEffects, held: env.platform.isHeld(f.versionId, holder) },
    { invalidEffects: 0, held: true },
  )
}

async function releasedOrigin(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-released')
  const { send } = await replacement(f)
  const { versionId, sourceCanvas, owner, board, saved, assetId, attach, events } = f
  const request = { versionId, sourceCanvas }
  assert.equal((await attach(request)).status, 201)
  const { referenceId } = binding(saved, 0)
  await assets.setReferenceState(
    {
      workspaceId: owner.workspaceId,
      ownerNamespace: owner.namespace,
      projectId: board.id,
      assetId,
      referenceId,
    },
    'released',
  )
  const count = events()
  assert.equal((await attach(request)).status, 403)
  assert.equal((await attach({ versionId })).status, 403)
  assert.equal((await send({ candidateSha256: sha(f.bytes) })).status, 403)
  assert.equal((await send({ candidateVersionId: versionId })).status, 403)
  assert.equal(events(), count)
}

async function ambiguousSource(env: Env, assets: Assets) {
  const f = await sourceFixture(env, assets, 'png-ambiguous')
  const { send } = await replacement(f)
  const copy = await replacement(f, f.bytes)
  const { ctx, owner, saved, events, versionId } = f
  const digest = { candidateSha256: sha(f.bytes) }
  const before = events()
  const ambiguous = await send(digest)
  assert.equal(ambiguous.status, 409)
  assert.equal((ambiguous.body as { code: string }).code, 'ASSET_CANDIDATE_AMBIGUOUS')
  await deleteCanvas(ctx, owner, { canvasId: saved.id, expectedVersion: saved.version })
  const afterDelete = events()
  assert.equal(afterDelete, before + 1)
  assert.equal((await send(digest)).status, 409)
  assert.equal((await send({ candidateVersionId: versionId })).status, 403)
  assert.equal(events(), afterDelete)
  const own = copy.original.version.versionId
  assert.equal(referenceOf(await send({ candidateVersionId: own })).versionId, own)
}
