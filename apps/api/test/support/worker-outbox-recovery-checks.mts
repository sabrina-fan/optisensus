import type { ConnectedBusinessClient } from '@optisensus/database'
import assert from 'node:assert/strict'
import { after, before } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { OutboxRecoveryProbe } from '../../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { startWorkerOutboxHarness, type WorkerOutboxHarness } from './worker-outbox-harness.mts'
import { waitFor } from './worker-process.mts'

export function useOutboxHarness() {
  let harness: WorkerOutboxHarness
  before(async () => {
    harness = await startWorkerOutboxHarness()
  })
  after(async () => {
    await harness?.close()
  })
  return () => harness
}

type ReadOutbox = () => Promise<OutboxRecoveryProbe | null>
type ReleaseTarget = {
  outboxId: string
  versionId: string
  holderId: string
  read: ReadOutbox
}

function assertLeaseCleared(row: OutboxRecoveryProbe) {
  assert.equal(row.leaseOwner, null)
  assert.equal(row.leaseToken, null)
  assert.equal(row.leaseExpiresAt, null)
}

function releaseOutcomes(h: WorkerOutboxHarness, holderId: string) {
  return h.stub.holdEvents
    .filter((event) => event.action === 'release' && event.holderId === holderId)
    .map((event) => event.outcome)
}

function startOutboxWorker(h: WorkerOutboxHarness) {
  return h.startWorker({
    OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
    OPTISENSUS_WORKER_OUTBOX_LIMIT: '10',
  })
}

function waitForOutbox(target: ReleaseTarget, expected: 1 | 2 | 'dead' | 'done') {
  const field = typeof expected === 'number' ? 'attempts' : 'status'
  return waitFor(
    async () => {
      const row = await target.read()
      return row?.[field] === expected ? row : undefined
    },
    { label: `${target.outboxId} ${field}=${expected}`, timeoutMs: 10_000, intervalMs: 20 },
  )
}

async function assertRetry(h: WorkerOutboxHarness, target: ReleaseTarget, attempt: 1 | 2) {
  const pending = await waitForOutbox(target, attempt)
  assert.equal(pending.status, 'pending')
  assert.equal(pending.lastErrorCode, 'PLATFORM_UNAVAILABLE')
  assert.equal(pending.deadLetteredAt, null)
  assertLeaseCleared(pending)
  assert.ok(pending.nextAttemptAt)
  assert.ok(Date.parse(pending.nextAttemptAt) > Date.now() - 1000)
  assert.equal(h.stub.isHeld(target.versionId, target.holderId), true)
}

