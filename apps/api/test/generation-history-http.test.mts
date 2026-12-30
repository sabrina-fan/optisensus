import { createTestFlowContext } from './support/api-http-test-env.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assetsPath, requestReadGrant } from './support/assets-http-flow.mts'
import { updateMemberRole, removeMember } from './support/permissions-http-flow.mts'
import {
  api,
  setup,
  target,
  record,
  createdAt,
  transfer,
  seedOutput,
  type Scenario,
  type Page,
} from './generation-history-fixture.mts'

test('IC-007/008 已授权项目列出生成历史，个人隐藏与项目回收独立', async (t) => {
  const s = await setup(t)
  await t.test('空值、越界、冒用身份、非法动作不写入', () => invalid(s))
  await t.test('两个工作身份交叉查个人隐藏，项目回收优先，重启和恢复后保留原状态', () => personal(s))
  await t.test('管理员批量回收及恢复不同作者的记录，保留各自可见性', () => mixed(s))
  await t.test('待查、跨项目、跨种类、错版整批失败，老记录过期也不清除', () => protectedItems(s))
  await t.test('按实际版本逐件 transfer，已引用只保护回收，不触碰素材和持有', () => artifacts(s))
  await t.test('同时间分页绑定身份和视图，权限收回即时拒绝', () => pagination(s))
})
async function invalid(s: Scenario) {
  const { request } = api(s, s.admin)
  const initial = await s.db.generationHistoryEvent.findMany()
  const one = target('a')
  const kind = 'image',
    action = 'hide',
    items = [one]
  for (const body of [
    { kind: 'workflow', action, items },
    { kind, action, items: [] },
    { kind, action, items: [one, one] },
    { kind, action, items: [target('b', 0)] },
    { kind, action: 'delete', items },
    { kind, action, items, userId: s.admin.userId },
    { kind, action, items: Array.from({ length: 51 }, (_, i) => target('i' + i)) },
  ]) {
    assert.equal((await request('', body)).status, 400)
  }
  for (const suffix of [
    '?kind=image&view=all',
    '?kind=image&kind=video&view=normal',
    '?kind=image&view=normal&cursor=',
    '?kind=image&view=normal&cursor=bogus',
  ])
    assert.equal((await request(suffix)).status, 400)
  for (const ids of [[], ['a', 'a'], [null], Array.from({ length: 101 }, (_, i) => 'i' + i)])
    assert.equal((await request('/visibility', { kind, ids })).status, 400)
  assert.deepEqual(await s.db.generationHistoryEvent.findMany(), initial)
}
const ids = (page: Page) => page.items.map((i) => i.id)
async function personal(s: Scenario) {
  const { db, member, admin } = s
  const author = api(s, member),
    manager = api(s, admin)
  await db.generationHistory.createMany({
    data: [
      record(s, 'a'),
      record(s, 'b', { state: 'failed' }),
      record(s, 'c', { userId: admin.userId, state: 'cancelled' }),
    ],
  })
  const initial = await author.list()
  assert.equal(initial.canManage, false)
  assert.deepEqual(ids(initial), ['c', 'b', 'a'])
  assert.equal(initial.items[0]!.mine, false)
  assert.equal(initial.items[1]!.mine, true)
  const pair = [target('a'), target('b')]
  await author.change('hide', [...pair, target('c')], 403)
  await manager.change('hide', pair, 403)
  await author.change('trash', pair, 403)
  assert.equal((await author.request('?kind=image&view=trash')).status, 403)
  await Promise.all([author.change('hide', pair), author.change('hide', [...pair].reverse())])
  const before = await db.generationHistory.findMany({ orderBy: { id: 'asc' } })
  await author.change('hide', pair)
  assert.deepEqual(await db.generationHistory.findMany({ orderBy: { id: 'asc' } }), before)
  assert.deepEqual(ids(await author.list()), ['c'])
  assert.deepEqual(ids(await author.list('hidden')), ['b', 'a'])
  assert.deepEqual(ids(await manager.list()), ['c', 'b', 'a'])
  const cached = ['a', 'b', 'c', 'unknown']
  assert.deepEqual(await author.excluded(cached), { status: 'ok', excludedIds: ['a', 'b'] })
  assert.deepEqual(await manager.excluded(cached), { status: 'ok', excludedIds: [] })
  await manager.change('trash', [target('a', 2)])
  assert.deepEqual(ids(await author.list('hidden')), ['b'])
  assert.deepEqual(await manager.excluded(cached), { status: 'ok', excludedIds: ['a'] })
  await author.change('unhide', [target('a', 3)], 409)
  await s.env.restart()
  s.ctx = createTestFlowContext(s.env)
  const trash = await manager.list('trash')
  assert.deepEqual(ids(trash), ['a'])
  const [entry] = trash.items
  assert.equal(Date.parse(entry!.reviewAfter!) - Date.parse(entry!.trashedAt!), 30 * 86400000)
  await manager.change('restore', [target('a', 3)])
  await manager.change('restore', [target('a', 3)])
  assert.deepEqual(ids(await author.list('hidden')), ['b', 'a'])
  await author.change('unhide', [target('a', 4), target('b', 2)])
  await author.change('hide', pair, 409)
  assert.deepEqual(ids(await author.list()), ['c', 'b', 'a'])
  assert.deepEqual(await author.excluded(cached), { status: 'ok', excludedIds: [] })
  await audit(s)
}
async function audit({ db, member, admin }: Scenario) {
  const events = await db.generationHistoryEvent.findMany({
    where: { historyId: 'a' },
    orderBy: { version: 'asc' },
    select: { action: true, actorId: true, version: true },
  })
  assert.deepEqual(
    events,
    ['hide', 'trash', 'restore', 'unhide'].map((action, i) => ({
      action,
      version: i + 2,
      actorId: i === 0 || i === 3 ? member.userId : admin.userId,
    })),
  )
  assert.equal(await db.generationHistoryEvent.count({ where: { historyId: { in: ['a', 'b', 'c'] } } }), 6)
}
async function mixed(s: Scenario) {
  const manager = api(s, s.admin)
  const employee = api(s, s.member)
  const cached = ['c', 'b', ...Array.from({ length: 98 }, (_, i) => 'unused_' + i)]
  await manager.change('hide', [target('c')])
  await manager.change('trash', [target('c', 2), target('b', 3)])
  assert.deepEqual(await employee.excluded(cached), { status: 'ok', excludedIds: ['c', 'b'] })
  await manager.change('restore', [target('b', 4), target('c', 3)])
  assert.deepEqual(await employee.excluded(cached), { status: 'ok', excludedIds: [] })
  assert.deepEqual(ids(await manager.list('hidden')), ['c'])
  await manager.change('unhide', [target('c', 4)])
}

