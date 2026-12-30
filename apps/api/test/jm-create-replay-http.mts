import { seedBaseProfiles, taskCreateBody } from './support/jm-http-narration-fixtures.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { request } from 'node:http'
import { fileURLToPath } from 'node:url'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import {
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'
import { createApiClient } from './support/identity-http-client.mts'
import { frameStudioApiEnv } from './support/frame-studio-env.mts'
import {
  assertJmError,
  jmTaskPath,
  listTasks,
  tasksOf,
  taskOf,
  setDefaultLibrary,
  defaultAuthorization,
} from './support/jm-http-flow.mts'
import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import {
  createSegTask,
  segmentationBase,
  getTaskOf,
  updateTaskOf,
  otherProject,
} from './support/jm-005-http-flow.mts'
import { readHistory, tourTaskBody } from './support/jm-007-tour-http-flow.mts'
import { deleteTask, restoreTask, purgeTask, trashEntryOf, purgeOf } from './support/jm-016-recycle-flow.mts'
import {
  createActiveAccount,
  inviteMember,
  acceptInvitation,
  removeMember,
  revokeEntitlement,
} from './support/permissions-http-flow.mts'

type Base = Awaited<ReturnType<typeof segmentationBase>>
const draft = { name: '春日口播', kind: 'narration', script: '草木初生。', budget: 131 }
const intent = { ...draft, idempotencyKey: 'Abc_123-45678901' }
const rows = async (b: Base) => tasksOf(await listTasks(b.ctx, b.group, b.project))
const post = async (b: Base, body: unknown = intent) => taskOf(await createSegTask(b, body), 201)
async function conflict(b: Base, body: unknown = intent) {
  assertJmError(await createSegTask(b, body), b.group, 409, 'JM_TASK_CONFLICT')
}

test('JM-001/007 创建回执丢失、并发与删除重放', async (t) => {
  const h = await startJmConcurrencyHarness('JM 创建意图')
  t.after(() => h.env.stop())
  const base = (slug: string) => segmentationBase(h.context(), h.simulator(), slug)
  await t.test('丢弃创建回执，重启按原键找回，编辑后只读最新版', async () =>
    lostReceipt(h, await base('lost')),
  )
  await t.test('非法键、旧请求和首次正文冲突互不污染', async () => keys(await base('keys')))
  await t.test('模型目录变化不重选，无键旧稿可读，重放不提交新单', async () =>
    modelReplay(await base('catalog')),
  )
  await t.test('同项目两账号与另一项目隔离，移除成员和关闭工作台拒绝回读', async () =>
    accounts(await base('owners')),
  )
  await t.test('回收和清空不可重建，恢复后返回原任务', async () => removed(await base('removed')))
  await t.test('带看首次路线与操作各一条，设置异文拒绝', async () => tour(h, await base('tours')))
  await t.test('默认库瞬时失败并重启后按原键恢复，后续重放不重复持有', async () =>
    recoverDefault(h, await base('default-recovery')),
  )
  await t.test('创建时无默认库或授权无效，重放不追套后来新设的默认库', async () =>
    laterDefault(h, await base('default-later')),
  )
  await t.test('双 API 进程同键并发只套一次默认库，异文竞争只有一方创建', async () =>
    race(h, await base('race')),
  )
  assert.equal(h.simulator().operations.filter((op) => op.kind === 'submit').length, 0)
})

async function lostReceipt(h: JmConcurrencyHarness, b: Base) {
  const url = new URL(jmTaskPath(b.group, b.project.id), h.env.base)
  await new Promise<void>((resolve, reject) => {
    const req = request(
      url,
      { method: 'POST', headers: { cookie: b.group.account.cookie, 'content-type': 'application/json' } },
      (res) => {
        res.destroy()
        resolve()
      },
    )
    req.on('error', reject)
    req.end(JSON.stringify(intent))
  })
  await h.env.restart()
  const fresh = { ...b, ctx: h.context() }
  const before = await rows(fresh)
  assert.equal(before.length, 1)
  const first = await post(fresh)
  assert.equal(first.id, before[0]?.id)
  const edited = taskOf(
    await updateTaskOf(fresh, first.id, {
      name: '春日修订',
      script: '风吹草低。',
      scene: '山坡',
      budget: 113,
      speed: 5,
      expectedVersion: first.version,
    }),
    200,
  )
  assert.deepEqual(await post(fresh), edited)
  assert.deepEqual(taskOf(await getTaskOf(fresh, first.id), 200), edited)
  assert.equal((await rows(fresh)).length, 1)
}

async function keys(b: Base) {
  for (const idempotencyKey of [
    null,
    1,
    {},
    [],
    true,
    '',
    'a'.repeat(15),
    'z'.repeat(97),
    intent.idempotencyKey + ' ',
    intent.idempotencyKey + '.',
  ]) {
    assertJmError(await createSegTask(b, { ...draft, idempotencyKey }), b.group, 400, 'INVALID_JM_INPUT')
  }
  assert.equal((await rows(b)).length, 0)
  const first = await post(b)
  assert.equal((await post(b, { ...intent, speed: 6.3, name: ' 春日口播 ' })).id, first.id)
  for (const diff of [
    { script: '新稿' },
    { budget: 121 },
    { credit_budget: 121 },
    { duration_source: 'auto' },
    { modelProfileKey: 'absent' },
  ])
    await conflict(b, { ...intent, ...diff })
  const { kind, ...update } = intent
  assertJmError(
    await updateTaskOf(b, first.id, { ...update, scene: '', speed: 5, expectedVersion: first.version }),
    b.group,
    400,
    'INVALID_JM_INPUT',
  )
  assert.notEqual((await post(b, { ...draft, kind, idempotencyKey: 'Z'.repeat(96) })).id, first.id)
  assert.notEqual((await post(b, draft)).id, (await post(b, draft)).id)
  assert.equal((await rows(b)).length, 4)
}

async function accounts(b: Base) {
  const { ctx, group } = b
  const { cookie } = group.account
  const first = await post(b)
  const another = await post({ ...b, project: await otherProject(b) })
  const account = await createActiveAccount(ctx, 'jm-creation@example.test', '第二人')
  const member = { ...b, group: { ...group, account } }
  assert.equal((await createSegTask(member, intent)).status, 403)
  await acceptInvitation(
    ctx,
    account.cookie,
    await inviteMember(ctx, cookie, group.workspaceId, account.email, 'member'),
  )
  const second = await post(member)
  assert.equal(new Set([first.id, another.id, second.id]).size, 3)
  assert.equal((await post(member)).id, second.id)
  await removeMember(ctx, cookie, group.workspaceId, account.userId)
  assert.equal((await createSegTask(member, intent)).status, 403)
  assert.equal((await post(b)).id, first.id)
  assert.equal((await rows(b)).length, 2)
  await revokeEntitlement(ctx, cookie, group.workspaceId, 'jm')
  assert.equal((await createSegTask(b, intent)).status, 403)
}

async function removed(b: Base) {
  const task = await post(b)
  const args = [b.ctx, b.group, b.project.id, task.id] as const
  const remove = async () => trashEntryOf(await deleteTask(...args, { confirmed: true }))
  await remove()
  await conflict(b)
  assert.equal((await restoreTask(...args)).status, 200)
  assert.deepEqual(await post(b), taskOf(await getTaskOf(b, task.id), 200))
  await remove()
  purgeOf(await purgeTask(...args, { confirmed: true }))
  await conflict(b)
  assert.equal((await rows(b)).length, 0)
}

async function tour(h: JmConcurrencyHarness, b: Base) {
  const body = tourTaskBody({ idempotencyKey: intent.idempotencyKey })
  const first = await post(b, body)
  const settings = body.tour_settings as Record<string, unknown>
  assert.deepEqual(
    await post(b, { ...body, tour_settings: Object.fromEntries(Object.entries(settings).reverse()) }),
    first,
  )
  await conflict(b, { ...body, tour_settings: { ...settings, notes: '换一条路线' } })
  const history = await readHistory({ ...b, platform: h.env.platform }, first.id)
  assert.equal(history.status, 200)
  const data = history.body as { operations: unknown[]; route_versions: unknown[] }
  assert.deepEqual([data.operations.length, data.route_versions.length], [1, 1])
}

async function race(h: JmConcurrencyHarness, b: Base) {
  const { ctx, group } = b
  const { platform, space } = h.env
  const lib = await createReadyLibrary(ctx, group, { name: '初始库', seed: 82 })
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: lib.id })).status, 200)
  const api = await startOnFreePort({
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    args: ['apps/api/dist/main.js'],
    env: (port) => ({
      ...frameStudioApiEnv({ runtimeEnv: space.runtimeEnv, platformUrl: platform.url, extraEnv: {} }, port),
      NODE_ENV: 'test',
    }),
    health: (port) => 'http://127.0.0.1:' + port + '/health',
    label: 'JM 创建第二进程',
  })
  try {
    const peer = { ...b, ctx: { ...ctx, client: createApiClient('http://127.0.0.1:' + api.port) } }
    const before = platform.holdEvents.length
    const [a, c] = await Promise.all([post(b), post(peer)])
    assert.equal(a.id, c.id)
    const current = taskOf(await getTaskOf(b, a.id), 200)
    assert.equal(current.libraryId, lib.id)
    assert.equal(current.version, 2)
    assert.ok(current.media.person && current.media.voice)
    assert.equal((await setDefaultLibrary(ctx, group, { libraryId: null })).status, 200)
    assert.deepEqual(await post(peer), current)
    assert.equal(platform.holdEvents.length - before, 2)
    const next = { ...intent, idempotencyKey: 'concurrent-drafts' }
    const results = await Promise.all([
      createSegTask(b, next),
      createSegTask(peer, { ...next, script: '另写一稿' }),
    ])
    assert.deepEqual(
      results.map((r) => r.status).sort((a, b) => a - b),
      [201, 409],
    )
    assertJmError(
      results.find((r) => r.status === 409)!,
      group,
      409,
      'JM_TASK_CONFLICT',
    )
    assert.equal((await rows(b)).length, 2)
  } finally {
    await api.running.stop()
  }
}

