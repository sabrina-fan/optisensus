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