async function protectedItems(s: Scenario) {
  const { admin, member, db } = s
  const owner = api(s, member),
    manager = api(s, admin)
  await db.generationHistory.createMany({
    data: [
      record(s, 'old', { trashedAt: createdAt }),
      record(s, 'pending', { state: 'pending', pendingReview: true }),
      record(s, 'review', { state: 'failed', pendingReview: true, hiddenAt: createdAt }),
      record(s, 'foreign', { projectId: s.other.id, trashedAt: createdAt }),
      record(s, 'other', { ownerNamespace: 'ns_other', hiddenAt: createdAt }),
      record(s, 'movie', { kind: 'video' }),
      record(s, 'clear'),
    ],
  })
  const before = await db.generationHistory.findMany({ orderBy: { id: 'asc' } })
  const events = await db.generationHistoryEvent.count()
  for (const id of ['review', 'pending']) {
    const items = [target('clear'), target(id)]
    await manager.change('trash', items, 409)
    await owner.change('hide', items, 409)
    assert.equal((await owner.list()).items.find((i) => i.id === id)?.protectedReason, 'pending')
  }
  await manager.change('trash', [target('clear'), target('review', 9)], 409)
  for (const id of ['foreign', 'movie', 'other', 'missing'])
    await manager.change('trash', [target('clear'), target(id)], 403)
  assert.deepEqual(await db.generationHistory.findMany({ orderBy: { id: 'asc' } }), before)
  assert.equal(await db.generationHistoryEvent.count(), events)
  const trash = await manager.list('trash')
  assert.deepEqual(ids(trash), ['old'])
  assert.equal(trash.items[0]!.reviewAfter, '2025-03-31T11:45:22.101Z')
  assert.deepEqual(await owner.excluded(['old', 'other', 'foreign', 'movie', 'pending', 'review']), {
    status: 'ok',
    excludedIds: ['old'],
  })
  await manager.change('restore', [target('old')])
  assert.ok(ids(await owner.list()).includes('old'))
  await owner.change('hide', [target('movie')], 200, 'video')
  assert.deepEqual(ids(await owner.list('hidden', 'video')), ['movie'])
  assert.deepEqual(ids(await manager.list('normal', 'video')), ['movie'])
  assert.deepEqual(await owner.excluded(['movie'], 'video'), { status: 'ok', excludedIds: ['movie'] })
  await owner.change('unhide', [target('movie', 2)], 200, 'video')
}

