import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkspace, grantEntitlement, revokeEntitlement } from './support/permissions-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { personalPath, startPersonalAssetsHarness } from './support/personal-assets-http-setup.mts'

const input = {
  requestId: 'manual-1',
  referenceId: 'note-1',
  title: '合成访谈',
  summary: '开场用问题引出转折',
  scope: 'summary',
  sourceLabel: '自采访谈',
  collectedAt: '2026-12-01T10:20:00.000Z',
  usage: '仅供选题',
  pendingVerification: true,
  sourceUrl: 'https://example.invalid/private',
  text: '私有访谈原文',
}
function base(workspaceId: string) {
  return personalPath(workspaceId, '', 'cy').replace('personal-assets', 'asset-catalog')
}
test('SH-REF-ENTRY 本人手动登记并回读，禁止跨账号访问原件与伪造授权', async (t) => {
  const h = await startPersonalAssetsHarness()
  const { ctx } = h
  t.after(() => h.stop())
  const owner = await createSyntheticGroup(ctx, 'ref-owner', 'cy')
  const other = await createSyntheticGroup(ctx, 'ref-reader', 'cy')
  const path = base(owner.workspaceId)
  const { cookie } = owner.account
  const post = (body: Record<string, unknown>) =>
    ctx.client.request(path + '/references', { cookie, method: 'POST', body })
  const saved = await post(input)
  assert.equal(saved.status, 201, saved.text)
  const { reference } = saved.body as { reference: { id: string; version: string } }
  assert.match(reference.id, /^cat_/u)
  assert.match(reference.version, /^ref_/u)
  const { requestId, ...expected } = input
  assert.deepEqual(reference, { ...expected, id: reference.id, version: reference.version })
  const suffix = '/' + reference.id + '/reference'
  assert.deepEqual((await ctx.client.request(path + suffix, { cookie })).body, saved.body)
  assert.equal(
    (await ctx.client.request(base(other.workspaceId) + suffix, { cookie: other.account.cookie })).status,
    404,
  )
  assert.equal((await ctx.client.request(path + suffix, { cookie: other.account.cookie })).status, 403)
  assert.equal((await post({ ...input, requestId: 'new', pendingVerification: false })).status, 400)
  assert.deepEqual((await post(input)).body, saved.body)
  assert.equal((await post({ ...input, requestId, scope: 'private' })).status, 409)
  for (const kind of ['ic', 'jm'] as const) {
    const workspace = await createWorkspace(ctx, '对标资料' + kind, owner.account.email)
    await grantEntitlement(ctx, cookie, workspace, kind)
    const otherPath = personalPath(workspace, '', kind).replace('personal-assets', 'asset-catalog')
    assert.deepEqual((await ctx.client.request(otherPath + suffix, { cookie })).body, saved.body)
  }
  await revokeEntitlement(ctx, cookie, owner.workspaceId, 'cy')
  assert.equal((await post(input)).status, 403)
  assert.equal((await ctx.client.request(path + suffix, { cookie })).status, 403)
})

test('SH-REF-ENTRY 链接只作私有记录，拒绝非法字段，同键并发不重复写入', async (t) => {
  const h = await startPersonalAssetsHarness()
  const { ctx, env } = h
  t.after(() => h.stop())
  const owner = await createSyntheticGroup(ctx, 'ref-link', 'cy')
  const path = base(owner.workspaceId)
  const { cookie } = owner.account
  const post = (body: Record<string, unknown>) =>
    ctx.client.request(path + '/references', { cookie, method: 'POST', body })
  const link = { ...input, text: undefined, scope: undefined, pendingVerification: undefined }
  const before = env.platform.requests.length
  for (const patch of [
    { sourceUrl: undefined },
    { scope: 'public' },
    { sourceLabel: 'file:///private' },
    { summary: 'https://example.invalid/a?sig=private' },
    { collectedAt: '2026-02-30T08:00:00Z' },
    { sourceUrl: 'file:///tmp/x' },
    { rights: { reference: true } },
    { sourceUrl: 'https://me:password@example.invalid' },
  ]) {
    const res = await post({ ...link, ...patch })
    assert.equal(res.status, 400, res.text)
  }
  const [a, b] = await Promise.all([post(link), post(link)])
  assert.equal(a.status, 201, a.text)
  assert.deepEqual(a.body, b.body)
  const { reference } = a.body as { reference: { scope: string; pendingVerification: boolean; id: string } }
  assert.equal(reference.scope, 'private')
  assert.equal(reference.pendingVerification, true)
  const list = await ctx.client.request(path, { cookie })
  assert.equal((list.body as { entries: unknown[] }).entries.length, 1)
  assert.ok(!list.text.includes('example.invalid'))
  assert.equal(env.platform.requests.length, before)
  const removed = await ctx.client.request(path + '/' + reference.id + '/remove', {
    cookie,
    method: 'POST',
    body: { requestId: 'remove' },
  })
  assert.equal(removed.status, 200)
  assert.equal((await post(link)).status, 409)
  assert.equal((await ctx.client.request(path + '/' + reference.id + '/reference', { cookie })).status, 404)
})

import { createGroupProject, uploadNewAsset } from './support/assets-http-flow.mts'
import { syntheticPng } from './support/personal-assets-http-setup.mts'

