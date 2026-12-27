import { pauseHistoryRelease } from './support/project-history-release.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { tamperHistoryOutputSha } from '../../../infrastructure/database/support/cy-008-test-db.mts'
import { assertEditError, createEditFixture } from './support/edit-approval-http-flow.mts'
import { createProjectHistoryHttpHarness } from './support/project-history-http-env.mts'
import { addWorkspaceAccount } from './support/reference-http-flow.mts'

const h = createProjectHistoryHttpHarness({
  batch: 'histmaint',
  label: '历史到期清理与恢复校验 API',
})

before(h.before)
after(h.after)

function projectDatabaseUrl(): string {
  return h.env().space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!
}

async function recycleForTest(fixture: Parameters<typeof h.request>[0], historyId: string): Promise<void> {
  await h.request(fixture, `/${historyId}/recycle`, { method: 'POST', body: { confirmed: true } })
}

test('恢复摘要不一致时明确拒绝，修正后可恢复', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histmismatch')
  await recycleForTest(fixture.target, entry.historyId)
  await tamperHistoryOutputSha(projectDatabaseUrl(), entry.historyId, 'b'.repeat(64))
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} }),
    409,
    'HISTORY_DIGEST_MISMATCH',
  )
  const stillDeleted = h.detailOf(await h.request(fixture.target, `/${entry.historyId}`))
  assert.equal(stillDeleted.deleted, true)
  await tamperHistoryOutputSha(projectDatabaseUrl(), entry.historyId, final.outputSha256)
  const restored = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} }),
  )
  assert.equal(restored.restored, true)
})

test('超过 60 天拒绝恢复并标记已过期不可恢复', async () => {
  const expired = await h.createFinalHistory('histexpired')
  await recycleForTest(expired.fixture.target, expired.entry.historyId)
  await h.backdateExpiry(expired.entry.historyId)
  const expiredRestore = await h.request(expired.fixture.target, `/${expired.entry.historyId}/restore`, {
    method: 'POST',
    body: {},
  })
  assertEditError(expiredRestore, 410, 'HISTORY_EXPIRED')
  assert.equal((expiredRestore.body as { message?: string }).message, '该成片已超过恢复期限')
  const detail = h.detailOf(await h.request(expired.fixture.target, `/${expired.entry.historyId}`))
  assert.equal(detail.expired, true)
  assert.equal(detail.restorable, false)
  assert.equal(detail.purged, false)
})

test('实际到期清理释放持有并拒绝已清理访问', async () => {
  const expired = await h.createFinalHistory('histpurge')
  const outputVersionId = expired.final.outputVersionId
  const holdId = `animation:${expired.final.renderId}`
  assert.ok(h.env().platform.activeHolds(outputVersionId).includes(holdId))
  await recycleForTest(expired.fixture.target, expired.entry.historyId)
  await h.backdateExpiry(expired.entry.historyId)

  const purgeBody = h.bodyOf(
    await h.request(expired.fixture.target, '/maintenance/purge', {
      method: 'POST',
      body: { limit: 20 },
    }),
  )
  assert.equal(purgeBody.retentionDays, 60)
  assert.equal(purgeBody.examined, 1)
  const purged = purgeBody.purged as { historyId: string; outcome: string; holdId: string | null }[]
  assert.equal(purged.length, 1)
  assert.equal(purged[0]?.historyId, expired.entry.historyId)
  assert.equal(purged[0]?.outcome, 'purged')
  assert.equal(purged[0]?.holdId, holdId)
  assert.equal(h.env().platform.activeHolds(outputVersionId).includes(holdId), false)
  const releaseEvents = h
    .env()
    .platform.holdEvents.filter((event) => event.action === 'release' && event.holderId === holdId)
  assert.equal(releaseEvents.length, 1)
  assert.equal(releaseEvents[0]?.outcome, 'released')

  const purgedDetail = h.detailOf(await h.request(expired.fixture.target, `/${expired.entry.historyId}`))
  assert.equal(purgedDetail.purged, true)
  assert.ok(purgedDetail.purgedAt)
  assertEditError(
    await h.request(expired.fixture.target, `/${expired.entry.historyId}/restore`, {
      method: 'POST',
      body: {},
    }),
    410,
    'HISTORY_PURGED',
  )
  const accessResponse = await h.request(expired.fixture.target, `/${expired.entry.historyId}/access`, {
    method: 'POST',
    body: { purpose: 'preview' },
  })
  assert.equal(accessResponse.status, 410, accessResponse.text)
  assert.equal(h.listOf(await h.request(expired.fixture.target)).total, 0)
  const deletedAfterPurge = h.listOf(await h.request(expired.fixture.target, '?deleted=1'))
  assert.equal(deletedAfterPurge.total, 1)
  assert.equal(deletedAfterPurge.entries[0]?.purged, true)
})

