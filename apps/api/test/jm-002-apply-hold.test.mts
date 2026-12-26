import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { JmStore } from '../src/jm-store-types.ts'
import type { JmOperationDeps } from '../src/jm/ops-shared.ts'
import { startWorkerOutboxHarness, type WorkerOutboxHarness } from './support/worker-outbox-harness.mts'

const { JmStoreConflictError } = (await import(
  new URL('../dist/jm/errors.js', import.meta.url).href
)) as typeof import('../src/jm/errors.ts')
const { connectJmStore } = (await import(
  new URL('../dist/jm-store.js', import.meta.url).href
)) as typeof import('../src/jm-store.ts')
const { applyLibraryCore, createTaskRecord } = (await import(
  new URL('../dist/jm/task.ops.js', import.meta.url).href
)) as typeof import('../src/jm/task.ops.ts')
const { drainOutbox, drainOutboxEntry } = (await import(
  new URL('../dist/jm/outbox.js', import.meta.url).href
)) as typeof import('../src/jm/outbox.ts')

let harness: WorkerOutboxHarness
let store: JmStore
const scope = { workspaceId: 'ws_1', ownerNamespace: 'ns_1', workbench: 'jm' as const, projectId: 'prj_1' }
const context = { userId: 'usr_1', scope }

before(async () => {
  harness = await startWorkerOutboxHarness()
  const env = harness.space.runtimeEnv
  store = await connectJmStore(env.OPTISENSUS_JM_DATABASE_URL!, env.OPTISENSUS_ASSETS_DATABASE_URL!)
})

after(async () => {
  await store?.disconnect()
  await harness?.close()
})

async function library(id: string) {
  const common = { scope, createdByUserId: context.userId, now: new Date() }
  let result = await store.createLibrary({
    ...common,
    id,
    name: '合成素材',
    purpose: 'narration',
    authorization: {
      allowedProjects: 'all',
      externalTransmission: true,
      validUntil: '2099-01-01T00:00:00.000Z',
    },
  })
  for (const role of ['person', 'voice'] as const) {
    const key = id + '_' + role
    const media = {
      ...common,
      libraryId: id,
      role,
      byteSize: 24,
      fileName: role === 'person' ? '人物参考.mp4' : '音色参考.mp3',
      contentType: role === 'person' ? 'video/mp4' : 'audio/mpeg',
    }
    await store.createUpload({ ...media, id: key })
    result = (
      await store.completeLibraryAsset({
        ...media,
        uploadId: key,
        assetId: key,
        platformVersionId: key,
        releaseOutboxId: key,
        sha256: (role === 'person' ? 'a' : 'b').repeat(64),
      })
    ).library
  }
  return result
}

async function fixture() {
  const active = new Set<string>()
  const faults = { loseVoiceReceipt: false, release: false }
  const platform = {
    async acquireHold(_caller: unknown, version: string, holder: string) {
      active.add(version + ':' + holder)
      if (faults.loseVoiceReceipt && version.endsWith('_voice')) throw new Error('音色持有回执丢失')
    },
    async releaseHold(_caller: unknown, version: string, holder: string) {
      if (faults.release) throw new Error('释放暂时失败')
      active.delete(version + ':' + holder)
    },
  }
  const deps = { store, platform, now: () => new Date() } as JmOperationDeps
  const task = await createTaskRecord(deps, context, {
    name: '口播任务',
    kind: 'narration',
    script: '保留的文案',
    scene: '室内',
    speed: 4.2,
    budget: 300,
    spent: 0,
    segments: [{ index: 0, text: '第一段', file: null }],
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
  })
  function expected(id: string) {
    return new Set(['person', 'voice'].map((role) => id + '_' + role + ':jm-task:' + task.id + ':' + role))
  }
  return { active, faults, deps, task, expected }
}