async function artifacts(s: Scenario) {
  const { member, admin, env, db } = s
  const first = await seedOutput(s, 1),
    second = await seedOutput(s, 2),
    foreign = await seedOutput(s, 3, s.other.id)
  await videoTransfer(s)
  const receipt = record(s, 'outputs', {
    outputs: [
      { ...first.output, fileName: 'old.png', byteSize: 1, prompt: 'private', key: 'private', cost: 999 },
      second.output,
      foreign.output,
      null,
    ],
  })
  await db.generationHistory.create({ data: receipt })
  const manager = api(s, admin),
    author = api(s, member)
  const current = async () => (await manager.list()).items.find((i) => i.id === 'outputs')
  const item = await current()
  assert.deepEqual(item, {
    ...target('outputs'),
    model: 'fixture-model',
    state: 'succeeded',
    mine: false,
    createdAt: createdAt.toISOString(),
    outputs: [first.output, second.output],
    protectedReason: null,
    trashedAt: null,
    reviewAfter: null,
  })
  await transfer(s, item!.outputs[0]!, first.bytes)
  await transfer(s, item!.outputs[1]!, second.bytes)
  await rejectMismatch(s, first.output.assetId, second.output.versionId)
  const { assetId, versionId } = first.output
  await concurrentReference(s, assetId, versionId)
  await db.generationHistory.create({
    data: record(s, 'mismatch', { outputs: [{ ...second.output, versionId }] }),
  })
  const mismatch = (await manager.list()).items.find((i) => i.id === 'mismatch')
  assert.deepEqual(mismatch?.outputs, [])
  assert.equal(mismatch?.protectedReason, null)
  const holds = env.platform.activeHolds(versionId)
  assert.ok(holds.length > 0)
  assert.equal((await current())?.protectedReason, 'referenced')
  await manager.change('trash', [target('clear'), target('outputs')], 409)
  await author.change('hide', [target('outputs')])
  assert.equal((await current())?.protectedReason, 'referenced')
  assert.equal((await current())?.version, 2)
  assert.deepEqual(env.platform.activeHolds(versionId), holds)
  assert.deepEqual(
    (await db.generationHistory.findUnique({ where: { id: 'outputs' } }))?.outputs,
    receipt.outputs,
  )
  assert.deepEqual(
    env.platform.readGrants.map((g) => g.purpose),
    ['transfer', 'transfer', 'transfer'],
  )
}