test('清理释放持有失败时保留记录供重试', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histretry')
  const holdId = `animation:${final.renderId}`
  await recycleForTest(fixture.target, entry.historyId)
  await h.backdateExpiry(entry.historyId)

  h.env().platform.failNext('release')
  const failedRun = h.bodyOf(
    await h.request(fixture.target, '/maintenance/purge', { method: 'POST', body: { limit: 10 } }),
  )
  const failed = failedRun.failed as { historyId: string; outcome: string; reason: string | null }[]
  assert.equal(failed.length, 1)
  assert.equal(failed[0]?.outcome, 'failed')
  assert.equal(typeof failed[0]?.reason, 'string')
  assert.equal((failedRun.purged as unknown[]).length, 0)
  const stillThere = h.detailOf(await h.request(fixture.target, `/${entry.historyId}`))
  assert.equal(stillThere.purged, false)
  assert.ok(h.env().platform.activeHolds(final.outputVersionId).includes(holdId))

  const retried = h.bodyOf(
    await h.request(fixture.target, '/maintenance/purge', { method: 'POST', body: { limit: 10 } }),
  )
  assert.equal((retried.purged as unknown[]).length, 1)
  assert.equal((retried.failed as unknown[]).length, 0)
  assert.equal(h.env().platform.activeHolds(final.outputVersionId).includes(holdId), false)
  assert.equal(h.detailOf(await h.request(fixture.target, `/${entry.historyId}`)).purged, true)
})