async function modelReplay(b: Base) {
  const { namespace } = b.group
  const key = intent.idempotencyKey
  seedBaseProfiles(b.simulator, namespace)
  const body = taskCreateBody({ idempotencyKey: key })
  const legacy = await post(b, draft)
  const saved = await post(b, body)
  b.simulator.setProfileEnabled(namespace, 'video-primary', false)
  const requests = b.simulator.requests.length
  const replay = await post(b, body)
  assert.deepEqual(replay, saved)
  assert.equal(b.simulator.requests.length, requests)
  assert.doesNotMatch(
    JSON.stringify(replay),
    /idempotencyKey|createRequestDigest|create_request_digest|Abc_123-45678901/u,
  )
  assert.deepEqual(taskOf(await getTaskOf(b, legacy.id), 200), legacy)
}

async function recoverDefault(h: JmConcurrencyHarness, b: Base) {
  const { ctx, group } = b
  const first = await createReadyLibrary(ctx, group, { name: '首次默认库', seed: 82 })
  const second = await createReadyLibrary(ctx, group, { name: '后来默认库', seed: 83 })
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: first.id })).status, 200)
  const body = { ...draft, idempotencyKey: 'jm-recovery-probe-0001' }
  h.env.platform.failNext('hold')
  assertJmError(await createSegTask(b, body), group, 503, 'PLATFORM_UNAVAILABLE')
  const pending = taskOf(await getTaskOf(b, (await rows(b))[0]!.id), 200)
  assert.deepEqual(
    [pending.libraryId, pending.materialRevision, pending.media.person, pending.media.voice],
    [null, null, null, null],
  )
  await h.env.restart()
  const fresh = { ...b, ctx: h.context() }
  assert.equal((await setDefaultLibrary(fresh.ctx, fresh.group, { libraryId: second.id })).status, 200)
  const recovered = taskOf(await createSegTask(fresh, body), 201)
  assert.equal(recovered.id, pending.id)
  assert.equal(recovered.libraryId, first.id)
  assert.equal(recovered.libraryName, first.name)
  assert.equal(recovered.version, 2)
  assert.match(recovered.materialRevision ?? '', /^[0-9a-f]{16}$/u)
  assert.ok(recovered.media.person && recovered.media.voice)
  const prefix = 'jm-task:' + pending.id + ':'
  const events = h.env.platform.holdEvents.filter((event) => event.holderId.startsWith(prefix))
  assert.deepEqual(
    {
      active: events.filter((event) => event.action === 'acquire' && event.outcome === 'active').length,
      duplicate: events.filter((event) => event.outcome === 'already_active').length,
      faults: events.filter((event) => event.outcome === 'fault').length,
    },
    { active: 2, duplicate: 0, faults: 1 },
  )
  for (const role of ['person', 'voice'] as const) {
    const holder = prefix + role
    const versionId = events.find(
      (event) => event.action === 'acquire' && event.outcome === 'active' && event.holderId === holder,
    )?.versionId
    assert.ok(versionId)
    assert.equal(h.env.platform.isHeld(versionId, holder), true)
    assert.equal(h.env.platform.activeHolds(versionId).filter((value) => value === holder).length, 1)
  }
  const settle = h.env.platform.holdEvents.length
  assert.deepEqual(taskOf(await createSegTask(fresh, body), 201), recovered)
  assert.equal(h.env.platform.holdEvents.length, settle)
  await conflict(fresh, { ...body, script: '后来的另一稿。' })
  assert.equal((await rows(fresh)).length, 1)
}