async function pagination(s: Scenario) {
  const { member, admin, platform, db, ctx, group } = s
  const entries = Array.from({ length: 51 }, (_, i) =>
    record(s, 'vid_' + (100 + i), { kind: 'video', createdAt: new Date('2026-12-01T00:00:00Z') }),
  )
  await db.generationHistory.createMany({ data: entries })
  const author = api(s, member)
  const page = await author.list('normal', 'video')
  assert.equal(page.items.length, 50)
  assert.ok(page.nextCursor)
  const remaining = await author.list('normal', 'video', page.nextCursor)
  assert.equal(remaining.nextCursor, null)
  assert.deepEqual([...ids(page), ...ids(remaining)], [...entries.map((e) => e.id).reverse(), 'movie'])
  const query = '?kind=video&view=normal&cursor=' + page.nextCursor
  assert.equal((await api(s, admin).request(query)).status, 400)
  assert.equal((await author.request(query.replace('video', 'image'))).status, 400)
  const targets = page.items.map(({ id, version }) => ({ id, version }))
  await author.change('hide', targets, 200, 'video')
  assert.deepEqual(ids(await author.list('hidden', 'video')), ids(page))
  await author.change(
    'unhide',
    targets.map(({ id }) => target(id, 2)),
    200,
    'video',
  )
  const platformApi = api(s, platform)
  const normal = '?kind=image&view=normal'
  assert.equal((await platformApi.request(normal)).status, 403)
  await updateMemberRole(ctx, admin.cookie, group.workspaceId, platform.userId, 'member')
  assert.equal((await platformApi.list()).canManage, true)
  await platformApi.change('trash', [target('clear')])
  await updateMemberRole(ctx, admin.cookie, group.workspaceId, platform.userId, 'viewer')
  assert.equal((await platformApi.list()).canManage, false)
  await platformApi.change('restore', [target('clear', 2)], 403)
  await api(s, admin).change('restore', [target('clear', 2)])
  await updateMemberRole(ctx, admin.cookie, group.workspaceId, member.userId, 'viewer')
  await author.change('hide', [target('a', 5)], 403)
  const [file] = (await author.list('hidden')).items.find((i) => i.id === 'outputs')!.outputs
  await removeMember(ctx, admin.cookie, group.workspaceId, member.userId)
  const denied = await requestReadGrant(
    ctx,
    { ...group, account: member },
    s.project,
    file!.assetId,
    file!.versionId,
    'transfer',
  )
  assert.equal(denied.status, 403)
  assert.equal((await author.request(query)).status, 403)
  assert.equal((await author.request('/visibility', { kind: 'image', ids: ['outputs'] })).status, 403)
  await author.change('unhide', [target('outputs', 2)], 403)
}

async function videoTransfer(s: Scenario) {
  const movie = await seedOutput(s, 4, s.project.id, true)
  await s.db.generationHistory.update({ where: { id: 'movie' }, data: { outputs: [movie.output] } })
  const [video] = (await api(s, s.member).list('normal', 'video')).items
  assert.deepEqual(video!.outputs, [movie.output])
  await transfer(s, video!.outputs[0]!, movie.bytes)
}
async function rejectMismatch(s: Scenario, assetId: string, otherVersion: string) {
  const mismatch = await requestReadGrant(s.ctx, s.group, s.project, assetId, otherVersion, 'transfer')
  assert.equal(mismatch.status, 403)
}

async function concurrentReference(s: Scenario, assetId: string, versionId: string) {
  const { admin, ctx, group, db, store } = s
  const scope = {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    projectId: s.project.id,
    userId: admin.userId,
    canManage: true,
    canWrite: true,
  }
  const before = await db.generationHistoryEvent.count()
  // 另一个项目在管理员复权期间完成引用。已进入事务的回收也必须整批撤销。
  await assert.rejects(
    store.generationHistory.change(
      scope,
      { kind: 'image', action: 'trash', items: [target('clear'), target('outputs')] },
      async () => {
        const attach = await ctx.client.request(
          assetsPath(group, s.other.id) + '/' + assetId + '/references',
          {
            method: 'POST',
            cookie: admin.cookie,
            body: { versionId },
          },
        )
        assert.equal(attach.status, 201)
      },
    ),
    { code: 'GENERATION_HISTORY_CONFLICT' },
  )
  assert.equal(await db.generationHistoryEvent.count(), before)
  const page = await api(s, admin).list()
  for (const id of ['clear', 'outputs']) assert.equal(page.items.find((i) => i.id === id)?.version, 1)
}