test('拒绝非法请求与越权项目访问', async () => {
  const { fixture, entry } = await h.createFinalHistory('histinvalid')
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/access`, {
      method: 'POST',
      body: { purpose: 'unknown' },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/access`, {
      method: 'POST',
      body: { purpose: 'preview', extra: true },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/references`, {
      method: 'POST',
      body: { holderId: '' },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/restore`, {
      method: 'POST',
      body: { unexpected: true },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/references/missing/release`, {
      method: 'POST',
      body: {},
    }),
    404,
    'HISTORY_REFERENCE_NOT_FOUND',
  )
  assertEditError(
    await h.ctx().client.request('/v1/workbench/workspaces/missing/workbenches/cy/projects/missing/history', {
      cookie: fixture.target.group.account.cookie,
    }),
    403,
    'WORKBENCH_FORBIDDEN',
  )
})

test('列表自动清理只处理本人已到期记录，失败后重启并发访问仅释放一次', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histauto')
  const { target } = fixture
  const holdId = `animation:${final.renderId}`
  const events = () =>
    h.env().platform.holdEvents.filter((e) => e.action === 'release' && e.holderId === holdId)
  const deleted = async (cookie?: string) =>
    h.listOf(await h.request(target, '?deleted=1', cookie ? { cookie } : {})).entries[0]
  await recycleForTest(target, entry.historyId)
  assert.equal((await deleted())?.expired, false)
  await h.backdateExpiry(entry.historyId)
  const foreign = await createEditFixture(h.ctx(), 'histother')
  assert.equal(h.listOf(await h.request(foreign.target, '?deleted=1')).total, 0)
  assert.equal(
    (await h.request(target, '?deleted=1', { cookie: foreign.target.group.account.cookie })).status,
    403,
  )
  for (const role of ['viewer', 'member'] as const) {
    const cookie = await addWorkspaceAccount(h.ctx(), target.group, `histauto-${role}@example.test`, role)
    assert.equal((await deleted(cookie))?.purged, false)
  }
  assert.equal(events().length, 0)
  h.env().platform.failNext('release')
  assert.equal(h.listOf(await h.request(target)).total, 0)
  assert.deepEqual(
    events().map((e) => e.outcome),
    ['fault'],
  )
  assert.ok(h.env().platform.activeHolds(final.outputVersionId).includes(holdId))
  await h.restart()
  await Promise.all([deleted(), deleted()])
  assert.equal((await deleted())?.purged, true)
  assert.deepEqual(
    events().map((e) => e.outcome),
    ['fault', 'released'],
  )
  assert.equal(h.env().platform.activeHolds(final.outputVersionId).includes(holdId), false)
})

for (const purge of [false, true]) {
  test('恢复校验跨过到期边界时拒绝写回，' + (purge ? '已清理' : '尚未清理'), async () => {
    const { fixture, entry, final } = await h.createFinalHistory(purge ? 'histlate' : 'histdue')
    const { target } = fixture
    await recycleForTest(target, entry.historyId)
    const gate = h.env().platform.pauseNextRead({ chunkSize: 16 })
    const restoring = h.request(target, `/${entry.historyId}/restore`, { method: 'POST', body: {} })
    try {
      await Promise.race([
        gate.started,
        restoring.then((response) => assert.fail('未进入恢复读取 ' + response.status)),
      ])
      await h.backdateExpiry(entry.historyId)
      if (purge) {
        const deleted = h.listOf(await h.request(target, '?deleted=1'))
        assert.equal(deleted.entries[0]?.purged, true)
      }
    } finally {
      gate.release()
    }
    assertEditError(await restoring, 410, purge ? 'HISTORY_PURGED' : 'HISTORY_EXPIRED')
    assert.equal(h.env().platform.isHeld(final.outputVersionId, `animation:${final.renderId}`), !purge)
    assert.equal(h.listOf(await h.request(target)).total, 0)
  })
}

for (const automatic of [true, false]) {
  test('释放已生效但未回执时列表可读且禁止并发重复清理：' + (automatic ? '自动' : '管理'), async (t) => {
    const {
      fixture: { target },
      entry,
      final,
    } = await h.createFinalHistory(automatic ? 'histlease' : 'histadmin')
    await recycleForTest(target, entry.historyId)
    await h.backdateExpiry(entry.historyId)
    const holder = 'animation:' + final.renderId
    const platform = h.env().platform
    const gate = pauseHistoryRelease(t, platform.url, holder)
    const list = () => h.request(target, '?deleted=1')
    const first = automatic
      ? list()
      : h.request(target, '/maintenance/purge', { method: 'POST', body: { limit: 1 } })
    try {
      await Promise.race([gate.started, first.then((r) => assert.fail('未等到持有释放 ' + r.status))])
      assert.equal(platform.isHeld(final.outputVersionId, holder), false)
      const pending = h.listOf(await (automatic ? first : list())).entries[0]
      assert.equal(pending?.purged, false)
      assert.equal(pending?.restorable, false)
      assert.equal(h.listOf(await list()).entries[0]?.purged, false)
      assertEditError(
        await h.request(target, '/' + entry.historyId + '/restore', { method: 'POST', body: {} }),
        410,
        'HISTORY_EXPIRED',
      )
      assert.equal(
        platform.holdEvents.filter((e) => e.action === 'release' && e.holderId === holder).length,
        1,
      )
    } finally {
      gate.reply(true)
    }
    if (!automatic) assert.equal((h.bodyOf(await first).purged as unknown[]).length, 1)
  })
}

test('中台已释放后丢答，重启按原版本与持有重试', async (t) => {
  const {
    fixture: { target },
    entry,
    final,
  } = await h.createFinalHistory('histlost')
  await recycleForTest(target, entry.historyId)
  await h.backdateExpiry(entry.historyId)
  const platform = h.env().platform
  const holder = 'animation:' + final.renderId
  const gate = pauseHistoryRelease(t, platform.url, holder)
  const purge = () => h.request(target, '/maintenance/purge', { method: 'POST', body: { limit: 1 } })
  gate.reply(false)
  const failed = h.bodyOf(await purge())
  assert.equal((failed.failed as unknown[]).length, 1)
  assert.equal(platform.isHeld(final.outputVersionId, holder), false)
  await h.restart()
  assert.equal(h.detailOf(await h.request(target, '/' + entry.historyId)).purged, false)
  assert.equal((h.bodyOf(await purge()).purged as unknown[]).length, 1)
  assert.equal(h.bodyOf(await purge()).examined, 0)
  assert.deepEqual(
    platform.holdEvents
      .filter((e) => e.action === 'release' && e.holderId === holder)
      .map((e) => e.versionId),
    [final.outputVersionId, final.outputVersionId],
  )
})