import { syntheticVideo } from './support/preview-http-flow.mts'
for (const file of [
  { fileName: 'source.png', category: 'image', contentType: 'image/png', bytes: syntheticPng() },
  { fileName: 'source.mp4', category: 'video', contentType: 'video/mp4', bytes: syntheticVideo(12, 72) },
])
  test(
    'SH-REF-ENTRY 只绑定本人上传的个人库固定版本，禁止借用、冒领与移除后再绑定 ' + file.category,
    async (t) => {
      const h = await startPersonalAssetsHarness()
      const { ctx, env } = h
      t.after(() => h.stop())
      const group = await createSyntheticGroup(ctx, 'ref-media', 'cy')
      const other = await createSyntheticGroup(ctx, 'ref-other', 'cy')
      const source = await createGroupProject(ctx, group, '采集')
      const item = await uploadNewAsset(ctx, group, source, {
        name: '灯光',
        ...file,
        purpose: 'source',
      })
      const path = base(group.workspaceId)
      const { cookie } = group.account
      const post = (suffix: string, body: Record<string, unknown>) =>
        ctx.client.request(path + suffix, { cookie, method: 'POST', body })
      const stored = await post('/entries', {
        requestId: 'upload1',
        projectId: source.id,
        assetId: item.asset.id,
        version: item.version.versionId,
        title: '灯光',
      })
      assert.equal(stored.status, 201, stored.text)
      const mediaEntryId = (stored.body as { entry: { id: string } }).entry.id
      const media = { ...input, text: undefined, sourceUrl: undefined, mediaEntryId }
      const before = env.platform.requests.length
      const result = await post('/references', media)
      assert.equal(result.status, 201, result.text)
      const { reference } = result.body as { reference: { id: string; mediaVersion: string } }
      assert.equal(reference.mediaVersion, item.version.versionId)
      const copy = await ctx.client.request(base(other.workspaceId) + '/references', {
        cookie: other.account.cookie,
        method: 'POST',
        body: media,
      })
      assert.equal(copy.status, 403, copy.text)
      assert.equal((await post('/references', { ...media, mediaVersion: 'forged' })).status, 400)
      assert.equal(
        (
          await post('/' + reference.id + '/select', {
            requestId: 'pick',
            projectId: source.id,
            purpose: 'reference',
          })
        ).status,
        403,
      )
      assert.equal(env.platform.requests.length, before)
      assert.equal((await post('/' + mediaEntryId + '/remove', { requestId: 'remove' })).status, 200)
      assert.equal((await post('/references', { ...media, requestId: 'again' })).status, 403)
    },
  )

async function publicationSetup(t: import('node:test').TestContext) {
  const h = await startPersonalAssetsHarness()
  t.after(() => h.stop())
  const { ctx, env } = h
  const owner = await createSyntheticGroup(ctx, 'ref-author', 'cy')
  const viewer = await createSyntheticGroup(ctx, 'ref-collector', 'cy')
  const before = env.platform.requests.length
  const send = (user: typeof owner, path: string, body?: Record<string, unknown>) =>
    ctx.client.request(base(user.workspaceId) + path, {
      cookie: user.account.cookie,
      ...(body ? { method: 'POST', body } : {}),
    })
  const publish = async (scope: string) => {
    const saved = await send(owner, '/references', {
      ...input,
      scope,
      requestId: scope,
      referenceId: scope,
      usage: 'analysis',
      sourceUrl: undefined,
    })
    assert.equal(saved.status, 201, saved.text)
    const { reference } = saved.body as { reference: { id: string; version: string } }
    const published = await send(owner, '/' + reference.id + '/publish', {
      requestId: 'publish-' + scope,
      title: '访谈摘要',
      description: '手动登记',
      version: reference.version,
      download: false,
      declareRights: true,
    })
    return { saved, reference, published }
  }
  return { send, owner, viewer, publish, env, before }
}
test('SH-REF-ENTRY 纯文字摘要独立发布、异账号收藏与撤回均不得取得私有资料', async (t) => {
  const { send, owner, viewer, publish, env, before } = await publicationSetup(t)
  assert.equal((await publish('private')).published.status, 403)
  const { saved, reference, published } = await publish('summary')
  assert.equal(published.status, 201, published.text)
  const { entry } = published.body as { entry: { id: string; version: string } }
  assert.equal(entry.version, reference.version)
  const path = '/' + entry.id
  const collected = await send(viewer, path + '/collect', { requestId: 'favorite' })
  assert.equal(collected.status, 201, collected.text)
  const favorite = '/' + (collected.body as { entry: { id: string } }).entry.id
  for (const res of [
    collected,
    await send(viewer, '?scope=public'),
    await send(viewer, path),
    await send(viewer, favorite),
  ]) {
    assert.ok(res.text.includes(input.summary), res.text)
    assert.doesNotMatch(
      res.text,
      /私有访谈原文|analysis|pendingVerification|collectedAt|referenceId|mediaEntryId|sourceUrl/,
    )
  }
  assert.equal((await send(viewer, favorite + '/reference')).status, 404)
  assert.equal((await send(viewer, favorite + '/read-grants', { requestId: 'read' })).status, 403)
  assert.equal((await send(owner, path + '/withdraw', { requestId: 'withdraw' })).status, 200)
  assert.equal((await send(viewer, path)).status, 404)
  assert.equal((await send(viewer, favorite + '/read-grants', { requestId: 'retry' })).status, 404)
  assert.ok(!(await send(viewer, '')).text.includes(input.summary))
  assert.deepEqual((await send(owner, '/' + reference.id + '/reference')).body, saved.body)
  assert.equal(env.platform.requests.length, before)
})
