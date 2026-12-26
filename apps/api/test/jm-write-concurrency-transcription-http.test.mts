import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { LINE } from './support/jm-013-segment-review-fixtures.mts'
import { assertJmError, jmSend, taskOf, updateTask } from './support/jm-http-flow.mts'
import {
  readTranscription,
  transcriptionOf,
  transcriptionPath,
  transcribe,
} from './support/jm-004-http-support.mts'
import {
  setupTranscriptionBase,
  TRANSCRIBE_BODY,
  type TranscriptionBase,
} from './support/jm-004-transcription-happy.mts'
import {
  interleaveJmConcurrentStarts,
  interleaveJmTaskWrite,
} from '../../../infrastructure/database/support/jm-write-concurrency-probe.mts'
import {
  assertConcurrencySegmentsPreserved,
  concurrencySegments,
  newerTranscriptionSeed,
  progressJson,
  setTenSecondScenario,
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'

let harness: JmConcurrencyHarness
let adminUrl: string

before(async () => {
  harness = await startJmConcurrencyHarness('即梦并发转写回写 API')
  adminUrl = harness.adminUrl
})

after(async () => {
  await harness?.env.stop()
})

async function advanceToSaving(base: TranscriptionBase) {
  setTenSecondScenario(harness.simulator(), 'transcribing', ['succeeded', 'succeeded'])
  const posted = transcriptionOf(
    await transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
    202,
  )
  assert.equal(posted.status, 'transcribing')
  const saving = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.equal(saving?.status, 'saving')
  return posted
}

test('转写完成写入前备份使用事务内最新任务文案并保留并发手改', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, 'jm-write-backup')
  try {
    await advanceToSaving(base)
    const before = await harness.taskSnapshot(base)
    const editedScript = '并发最新校订稿'
    const { taskVersion, result: state } = await interleaveJmTaskWrite(
      adminUrl,
      {
        taskId: base.task.id,
        script: editedScript,
        segments: concurrencySegments(before),
      },
      () => readTranscription(base.ctx, base.group, base.project.id, base.task.id),
    )
    const done = state.transcription
    assert.ok(done)
    assert.equal(done.status, 'succeeded')
    assert.equal(done.originalText, `${LINE}。${LINE}。`)
    assert.equal(done.backups.length, 1)
    const backup = done.backups[0]
    assert.ok(backup)
    assert.match(backup.fileName, /^重新识别前文案_\d{8}-\d{6}_[0-9a-f]{6}\.txt$/u)
    assert.equal(backup.text, editedScript)
    const task = await harness.taskSnapshot(base)
    assert.equal(task.version, taskVersion + 1)
    assert.equal(task.script, done.originalText)
    assertConcurrencySegmentsPreserved(task)
    const edited = taskOf(
      await updateTask(base.ctx, base.group, base.project.id, base.task.id, {
        name: '转写后手改任务',
        script: task.script,
        scene: task.scene,
        speed: task.speed,
        budget: task.budget,
        expectedVersion: task.version,
      }),
      200,
    )
    assert.equal(edited.version, task.version + 1)
    assert.equal(edited.name, '转写后手改任务')
    assert.equal(edited.script, done.originalText)
    assertConcurrencySegmentsPreserved(edited)
  } finally {
    sim.setSpeechScenario(undefined)
  }
})

test('旧尝试迟到完成不得覆盖更新转写与任务文案', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(
    harness.context(),
    harness.env.platform,
    sim,
    'jm-write-stale-complete',
  )
  try {
    await advanceToSaving(base)
    const before = await harness.taskSnapshot(base)
    const newerScript = '并发更新任务文案'
    const newerText = '较新转写结果文本'
    const { taskVersion, result: response } = await interleaveJmTaskWrite(
      adminUrl,
      {
        taskId: base.task.id,
        script: newerScript,
        segments: concurrencySegments(before),
        transcription: newerTranscriptionSeed({
          originalText: newerText,
          rawText: newerText,
          beforePunctuation: newerText,
        }),
      },
      () => jmSend(base.ctx, base.group, 'GET', transcriptionPath(base.group, base.project.id, base.task.id)),
    )
    assertJmError(response, base.group, 409, 'JM_STATE_INCONSISTENT')
    const state = await readTranscription(base.ctx, base.group, base.project.id, base.task.id)
    const transcription = state.transcription
    assert.ok(transcription)
    assert.equal(transcription.status, 'succeeded')
    assert.equal(transcription.transcriptionId, 'tx_newer_attempt')
    assert.equal(transcription.originalText, newerText)
    assert.equal(transcription.backups.length, 1)
    assert.equal(transcription.backups[0]?.fileName, '较新备份.txt')
    const task = await harness.taskSnapshot(base)
    assert.equal(task.version, taskVersion)
    assert.equal(task.script, newerScript)
    assertConcurrencySegmentsPreserved(task)
  } finally {
    sim.setSpeechScenario(undefined)
  }
})