export async function assertDeadLetter(h: WorkerOutboxHarness, target: ReleaseTarget) {
  h.stub.failNext('release', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const worker = await startOutboxWorker(h)
  try {
    await assertRetry(h, target, 1)
    await sleep(180)
    assert.equal((await target.read())?.attempts, 1)
    h.stub.failNext('release', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
    await assertRetry(h, target, 2)

    h.stub.failNext('release', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
    const dead = await waitForOutbox(target, 'dead')
    assert.equal(dead.attempts, 3)
    assert.equal(dead.maxAttempts, 3)
    assert.equal(dead.lastErrorCode, 'PLATFORM_UNAVAILABLE')
    assert.ok(dead.deadLetteredAt)
    assert.equal(dead.nextAttemptAt, null)
    assertLeaseCleared(dead)
    assert.equal(h.stub.isHeld(target.versionId, target.holderId), true)
    assert.deepEqual(releaseOutcomes(h, target.holderId), ['fault', 'fault', 'fault'])
    await sleep(700)
    const quiet = await target.read()
    assert.equal(quiet?.status, 'dead')
    assert.equal(quiet?.attempts, 3)
    assert.deepEqual(releaseOutcomes(h, target.holderId), ['fault', 'fault', 'fault'])
  } finally {
    await h.stopWorker(worker)
  }
}

export function assertRequeued(row: OutboxRecoveryProbe | null) {
  assert.ok(row)
  assert.equal(row.status, 'pending')
  assert.equal(row.attempts, 0)
  assert.equal(row.lastErrorCode, null)
  assert.equal(row.deadLetteredAt, null)
  assert.equal(row.nextAttemptAt, null)
  assertLeaseCleared(row)
}

function assertDone(row: OutboxRecoveryProbe | null) {
  assert.ok(row)
  assert.equal(row.status, 'done')
  assert.equal(row.attempts, 0)
  assert.ok(row.completedAt)
  assert.equal(row.lastErrorCode, null)
  assertLeaseCleared(row)
}

export async function assertReleased(h: WorkerOutboxHarness, target: ReleaseTarget) {
  const resumed = await startOutboxWorker(h)
  try {
    assertDone(await waitForOutbox(target, 'done'))
    assert.equal(h.stub.isHeld(target.versionId, target.holderId), false)
    assert.deepEqual(releaseOutcomes(h, target.holderId), ['fault', 'fault', 'fault', 'released'])
  } finally {
    await h.stopWorker(resumed)
  }
}

const leaseMs = 5000
type Fence = { owner: string; token: string }
type LeaseScenario = {
  read: ReadOutbox
  expire: (lease: Fence & { expiresAt: Date }) => Promise<void>
  release: (fence: Fence, now: Date) => Promise<void>
  done: (fence: Fence, now: Date) => Promise<boolean>
  attempt: (fence: Fence, now: Date, errorCode: string) => Promise<boolean>
}

type LeaseStore = {
  claimOutboxLease: (
    id: string,
    owner: string,
    now: Date,
    expiresAt: Date,
  ) => Promise<{ id: string; leaseToken: string | null } | null>
  renewOutboxLease: (
    id: string,
    owner: string,
    now: Date,
    expiresAt: Date,
    token?: string | null,
  ) => Promise<boolean>
}

async function assertStaleWriter(
  store: LeaseStore,
  outboxId: string,
  scenario: LeaseScenario,
  oldToken: string,
  freshToken: string,
) {
  const now = new Date()
  const fence = { owner: 'worker-old', token: oldToken }
  await scenario.release(fence, now)
  const stillFresh = await scenario.read()
  assert.equal(stillFresh?.leaseOwner, 'worker-new')
  assert.equal(stillFresh?.leaseToken, freshToken)
  assert.equal(
    await store.renewOutboxLease(outboxId, 'worker-old', now, new Date(Date.now() + 9000), oldToken),
    false,
  )
  assert.equal(await scenario.done(fence, now), false)
  assert.equal(await scenario.attempt(fence, now, 'OLD_WORKER'), false)
  const untouched = await scenario.read()
  assert.equal(untouched?.status, 'pending')
  assert.equal(untouched?.attempts, 0)
  assert.equal(untouched?.leaseOwner, 'worker-new')
  assert.equal(untouched?.leaseToken, freshToken)
}

export async function assertLeaseFence(store: LeaseStore, outboxId: string, scenario: LeaseScenario) {
  const old = await store.claimOutboxLease(outboxId, 'worker-old', new Date(), new Date(Date.now() + leaseMs))
  assert.ok(old)
  assert.ok(old.leaseToken)
  await scenario.expire({
    owner: 'worker-old',
    token: old.leaseToken,
    expiresAt: new Date(Date.now() - 1000),
  })
  const now = new Date()
  const expiresAt = new Date(Date.now() + leaseMs)
  assert.equal(await store.renewOutboxLease(outboxId, 'worker-old', now, expiresAt, old.leaseToken), false)
  assert.equal(await store.renewOutboxLease(outboxId, 'worker-old', now, expiresAt), false)
  assert.equal((await scenario.read())?.leaseOwner, 'worker-old')

  const fresh = await store.claimOutboxLease(
    outboxId,
    'worker-new',
    new Date(),
    new Date(Date.now() + leaseMs),
  )
  assert.ok(fresh)
  assert.ok(fresh.leaseToken)
  assert.notEqual(fresh.leaseToken, old.leaseToken)
  await assertStaleWriter(store, outboxId, scenario, old.leaseToken, fresh.leaseToken)
  assert.equal(await scenario.done({ owner: 'worker-new', token: fresh.leaseToken }, new Date()), true)
  assertDone(await scenario.read())
}

type QueryHook = (input: { args: unknown; query: (args: unknown) => Promise<unknown> }) => Promise<unknown>

export function afterQuery(
  client: ConnectedBusinessClient,
  operation: 'updateMany' | 'findFirst',
  resume: () => Promise<void> | void,
) {
  // 只延迟此客户端的回执，竞争者仍通过原始存储端口认领。
  const prisma = client as ConnectedBusinessClient & {
    $extends(extension: {
      query: { $allModels: Partial<Record<typeof operation, QueryHook>> }
    }): ConnectedBusinessClient
  }
  return prisma.$extends({
    query: {
      $allModels: {
        async [operation]({ args, query }: Parameters<QueryHook>[0]) {
          const result = await query(args)
          await resume()
          return result
        },
      },
    },
  })
}