async function laterDefault(h: JmConcurrencyHarness, b: Base) {
  const { ctx, group } = b
  const plain = { ...intent, idempotencyKey: 'jm-later-default-0001' }
  const created = await post(b, plain)
  assert.deepEqual([created.libraryId, created.materialRevision, created.media.person], [null, null, null])
  const library = await createReadyLibrary(ctx, group, { name: '后来才设的默认库', seed: 84 })
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: library.id })).status, 200)
  assert.deepEqual(await post(b, plain), created)
  const expired = await createReadyLibrary(ctx, group, {
    name: '授权过期默认库',
    seed: 85,
    authorization: defaultAuthorization({ validUntil: '2020-01-01T00:00:00.000Z' }),
  })
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: expired.id })).status, 200)
  const skippedBody = { ...intent, idempotencyKey: 'jm-expired-default-0001' }
  const skipped = await post(b, skippedBody)
  assert.deepEqual([skipped.libraryId, skipped.materialRevision, skipped.media.person], [null, null, null])
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: library.id })).status, 200)
  assert.deepEqual(await post(b, skippedBody), skipped)
  const prefix = 'jm-task:' + created.id + ':'
  assert.equal(h.env.platform.holdEvents.filter((event) => event.holderId.startsWith(prefix)).length, 0)
}