test('JM-002 同一任务并发套用同一库，冲突方不得释放成功副本的两份持有', async () => {
  const { active, deps, task, expected } = await fixture()
  const lib = await library('lib_race')
  const apply = () => applyLibraryCore(deps, context, task, lib)
  const results = await Promise.allSettled([apply(), apply()])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const error: unknown = results.find((r) => r.status === 'rejected')?.reason
  assert.ok(error instanceof JmStoreConflictError)
  assert.equal(error.reason, 'task_conflict')
  assert.deepEqual(active, expected(lib.id))
})

test('JM-002 音色回执丢失且补偿暂时失败，恢复后清空两份孤立持有', async () => {
  const { active, faults, deps, task } = await fixture()
  const lib = await library('lib_rollback')
  faults.loseVoiceReceipt = faults.release = true
  await assert.rejects(applyLibraryCore(deps, context, task, lib), /音色持有回执丢失/u)
  assert.deepEqual(await store.taskMediaFor(task.id, scope), [])
  faults.release = false
  await drainOutbox(deps, context)
  assert.deepEqual(active, new Set())
})

test('JM-002 切回原库时，迟到的旧版本释放不得清掉重新引用的持有', async () => {
  const { active, faults, deps, task, expected } = await fixture()
  const first = await library('lib_first')
  const other = await library('lib_other')
  const a = await applyLibraryCore(deps, context, task, first)
  faults.release = true
  const b = await applyLibraryCore(deps, context, a.task, other)
  faults.release = false
  await applyLibraryCore(deps, context, b.task, first)
  assert.deepEqual(active, expected(first.id))
})

test('JM-002 补偿读取中断后再次套用成功，重放失败请求的补偿不能撤销成功持有', async () => {
  const { active, faults, deps, task, expected } = await fixture()
  const lib = await library('lib_retry')
  faults.loseVoiceReceipt = true
  const unavailable = {
    ...deps,
    store: {
      ...store,
      async pendingOutbox() {
        throw new Error('暂时无法读取待释放持有')
      },
    },
  }
  await assert.rejects(applyLibraryCore(unavailable, context, task, lib), /音色持有回执丢失/u)
  assert.equal((await store.pendingOutbox(scope)).length, 2)
  faults.loseVoiceReceipt = false
  await applyLibraryCore(deps, context, task, lib)
  assert.deepEqual(active, expected(lib.id))
  assert.deepEqual(await store.pendingOutbox(scope), [])
})

test('JM-002 写入已提交但回执失败时保留实际副本的持有', async () => {
  const { active, deps, task, expected } = await fixture()
  const lib = await library('lib_committed')
  const lostResult: JmStore = {
    ...store,
    async applyLibraryToTask(input) {
      await store.applyLibraryToTask(input)
      throw new Error('提交回执丢失')
    },
  }
  await assert.rejects(applyLibraryCore({ ...deps, store: lostResult }, context, task, lib), /提交回执丢失/u)
  assert.equal((await store.taskMediaFor(task.id, scope)).length, 2)
  assert.deepEqual(active, expected(lib.id))
})

function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function gate() {
  const entered = signal()
  const resume = signal()
  return {
    entered: entered.promise,
    open: resume.resolve,
    async wait() {
      entered.resolve()
      await resume.promise
    },
  }
}

async function whileBlocked<T>(work: Promise<T>) {
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('平台闸门阻塞了同任务写入')), 2000)
  })
  try {
    return await Promise.race([work, deadline])
  } finally {
    clearTimeout(timer)
  }
}

test('JM-002 人物持有回执挂起时另一库可以提交，迟到的套用冲突且不遗留持有', async () => {
  const { active, deps, task, expected } = await fixture()
  const slow = await library('lib_slow')
  const fast = await library('lib_fast')
  const barrier = gate()
  const acquire = deps.platform.acquireHold.bind(deps.platform)
  deps.platform.acquireHold = async (caller, version, holder) => {
    await acquire(caller, version, holder)
    if (version === 'lib_slow_person') await barrier.wait()
  }
  const pending = Promise.allSettled([applyLibraryCore(deps, context, task, slow)])
  await barrier.entered
  try {
    await whileBlocked(applyLibraryCore(deps, context, task, fast))
  } finally {
    barrier.open()
    await pending
  }
  const [late] = await pending
  assert.equal(late.status, 'rejected')
  const error: unknown = late.reason
  assert.ok(error instanceof JmStoreConflictError)
  assert.equal(error.reason, 'task_conflict')
  assert.deepEqual(active, expected(fast.id))
})

