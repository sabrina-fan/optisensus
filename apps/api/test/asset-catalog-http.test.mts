import assert from 'node:assert/strict'
import test from 'node:test'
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
  return { ctx, env, group, target, item, path, cookie, post, save }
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
  assert.equal((result.body as { entry: { version: string } }).entry.version, output.versionId)
})
