import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { Scope, Snapshot, Run } from '../src/hypit-runs/types.ts'
import { useOutboxHarness } from './support/worker-outbox-recovery-checks.mts'
import type { HypitRunStore } from '../src/asset-store-hypit-runs.ts'

const harness = useOutboxHarness()
const scope: Scope = {
  ownerNamespace: 'synthetic',
  workspaceId: 'ws',
  workbench: 'ic',
  projectId: 'project',
  userId: 'creator',
}
const url = () => harness().space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!
async function connect() {
  const mod = (await import(
    new URL('../dist/asset-store-hypit-runs.js', import.meta.url).href
  )) as typeof import('../src/asset-store-hypit-runs.ts')
  return new mod.HypitRunStore({ accessDatabaseUrls: () => ({ assetsUrl: url() }) })
}
function snapshot(): Snapshot {
  return {
    source: { canvasId: 'c', expectedVersion: 1, images: [], proposalTurnKey: randomUUID() },
    grantId: 'g',
    revision: 1,
    files: {},
    entryFile: 'a.svml',
    inputs: [],
    image: 'synthetic',
    license: 'internal-synthetic',
    price: 'internal-no-charge',
    plan: {
      width: 10,
      height: 10,
      target: 'a.video',
      frameCount: 30,
      frameRate: 30,
      durationSeconds: 1,
      projectSha256: 'a'.repeat(64),
      programSha256: 'b'.repeat(64),
    },
  }
}
async function claim(store: HypitRunStore) {
  const draft = await store.prepare(scope, snapshot())
  await store.submit(draft, randomUUID())
  const run = await store.claim()
  assert.ok(run)
  assert.equal(run.id, draft.id)
  return run
}
test('IC-013 受理同键去重，竞争领取只成功一次，中断过期后不再执行', async (t) => {
  const a = await connect(),
    b = await connect()
  t.after(async () => {
    await a.onApplicationShutdown()
    await b.onApplicationShutdown()
  })
  const draft = await a.prepare(scope, snapshot())
  const key = randomUUID()
  const [r1, r2] = await Promise.all([a.submit(draft, key), b.submit(draft, key)])
  assert.equal(r1.jobId, r2.jobId)
  await assert.rejects(a.submit(draft, randomUUID()), { code: 'HYPIT_KEY_CONFLICT' })
  await assert.rejects(b.submit(await a.prepare(scope, snapshot()), key), { code: 'HYPIT_KEY_CONFLICT' })
  await assert.rejects(b.find({ ...scope, userId: 'other' }, draft.id), { code: 'HYPIT_RUN_NOT_FOUND' })
  const winners = (await Promise.all([a.claim(), b.claim()])).filter((r) => r !== null)
  assert.equal(winners.length, 1)
  const run = winners[0]!
  assert.equal(run.attempt, 1)
  t.mock.timers.enable({ apis: ['Date'], now: run.leaseUntil!.getTime() + 1 })
  assert.equal((await b.claim())?.state, 'reconcile_required')
  assert.equal(await a.heartbeat(run), false)
  await assert.rejects(a.stop(run, 'old'), { code: 'HYPIT_STALE' })
  assert.equal(await b.claim(), null)
  assert.equal((await a.submit(draft, key)).state, 'reconcile_required')
})
test('IC-013 队列与执行中取消，释放预留，旧租约不得发布', async (t) => {
  const store = await connect()
  t.after(() => store.onApplicationShutdown())
  const active = await claim(store)
  const pending = await store.submit(await store.prepare(scope, snapshot()), randomUUID())
  assert.equal(await store.claim(), null)
  await assert.rejects(store.cancel(pending, 1), { code: 'HYPIT_STALE' })
  assert.equal((await store.cancel(pending, pending.revision)).state, 'cancelled')
  assert.equal((await store.cancel(active, active.revision)).state, 'cancel_requested')
  assert.equal(await store.heartbeat(active), false)
  assert.equal((await store.stop(active, 'interrupted')).state, 'cancelled')
  await assert.rejects(store.complete(active, 'invalid'), { code: 'HYPIT_STALE' })
  for (const job of [active, pending]) {
    const closed = await store.find(scope, job.id)
    assert.equal(closed.state, 'cancelled')
    assert.equal(closed.leaseToken, null)
    assert.equal(closed.leaseUntil, null)
  }
  // 取消后重新占满四份资源，确认没有遗留预留。
  const fresh: Run[] = []
  for (let n = 0; n < 4; n++)
    fresh.push(await store.submit(await store.prepare(scope, snapshot()), randomUUID()))
  for (const job of fresh) await store.cancel(job, job.revision)
})
test('IC-013 已执行及写入中重开仅接管原凭据，旧执行者不能覆盖', async (t) => {
  const store = await connect(),
    next = await connect()
  t.after(async () => {
    await store.onApplicationShutdown()
    await next.onApplicationShutdown()
  })
  const run = await claim(store)
  const plan = run.snapshot.plan
  const proof = {
    outcome: 'succeeded' as const,
    outputCount: 1 as const,
    projectVersion: 1,
    buildId: 'build',
    projectSha256: plan.projectSha256,
    programSha256: plan.programSha256,
    targets: [plan.target],
    video: {
      ...plan,
      sha256: 'c'.repeat(64),
      bytes: 30,
      hasAudio: true,
      audioPolicy: 'silent-aac' as const,
      chineseFonts: ['font'],
    },
  }
  const built = await store.advance(run, 'built', { proof })
  t.mock.timers.enable({ apis: ['Date'], now: built.leaseUntil!.getTime() + 1 })
  const resumed = await next.claim()
  assert.ok(resumed)
  assert.equal(resumed.state, 'built')
  assert.deepEqual(resumed.proof, proof)
  await assert.rejects(store.advance(built, 'publishing', { writeId: 'old' }), { code: 'HYPIT_STALE' })
  const writing = await next.advance(resumed, 'publishing', { writeId: 'original' })
  t.mock.timers.setTime(writing.leaseUntil!.getTime() + 1)
  const active = await store.claim()
  assert.ok(active)
  assert.equal(active.writeId, 'original')
  assert.equal(active.attempt, 1)
  await assert.rejects(next.complete(writing, 'other'), { code: 'HYPIT_STALE' })
  const done = await store.complete(active, 'original-version')
  assert.equal(done.output?.sha256, proof.video.sha256)
  assert.equal((await next.find(scope, run.id)).state, 'succeeded')
  assert.equal(await next.claim(), null)
})
test('IC-013 满池时拒绝且不消费草稿，释放后可原键受理', async (t) => {
  const store = await connect()
  t.after(() => store.onApplicationShutdown())
  const pending: Run[] = []
  for (let n = 0; n < 4; n++)
    pending.push(await store.submit(await store.prepare(scope, snapshot()), randomUUID()))
  const draft = await store.prepare(scope, snapshot())
  const key = randomUUID()
  await assert.rejects(store.submit(draft, key), { code: 'HYPIT_CAPACITY' })
  assert.equal((await store.find(scope, draft.id)).requestKey, null)
  for (const run of pending) await store.cancel(run, run.revision)
  const accepted = await store.submit(draft, key)
  assert.equal(accepted.state, 'queued')
  await store.cancel(accepted, accepted.revision)
})
