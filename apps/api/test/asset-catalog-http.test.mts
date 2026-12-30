import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
} from './support/permissions-http-flow.mts'
import {
  createIcWorkspace,
  importZip,
  listPersonal,
  personalPath,
  sharedVideoPackage,
  startPersonalAssetsHarness,
} from './support/personal-assets-http-setup.mts'

test('SH-LIB-FOUNDATION 本人跨空间只读历史，切号隔离，不重复上传或持有', async (t) => {
  const harness = await startPersonalAssetsHarness()
  t.after(() => harness.stop())
  const { ctx, env } = harness
  const { account, workspaceId } = await createIcWorkspace(ctx, 'catalog')
  const { cookie } = account
  const imported = await importZip(ctx, cookie, workspaceId, sharedVideoPackage().archive)
  assert.equal(imported.status, 201, imported.text)
  const before = await listPersonal(ctx, cookie, workspaceId)
  const cy = await createWorkspace(ctx, '目录剪辑', account.email)
  await grantEntitlement(ctx, cookie, cy, 'cy')
  const other = await createActiveAccount(ctx, 'catalog-jm@example.test', '目录用户乙')
  const jm = await createWorkspace(ctx, '目录即梦', other.email)
  await grantEntitlement(ctx, other.cookie, jm, 'jm')
  const old = personalPath(cy, '', 'cy')
  const target = old.replace('/personal-assets', '/asset-catalog')
  const isolated = personalPath(jm, '', 'jm').replace('/personal-assets', '/asset-catalog')
  assert.equal((await ctx.client.request(old, { cookie })).status, 403)
  const effects = env.platform.requests.length
  const response = await ctx.client.request(target, { cookie })
  assert.equal(response.status, 200, response.text)
  const { entries, preflight } = response.body as {
    entries: { id: string; title: string }[]
    preflight: unknown
  }
  assert.deepEqual(entries.map((e) => e.title).sort(), before.entries.map((e) => e.title).sort())
  assert.deepEqual(preflight, { entries: 4, versions: 2, holds: 3, unresolved: 0 })
  assert.deepEqual((await ctx.client.request(target, { cookie })).body, response.body)
  const empty = await ctx.client.request(isolated, { cookie: other.cookie })
  assert.equal(empty.status, 200, empty.text)
  assert.deepEqual((empty.body as { entries: unknown[] }).entries, [])
  assert.equal(
    (await ctx.client.request(isolated + '/' + entries[0]!.id, { cookie: other.cookie })).status,
    404,
  )
  assert.equal((await ctx.client.request(target, { cookie: other.cookie })).status, 403)
  assert.equal(env.platform.requests.length, effects)
  assert.deepEqual(await listPersonal(ctx, cookie, workspaceId), before)

  await revokeEntitlement(ctx, cookie, workspaceId, 'ic')
  const stale = await ctx.client.request(target, { cookie })
  assert.equal(stale.status, 200, stale.text)
  assert.deepEqual((stale.body as { entries: unknown[] }).entries, [])
  assert.equal((stale.body as { preflight: { unresolved: number } }).preflight.unresolved, 4)
  assert.equal((await ctx.client.request(target + '/' + entries[0]!.id, { cookie })).status, 404)
})

