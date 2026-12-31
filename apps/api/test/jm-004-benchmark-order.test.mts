import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import type { JmStore } from '../src/jm-store-types.ts'
import { useOutboxHarness } from './support/worker-outbox-recovery-checks.mts'

const { connectJmStore } = (await import(
  new URL('../dist/jm-store.js', import.meta.url).href
)) as typeof import('../src/jm-store.ts')

const { initialProgress } = (await import(
  new URL('../dist/jm/transcription-policy.js', import.meta.url).href
)) as typeof import('../src/jm/transcription-policy.ts')

let store: JmStore
const scope = {
  workspaceId: 'ws_order',
  ownerNamespace: 'ns_order',
  workbench: 'jm' as const,
  projectId: 'prj_order',
}
const now = new Date('2026-12-26T10:00:00.000Z')

after(() => store?.disconnect())
const getHarness = useOutboxHarness()
beforeEach(async () => {
  const env = getHarness().space.runtimeEnv
  store ??= await connectJmStore(env.OPTISENSUS_JM_DATABASE_URL!, env.OPTISENSUS_ASSETS_DATABASE_URL!)
})

async function prepareUpload(
  taskId: string,
  id: string,
  digest: string,
  durationSeconds: number | null = null,
) {
  await store.createBenchmarkUpload({
    taskId,
    scope,
    id,
    now,
    createdByUserId: 'usr_order',
    fileName: id + '.mp4',
    contentType: 'video/mp4',
    byteSize: 42,
  })
  return (time = now) =>
    store.completeBenchmark({
      taskId,
      scope,
      uploadId: id,
      durationSeconds,
      now: time,
      platformVersionId: 'version_' + digest,
      sha256: digest.repeat(64),
      releaseOutboxId: 'release_' + id,
    })
}

async function releases(taskId: string) {
  return (await store.pendingOutbox(scope))
    .filter((row) => row.holderId === 'jm-task-benchmark:' + taskId)
    .map((row) => row.platformVersionId)
    .sort()
}

async function createTask(id: string) {
  return store.createTask({
    id,
    scope,
    now,
    createdByUserId: 'usr_order',
    name: '换片',
    kind: 'narration',
    script: '保留校订稿',
    scene: '室内',
    speed: 4.2,
    budget: 300,
    spent: 0,
    segments: [],
    durationSource: 'auto',
    expectedSeconds: null,
    timing: null,
    paceProfile: null,
    paceAnalysis: null,
    tourSettings: null,
    shootingMode: 'tripod',
    wardrobe: '',
    tailFrameState: null,
    promptHistory: [],
    budgetRequests: [],
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
  })
}

function begin(taskId: string, uploadId: string) {
  return store.beginTranscription({
    taskId,
    scope,
    id: 'jmtx2_attempt_' + uploadId + ':' + uploadId,
    now,
    createdByUserId: 'usr_order',
    profileKey: 'speech_test',
    modelParameters: {},
    transcribeModel: 'small',
    keywords: '',
    progress: initialProgress(now),
  })
}

test('JM-004 同毫秒换片按登记顺序选中素材，下一次只释放实际前任', async () => {
  const taskId = 'task_order'
  await createTask(taskId)
  const registerA = await prepareUpload(taskId, 'upload_a', 'a', 11.125)
  const registerZ = await prepareUpload(taskId, 'upload_z', 'b', 10.5)
  const first = await registerA()
  const second = await registerZ()
  const latest = await store.latestBenchmark(taskId, scope)
  assert.equal(latest?.id, 'upload_z')
  assert.equal(first.durationSeconds, 11.125)
  assert.equal(latest.durationSeconds, 10.5)
  assert.equal(second.platformVersionId, 'version_b')
  assert.equal(second.sha256, 'b'.repeat(64))
  assert.ok(second.updatedAt > first.updatedAt)
  assert.deepEqual(await releases(taskId), ['version_a'])
  const registerM = await prepareUpload(taskId, 'upload_m', 'c')
  const third = await registerM(new Date(now.getTime() - 1000))
  assert.ok(third.updatedAt > second.updatedAt)
  assert.deepEqual(await store.latestBenchmark(taskId, scope), third)
  assert.deepEqual(await releases(taskId), ['version_a', 'version_b'])
})