async function pendingRelease(id: string) {
  const state = await fixture()
  const first = await library(id + '_first')
  const other = await library(id + '_other')
  const a = await applyLibraryCore(state.deps, context, state.task, first)
  const noDrain = { ...state.deps, store: { ...store, pendingOutbox: async () => [] } }
  const b = await applyLibraryCore(noDrain, context, a.task, other)
  const entry = (await store.pendingOutbox(scope)).find(
    (row) => row.platformVersionId === first.id + '_person',
  )
  assert.ok(entry)
  return { ...state, entry, first, current: b.task, other }
}

test('JM-002 同步释放挂起时 Worker 不能重复领取，同键套用拒绝，其他库可以提交', async () => {
  const { active, deps, first, current, entry, expected } = await pendingRelease('lib_sync')
  const third = await library('lib_third')
  const barrier = gate()
  const release = deps.platform.releaseHold.bind(deps.platform)
  deps.platform.releaseHold = async (caller, version, holder) => {
    if (version === entry.platformVersionId) await barrier.wait()
    await release(caller, version, holder)
  }
  const pending = drainOutbox(deps, context, new Set([entry.id]))
  await barrier.entered
  try {
    const claim = await store.claimOutboxLease(entry.id, 'worker', new Date(), new Date(Date.now() + 10000))
    assert.equal(claim, null)
    await assert.rejects(whileBlocked(applyLibraryCore(deps, context, current, first)), {
      reason: 'task_conflict',
    })
    await whileBlocked(applyLibraryCore(deps, context, current, third))
  } finally {
    barrier.open()
    await pending
  }
  assert.deepEqual(active, expected(third.id))
})

test('JM-002 旧同步快照和失去租约的 Worker 都不能发送释放', async () => {
  const { active, deps, entry, other, expected } = await pendingRelease('lib_stale')
  const claim = () => store.claimOutboxLease(entry.id, 'worker', new Date(), new Date(Date.now() + 10000))
  const stale = await claim()
  assert.ok(stale)
  await store.releaseOutboxLease(entry.id, 'worker', new Date(), stale.leaseToken)
  const fresh = await claim()
  assert.ok(fresh)
  const before = new Set(active)
  for (const snapshot of [entry, stale]) {
    assert.equal(await drainOutboxEntry(deps, context, snapshot), 'pending')
    assert.deepEqual(active, before)
  }
  assert.equal(await drainOutboxEntry(deps, context, fresh), 'done')
  await drainOutbox(deps, context)
  assert.deepEqual(active, expected(other.id))
})

test('JM-002 获取晚于 Worker 接管并执行补偿，旧请求禁止提交且重新清理迟到持有', async () => {
  const { active, deps, task } = await fixture()
  const lib = await library('lib_late')
  const barrier = gate()
  const acquire = deps.platform.acquireHold.bind(deps.platform)
  deps.platform.acquireHold = async (caller, version, holder) => {
    if (version === 'lib_late_person') await barrier.wait()
    await acquire(caller, version, holder)
  }
  const pending = assert.rejects(applyLibraryCore(deps, context, task, lib), { reason: 'task_conflict' })
  await barrier.entered
  try {
    const later = new Date(Date.now() + 3600000)
    const entry = (await store.claimableOutbox(later, 100)).find(
      (row) => row.platformVersionId === 'lib_late_person',
    )
    assert.ok(entry)
    const claimed = await store.claimOutboxLease(entry.id, 'worker', later, new Date(later.getTime() + 10000))
    assert.ok(claimed)
    assert.equal(await drainOutboxEntry(deps, context, claimed), 'done')
  } finally {
    barrier.open()
    await pending
  }
  assert.deepEqual(await store.taskMediaFor(task.id, scope), [])
  assert.deepEqual(active, new Set())
})