test('旧尝试迟到失败更新不得覆盖更新的进行中转写', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(
    harness.context(),
    harness.env.platform,
    sim,
    'jm-write-stale-fail',
  )
  try {
    setTenSecondScenario(sim, 'transcribing', ['failed'])
    const posted = transcriptionOf(
      await transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
      202,
    )
    assert.equal(posted.status, 'transcribing')
    assert.ok(posted.transcriptionId)
    const before = await harness.taskSnapshot(base)
    const newerScript = '并发失败保留文案'
    const { taskVersion, result: response } = await interleaveJmTaskWrite(
      adminUrl,
      {
        taskId: base.task.id,
        script: newerScript,
        segments: concurrencySegments(before),
        transcription: newerTranscriptionSeed({
          status: 'transcribing',
          platformTranscriptionId: 'tx_newer_active',
          originalText: null,
          rawText: null,
          beforePunctuation: null,
          segments: [],
          progress: progressJson('decoding', '正在提取音频'),
          completedAt: null,
        }),
      },
      () => jmSend(base.ctx, base.group, 'GET', transcriptionPath(base.group, base.project.id, base.task.id)),
    )
    const transcription = transcriptionOf(response, 200)
    assert.equal(transcription.status, 'transcribing')
    assert.equal(transcription.transcriptionId, 'tx_newer_active')
    assert.equal(transcription.error, null)
    assert.equal(transcription.completedAt, null)
    assert.equal(transcription.progress?.stage, 'decoding')
    assert.equal(transcription.originalText, null)
    assert.equal(transcription.backups.length, 1)
    assert.equal(transcription.backups[0]?.fileName, '较新备份.txt')
    const task = await harness.taskSnapshot(base)
    assert.equal(task.version, taskVersion)
    assert.equal(task.script, newerScript)
    assertConcurrencySegmentsPreserved(task)
  } finally {
    sim.setSpeechScenario(undefined)
  }
})

test('转写重入并发只准许一个尝试提交语音任务', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(
    harness.context(),
    harness.env.platform,
    sim,
    'jm-write-begin-race',
  )
  try {
    setTenSecondScenario(sim, 'transcribing', ['failed'])
    transcriptionOf(
      await transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
      202,
    )
    const failed = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id))
      .transcription
    assert.equal(failed?.status, 'failed')
    const speechPosts = () =>
      sim.requests.filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
        .length
    const beforePosts = speechPosts()
    setTenSecondScenario(sim, 'transcribing', ['transcribing'])
    const { waiters, results } = await interleaveJmConcurrentStarts(adminUrl, base.task.id, [
      () => transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
      () => transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
    ])
    assert.equal(waiters, 2, '两个重入请求都应在数据库边界等待锁')
    const accepted = results.filter((response) => response.status === 202)
    const rejected = results.filter((response) => response.status === 409)
    assert.equal(accepted.length, 1, `应仅有一个请求成功: ${results.map((r) => r.status).join(',')}`)
    assert.equal(rejected.length, 1, `应有一个请求被拒绝: ${results.map((r) => r.status).join(',')}`)
    transcriptionOf(accepted[0]!, 202)
    assertJmError(rejected[0]!, base.group, 409, 'JM_TRANSCRIPTION_ACTIVE')
    assert.equal(speechPosts(), beforePosts + 1, '只应提交一次语音转写任务')
  } finally {
    sim.setSpeechScenario(undefined)
  }
})

test('同一转写重复完成不更改任务的版本和最近编辑时间', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, 'jm-replayed')
  try {
    const posted = await advanceToSaving(base)
    assert.ok(posted.transcriptionId)
    const read = () => readTranscription(base.ctx, base.group, base.project.id, base.task.id)
    const changed = '2026-01-25T10:00:00.000Z'
    const { taskVersion, result } = await interleaveJmTaskWrite(
      adminUrl,
      {
        taskId: base.task.id,
        script: '已经完成的转写',
        updatedAt: changed,
        transcription: newerTranscriptionSeed({ platformTranscriptionId: posted.transcriptionId }),
      },
      read,
    )
    assert.equal(result.transcription?.status, 'succeeded')
    const task = await harness.taskSnapshot(base)
    assert.equal(task.version, taskVersion)
    assert.equal(task.script, '已经完成的转写')
    assert.equal(task.updatedAt, changed)
  } finally {
    sim.setSpeechScenario(undefined)
  }
})