test('JM-004 同毫秒换片重排后，旧排队回执不能占用新尝试', async () => {
  const taskId = 'task_receipt'
  const task = await createTask(taskId)
  const registerOld = await prepareUpload(taskId, 'old', 'd')
  await registerOld()
  const old = await begin(taskId, 'old')
  const replace = await prepareUpload(taskId, 'replacement', 'e')
  await assert.rejects(replace(), { reason: 'transcription_active' })
  assert.deepEqual(await releases(taskId), [])
  const expected = {
    taskId,
    scope,
    now,
    expectedStatus: old.status,
    expectedPlatformTranscriptionId: null,
    expectedUpdatedAt: old.updatedAt,
  }
  const failed = await store.updateTranscription({ ...expected, status: 'failed' })
  await replace()
  await assert.rejects(begin(taskId, 'old'), { reason: 'state_conflict' })
  const fresh = await begin(taskId, 'replacement')
  const late = await store.updateTranscription({
    ...expected,
    status: 'transcribing',
    platformTranscriptionId: 'old_receipt',
  })
  assert.equal(late.platformTranscriptionId, null)
  assert.deepEqual(await store.transcriptionForTask(taskId, scope), fresh)
  assert.ok(old.updatedAt < failed.updatedAt && failed.updatedAt < fresh.updatedAt)
  const accepted = await store.updateTranscription({
    ...expected,
    expectedUpdatedAt: fresh.updatedAt,
    status: 'transcribing',
    platformTranscriptionId: 'new_receipt',
  })
  assert.equal(accepted.platformTranscriptionId, 'new_receipt')
  assert.ok(accepted.updatedAt > fresh.updatedAt)
  assert.deepEqual(await store.taskById(taskId, scope), task)
  assert.deepEqual(await releases(taskId), ['version_d'])
})

test('JM-004 并发登记只释放先登记的版本，同素材重传和迟到重放不释放当前引用', async () => {
  const taskId = 'task_concurrent'
  await createTask(taskId)
  const left = await prepareUpload(taskId, 'left', 'a')
  const right = await prepareUpload(taskId, 'right', 'f')
  const [a, b] = await Promise.all([left(), right()])
  assert.notEqual(a.updatedAt, b.updatedAt)
  const [older, current] = a.updatedAt < b.updatedAt ? ([a, b] as const) : ([b, a] as const)
  assert.deepEqual(await store.latestBenchmark(taskId, scope), current)
  assert.deepEqual(await releases(taskId), [older.platformVersionId])
  const duplicate = await prepareUpload(taskId, 'same_version', current.id === 'left' ? 'a' : 'f')
  const latest = await duplicate()
  assert.ok(latest.updatedAt > current.updatedAt)
  assert.equal(latest.platformVersionId, current.platformVersionId)
  await assert.rejects(left(), { reason: 'benchmark_not_pending' })
  await assert.rejects(right(), { reason: 'benchmark_not_pending' })
  assert.deepEqual(await store.latestBenchmark(taskId, scope), latest)
  assert.deepEqual(await releases(taskId), [older.platformVersionId])
})

test('JM-004 首次登记遇到时钟回拨不能早于本次上传创建时间', async () => {
  const taskId = 'task_clock'
  await createTask(taskId)
  const register = await prepareUpload(taskId, 'clock', 'c')
  const saved = await register(new Date(now.getTime() - 1000))
  assert.ok(saved.updatedAt >= saved.createdAt)
  assert.deepEqual(await releases(taskId), [])
})