import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { createGroupProject, uploadNewAsset, listProjectAssets } from './support/assets-http-flow.mts'
import { syntheticPng } from './support/personal-assets-http-setup.mts'
async function libraryFixture(t: import('node:test').TestContext) {
  const harness = await startPersonalAssetsHarness()
  t.after(() => harness.stop())
  const { ctx, env } = harness
  const group = await createSyntheticGroup(ctx, 'catalog-save', 'cy')
  const source = await createGroupProject(ctx, group, '源项目')
  const target = await createGroupProject(ctx, group, '目标项目')
  const item = await uploadNewAsset(ctx, group, source, {
    name: '海边',
    fileName: 'beach.png',
    category: 'image',
    purpose: 'source',
    bytes: syntheticPng(),
  })
  const path = personalPath(group.workspaceId, '', 'cy').replace('personal-assets', 'asset-catalog')
  const { cookie } = group.account
  const post = (suffix: string, body: Record<string, unknown>) =>
    ctx.client.request(path + suffix, { method: 'POST', cookie, body })
  const save = {
    requestId: 'save1',
    assetId: item.asset.id,
    projectId: source.id,
    version: item.version.versionId,
    title: '海边',
    category: '背景',
  }
  return { ctx, env, group, source, target, item, path, cookie, post, save }
}
test('SH-LIB-PRIVATE 独立另存、搜索、重放、固定版本项目副本与移除', async (t) => {
  const { ctx, env, group, target, item, path, cookie, post, save } = await libraryFixture(t)
  const first = await post('/entries', save)
  assert.equal(first.status, 201, first.text)
  const id = (first.body as { entry: { id: string } }).entry.id
  const count = env.platform.holdEvents.length
  assert.deepEqual((await post('/entries', save)).body, first.body)
  assert.equal(env.platform.holdEvents.length, count)
  assert.equal((await post('/entries', { ...save, title: '修改' })).status, 409)
  const second = await post('/entries', { ...save, requestId: 'again' })
  assert.equal(second.status, 201, second.text)
  const query = path + '?' + new URLSearchParams({ q: '海', category: '背景' })
  const list = async () =>
    ((await ctx.client.request(query, { cookie })).body as { entries: { id: string; version: string }[] })
      .entries
  assert.equal((await list()).length, 2)
  const use = { requestId: 'use1', projectId: target.id, purpose: 'reference' }
  const picked = await post('/' + id + '/select', use)
  assert.equal(picked.status, 201, picked.text)
  assert.deepEqual((await post('/' + id + '/select', use)).body, picked.body)
  assert.equal((await post('/' + id + '/remove', { requestId: 'remove1' })).status, 200)
  const remaining = await list()
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0]?.version, item.version.versionId)
  const project = await listProjectAssets(ctx, group, target)
  const assets = (project.body as { assets: { currentVersion: { sha256: string } }[] }).assets
  assert.equal(assets.length, 1)
  assert.equal(assets[0]?.currentVersion.sha256, item.sha256)
})
test('SH-LIB-PRIVATE 持有失败无假保存，并发重试只保存一次，拒绝跨账号及用途提升', async (t) => {
  const { ctx, env, post, save, target, path, cookie } = await libraryFixture(t)
  env.platform.failNext('hold')
  const failure = await post('/entries', save)
  assert.equal(failure.status, 502, failure.text)
  const read = async () =>
    ((await ctx.client.request(path, { cookie })).body as { entries: { id: string }[] }).entries
  assert.deepEqual(await read(), [])
  const replies = await Promise.all([post('/entries', save), post('/entries', save)])
  assert.equal(replies[0]?.status, 201)
  assert.deepEqual(replies[0]?.body, replies[1]?.body)
  const items = await read()
  assert.equal(items.length, 1)
  const id = items[0]!.id
  const other = await createSyntheticGroup(ctx, 'catalog-other', 'jm')
  const otherPath = personalPath(other.workspaceId, '', 'jm').replace('personal-assets', 'asset-catalog')
  const otherResult = await ctx.client.request(otherPath + '/' + id, { cookie: other.account.cookie })
  assert.equal(otherResult.status, 404)
  const before = env.platform.requests.length
  const use = { projectId: target.id, requestId: 'x', purpose: 'generate' }
  assert.equal((await post('/' + id + '/select', use)).status, 403)
  assert.equal((await post('/entries', { ...save, metadata: { canPublish: true } })).status, 400)
  assert.equal(env.platform.requests.length, before)
})

import { setup, seedOutput, record } from './generation-history-fixture.mts'
test('SH-LIB-PRIVATE 允许本人已确认生成结果入库，拒绝待核和同项目他人', async (t) => {
  const s = await setup(t)
  const { output } = await seedOutput(s, 81)
  const pending = (await seedOutput(s, 82)).output
  await s.db.generationHistory.create({ data: record(s, 'generated', { outputs: [output] }) })
  await s.db.generationHistory.create({
    data: record(s, 'pending', { outputs: [pending], pendingReview: true }),
  })
  const path = personalPath(s.group.workspaceId).replace('personal-assets', 'asset-catalog/entries')
  const save = (cookie: string, item: typeof output) =>
    s.ctx.client.request(path, {
      cookie,
      method: 'POST',
      body: {
        requestId: item.assetId,
        title: '画布生成图',
        assetId: item.assetId,
        version: item.versionId,
        projectId: s.project.id,
      },
    })
  assert.equal((await save(s.admin.cookie, output)).status, 403)
  assert.equal((await save(s.member.cookie, pending)).status, 403)
  const result = await save(s.member.cookie, output)
  assert.equal(result.status, 201, result.text)
  const { entry } = result.body as { entry: { id: string; version: string; canPublish: boolean } }
  assert.equal(entry.version, output.versionId)
  assert.equal(entry.canPublish, false)
  const publish = await s.ctx.client.request(path.replace('/entries', '/' + entry.id + '/publish'), {
    cookie: s.member.cookie,
    method: 'POST',
    body: {
      requestId: 'publish',
      title: '作品',
      description: '',
      download: false,
      declareRights: true,
      version: entry.version,
    },
  })
  assert.equal(publish.status, 403)
})

async function publicFixture(t: import('node:test').TestContext) {
  const f = await libraryFixture(t)
  const saved = await f.post('/entries', f.save)
  const entry = (saved.body as { entry: { id: string; version: string } }).entry
  const declaration = {
    requestId: 'pub1',
    version: entry.version,
    title: '公开海报',
    description: '可用于版式参考',
    declareRights: true,
    download: true,
  }
  const publish = (data: Record<string, unknown>) => f.post('/' + entry.id + '/publish', data)
  const reader = await createSyntheticGroup(f.ctx, 'catalog-reader', 'jm')
  const project = await createGroupProject(f.ctx, reader)
  const path = personalPath(reader.workspaceId, '', 'jm').replace('personal-assets', 'asset-catalog')
  const cookie = reader.account.cookie
  const get = (part: string) => f.ctx.client.request(path + part, { cookie })
  const act = (id: string, action: string, params: Record<string, unknown> = {}) =>
    f.ctx.client.request(path + '/' + id + '/' + action, {
      cookie,
      method: 'POST',
      body: { requestId: action + '1', ...params },
    })
  return { ...f, entry, declaration, publish, reader, project, get, act }
}
async function updateOriginal(f: Awaited<ReturnType<typeof publicFixture>>) {
  const second = await uploadNewAsset(f.ctx, f.group, f.source, {
    name: '海边',
    fileName: 'beach.png',
    bytes: syntheticPng(2),
    category: 'image',
    purpose: 'source',
    assetId: f.item.asset.id,
  })
  assert.notEqual(second.version.versionId, f.entry.version)
}
async function checkExpiry(url: string, expiresAt: string, t: import('node:test').TestContext) {
  const remaining = Date.parse(expiresAt) - Date.now()
  t.diagnostic('撤回后模拟已签授权剩余毫秒 ' + remaining)
  assert.ok(remaining < 10000)
  await delay(Math.max(0, remaining) + 30)
  const expired = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) })
  assert.equal(expired.status, 403)
  assert.match(await expired.text(), /GRANT_EXPIRED/)
}
test('SH-LIB-PUBLISH 版本声明、公开白名单、下载收藏与本人撤回', async (t) => {
  const f = await publicFixture(t)
  const { publish, declaration, entry, post, act, get, env } = f
  assert.equal((await publish({ ...declaration, declareRights: false })).status, 403)
  assert.equal((await publish({ ...declaration, version: 'fake' })).status, 409)
  const responses = await Promise.all([publish(declaration), publish(declaration)])
  const result = responses[0]!
  assert.equal(result.status, 201, result.text)
  assert.deepEqual(responses[1]?.body, result.body)
  const { id } = (result.body as { entry: { id: string } }).entry
  await updateOriginal(f)
  const listing = await get('?scope=public')
  assert.equal((listing.body as { entries: unknown[] }).entries.length, 1)
  assert.ok(listing.text.includes(declaration.title))
  for (const secret of [
    f.save.projectId,
    entry.id,
    f.group.namespace,
    'beach.png',
    f.group.account.userId,
    '背景',
  ])
    assert.ok(!listing.text.includes(secret))
  assert.equal((await act(id, 'withdraw')).status, 403)
  assert.equal((await post('/' + entry.id + '/remove', { requestId: 'rm' })).status, 409)
  assert.equal((await act(id, 'read-grants', { purpose: 'generate' })).status, 400)
  const collection = await act(id, 'collect')
  assert.equal(collection.status, 201, collection.text)
  const favorite = (collection.body as { entry: { id: string } }).entry.id
  const grant = await act(favorite, 'read-grants')
  assert.equal(grant.status, 201, grant.text)
  const { url, expiresAt } = (grant.body as { grant: { url: string; expiresAt: string } }).grant
  assert.ok(Date.parse(expiresAt) > Date.now())
  assert.equal(new URL(url).hostname, '127.0.0.1')
  const file = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) })
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), syntheticPng())
  const use = { projectId: f.project.id, purpose: 'reference' }
  const picked = await act(id, 'select', use)
  assert.equal(picked.status, 201, picked.text)
  assert.notEqual((picked.body as { version: string }).version, entry.version)
  assert.equal((await post('/' + id + '/withdraw', { requestId: 'w' })).status, 200)
  const grants = env.platform.readGrants.length
  assert.equal((await get('/' + id)).status, 404)
  assert.equal((await act(id, 'read-grants')).status, 404)
  assert.equal((await act(favorite, 'read-grants')).status, 404)
  assert.equal((await act(id, 'select', { ...use, requestId: 'again' })).status, 404)
  assert.equal(env.platform.readGrants.length, grants)
  assert.deepEqual((await get('?scope=public')).body, { status: 'ok', entries: [] })
  assert.equal((await publish(declaration)).status, 409)
  const original = await f.ctx.client.request(f.path + '/' + entry.id, { cookie: f.cookie })
  assert.equal(original.status, 200)
  assert.ok((await listProjectAssets(f.ctx, f.reader, f.project)).text.includes(f.item.sha256))
  await checkExpiry(url, expiresAt, t)
})
test('SH-LIB-PUBLISH 下载单独授权，撤回先于目标绑定时取消选用，旧发布不复活', async (t) => {
  const f = await publicFixture(t)
  const published = await f.publish({ ...f.declaration, download: false })
  const id = (published.body as { entry: { id: string } }).entry.id
  assert.equal((await f.act(id, 'read-grants')).status, 403)
  const gate = f.env.platform.pauseNextRead()
  const copying = f.act(id, 'select', { projectId: f.project.id, purpose: 'reference' })
  try {
    await Promise.race([gate.started, copying.then((r) => assert.fail('未进入服务端读取 ' + r.status))])
    const withdraw = () => f.post('/' + id + '/withdraw', { requestId: 'w' })
    const both = await Promise.all([withdraw(), withdraw()])
    assert.deepEqual(
      both.map((r) => r.status),
      [200, 200],
    )
  } finally {
    gate.release()
  }
  assert.equal((await copying).status, 404)
  assert.deepEqual((await listProjectAssets(f.ctx, f.reader, f.project)).body, { status: 'ok', assets: [] })
  const next = await f.publish({ ...f.declaration, requestId: 'pub2' })
  assert.equal(next.status, 201, next.text)
  assert.notEqual((next.body as { entry: { id: string } }).entry.id, id)
  assert.equal((await f.act(id, 'read-grants')).status, 404)
})

async function referenceFixture(t: import('node:test').TestContext) {
  const s = await setup(t)
  const path = personalPath(s.group.workspaceId).replace('personal-assets', 'asset-catalog')
  const source = {
    version: 'ref_123',
    summary: '核准摘要',
    sourceLabel: '样例来源',
    text: '私密原文',
    usage: 'analysis',
    pendingVerification: true,
    sourceUrl: 'https://example.test/private',
    mediaEntryId: 'cat_private',
  }
  const input = {
    version: source.version,
    title: '资料',
    description: '',
    download: false,
    declareRights: true,
  }
  const publish = async (id: string, download = false) =>
    s.ctx.client.request(path + '/' + id + '/publish', {
      cookie: s.member.cookie,
      method: 'POST',
      body: { ...input, download, requestId: id },
    })
  for (const [id, summary, publishSummary] of [
    ['cat_private', '私有', false],
    ['cat_bad', 'https://example.test/?token=private', true],
    ['cat_public', source.summary, true],
  ] as const) {
    await s.db.assetCatalogEntry.create({
      data: {
        id,
        userId: s.member.userId,
        workspaceId: s.group.workspaceId,
        ownerNamespace: s.group.namespace,
        workbench: 'ic',
        requestId: id,
        requestDigest: 'a'.repeat(64),
        kind: 'text',
        title: '资料',
        content: summary,
        status: 'active',
        source: { ...source, summary },
        rights: { basis: 'reference-summary', publishSummary, reference: false, generation: false },
      },
    })
  }
  return { s, path, source, publish }
}
test('SH-LIB-PUBLISH 对标资料只发布核准摘要，不能取得原件或分析权', async (t) => {
  const { s, path, source, publish } = await referenceFixture(t)
  assert.equal((await publish('cat_private')).status, 403)
  assert.equal((await publish('cat_bad')).status, 400)
  assert.equal((await publish('cat_public', true)).status, 403)
  const result = await publish('cat_public')
  assert.equal(result.status, 201, result.text)
  const { entry } = result.body as { entry: { id: string; content: string; rights: unknown } }
  assert.equal(entry.content, source.summary)
  assert.deepEqual(entry.rights, { generation: false, reference: false, republish: false, download: false })
  const listing = await s.ctx.client.request(path + '?scope=public', { cookie: s.admin.cookie })
  assert.equal(listing.status, 200)
  assert.ok(listing.text.includes(source.summary))
  assert.doesNotMatch(listing.text, /私密原文|analysis|example\.test|cat_private|pendingVerification/)
  for (const action of ['read-grants', 'select']) {
    const response = await s.ctx.client.request(path + '/' + entry.id + '/' + action, {
      cookie: s.admin.cookie,
      method: 'POST',
      body:
        action === 'read-grants'
          ? { requestId: action }
          : { requestId: action, projectId: s.project.id, purpose: 'reference' },
    })
    assert.equal(response.status, 403)
  }
})
