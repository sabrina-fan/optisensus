import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { assertJmError, getTask, jmSend, taskOf } from './jm-http-flow.mts'
import {
  benchmarkPath,
  readTranscription,
  transcriptionOf,
  transcribe,
  type JmTranscriptionHttpView,
} from './jm-004-http-support.mts'
import {
  correctedTask,
  setupTranscriptionBase,
  TRANSCRIBE_BODY,
  type TranscriptionBase,
} from './jm-004-transcription-happy.mts'
import { repeatedTenSecondTimeline, tenSecondDurationPts } from './jm-004-transcription-fixtures.mts'
import type { PermissionContext } from './permissions-http-flow.mts'

const CORRECTED_SCRIPT = '用户校订版：今天天气很好，我们一起去公园散步。'
const EMPTY_TIMELINE = {
  schemaVersion: '1.0',
  text: '',
  simplifiedText: '',
  normalizedText: '',
  sentences: [],
  timingGaps: [],
  sentenceCount: 0,
  wordCount: 0,
  gapCount: 0,
  repeatedLinesPreserved: true,
}

function useTenSecondScenario(
  simulator: Mp005Simulator,
  submitStatus: 'normalizing' | 'transcribing',
  steps: readonly ('normalizing' | 'transcribing' | 'succeeded' | 'failed' | 'cancelled')[],
  extra: { error?: { code: string; retryable: boolean }; timeline?: unknown } = {},
): void {
  simulator.setSpeechScenario({
    submitStatus,
    steps,
    durationPts: tenSecondDurationPts,
    timeline: extra.timeline ?? repeatedTenSecondTimeline(),
    ...(extra.error === undefined ? {} : { error: extra.error }),
  })
}

async function completeOnce(base: TranscriptionBase): Promise<JmTranscriptionHttpView> {
  useTenSecondScenario(base.simulator, 'transcribing', ['succeeded', 'succeeded'])
  const posted = transcriptionOf(
    await transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
    202,
  )
  assert.equal(posted.status, 'transcribing')
  assert.equal(posted.progress?.stage, 'decoding')
  assert.equal(posted.progress?.totalSeconds, 10)
  const saving = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.equal(saving?.status, 'saving')
  assertStage(saving?.progress ?? null, 'saving', '文字识别完成，正在备份文案、整理校对信息并保存')
  const done = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.ok(done)
  assert.equal(done.status, 'succeeded')
  assert.equal(done.progress?.percent, 100)
  assert.equal(done.progress?.processedSeconds, 10)
  return done
}

function assertStage(
  progress: { stage: string; message: string; percent: number | null; totalSeconds: number | null } | null,
  stage: string,
  message: string,
): void {
  assert.ok(progress)
  assert.equal(progress.stage, stage)
  assert.equal(progress.message, message)
  assert.equal(progress.percent, null)
}

async function assertEditKeepsOriginal(
  base: TranscriptionBase,
  done: JmTranscriptionHttpView,
): Promise<void> {
  const corrected = await correctedTask(base, CORRECTED_SCRIPT)
  assert.equal(corrected.version, 3)
  assert.equal(corrected.script, CORRECTED_SCRIPT)
  const state = await readTranscription(base.ctx, base.group, base.project.id, base.task.id)
  assert.equal(state.transcription?.originalText, done.originalText)
  assert.equal(state.transcription?.backups.length, 1)
  assert.equal(state.transcription?.backups[0]?.text, '旧校订稿')
}

async function assertRetranscribeBackup(
  base: TranscriptionBase,
  previous: JmTranscriptionHttpView,
): Promise<JmTranscriptionHttpView> {
  useTenSecondScenario(base.simulator, 'normalizing', ['normalizing', 'succeeded', 'succeeded'])
  const posted = transcriptionOf(
    await transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
    202,
  )
  assert.equal(posted.status, 'normalizing')
  assert.equal(posted.originalText, previous.originalText)
  assert.equal(posted.backups.length, 1)
  const normalizing = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id))
    .transcription
  assert.equal(normalizing?.status, 'normalizing')
  const saving = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.equal(saving?.status, 'saving')
  assert.equal(saving?.originalText, previous.originalText)
  assert.equal(saving?.backups.length, 1)
  const done = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.ok(done)
  assert.equal(done.status, 'succeeded')
  assert.equal(done.originalText, previous.originalText)
  assert.equal(done.backups.length, 2)
  assert.deepEqual(done.backups[0], previous.backups[0])
  const latest = done.backups[1]
  assert.ok(latest)
  assert.match(latest.fileName, /^重新识别前文案_\d{8}-\d{6}_[0-9a-f]{6}\.txt$/u)
  assert.equal(latest.text, CORRECTED_SCRIPT)
  const task = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(task.version, 4)
  assert.equal(task.script, done.originalText)
  return done
}

async function assertFailedRetranscribeKeepsDraft(
  base: TranscriptionBase,
  previous: JmTranscriptionHttpView,
): Promise<void> {
  useTenSecondScenario(base.simulator, 'normalizing', ['normalizing', 'failed'], {
    error: { code: 'AUDIO_DECODE_FAILED', retryable: false },
  })
  const posted = transcriptionOf(
    await transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
    202,
  )
  assert.equal(posted.status, 'normalizing')
  const first = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.equal(first?.status, 'normalizing')
  const failed = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.ok(failed)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.progress?.stage, 'failed')
  assert.equal(failed.progress?.message, '提取失败：音频解码失败')
  assert.equal(failed.progress?.percent, null)
  assert.deepEqual(failed.error, { code: 'AUDIO_DECODE_FAILED', message: '音频解码失败' })
  assert.ok(failed.completedAt)
  assert.equal(failed.originalText, previous.originalText)
  assert.deepEqual(failed.backups, previous.backups)
  const task = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(task.version, 4)
  assert.equal(task.script, previous.originalText)
}

async function assertEmptyRetranscribeKeepsDraft(
  base: TranscriptionBase,
  previous: JmTranscriptionHttpView,
): Promise<void> {
  useTenSecondScenario(base.simulator, 'transcribing', ['succeeded', 'succeeded'], {
    timeline: EMPTY_TIMELINE,
  })
  const posted = transcriptionOf(
    await transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
    202,
  )
  assert.equal(posted.status, 'transcribing')
  const saving = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.equal(saving?.status, 'saving')
  assert.equal(saving?.originalText, previous.originalText)
  const failed = (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
  assert.ok(failed)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.progress?.stage, 'failed')
  assert.equal(failed.progress?.message, '提取失败：没有识别到语音，请确认视频含有清晰人声')
  assert.deepEqual(failed.error, {
    code: 'JM_TRANSCRIPTION_EMPTY',
    message: '没有识别到语音，请确认视频含有清晰人声',
  })
  assert.equal(failed.originalText, previous.originalText)
  assert.deepEqual(failed.backups, previous.backups)
  const task = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(task.version, 4)
  assert.equal(task.script, previous.originalText)
}

export async function runTranscriptionRecoveryScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const base = await setupTranscriptionBase(ctx, platform, simulator, 'jm-transcription-recovery')
  try {
    const done = await completeOnce(base)
    await assertEditKeepsOriginal(base, done)
    const retranscribed = await assertRetranscribeBackup(base, done)
    await assertFailedRetranscribeKeepsDraft(base, retranscribed)
    await assertEmptyRetranscribeKeepsDraft(base, retranscribed)
  } finally {
    simulator.setSpeechScenario(undefined)
  }
}

export async function runTranscriptionActiveScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const base = await setupTranscriptionBase(ctx, platform, simulator, 'jm-transcription-active')
  try {
    useTenSecondScenario(base.simulator, 'normalizing', [
      'normalizing',
      'transcribing',
      'succeeded',
      'succeeded',
    ])
    const posted = transcriptionOf(
      await transcribe(ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
      202,
    )
    assert.equal(posted.status, 'normalizing')
    const second = await transcribe(ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY)
    assertJmError(second, base.group, 409, 'JM_TRANSCRIPTION_ACTIVE')
    assert.ok(String((second.body as { message?: string }).message).includes('进行中'))
    const upload = await jmSend(
      ctx,
      base.group,
      'POST',
      `${benchmarkPath(base.group, base.project.id, base.task.id)}/uploads`,
      {
        fileName: '替换样片.mp4',
        contentType: 'video/mp4',
        byteSize: 10,
      },
    )
    assertJmError(upload, base.group, 409, 'JM_TRANSCRIPTION_ACTIVE')
    assert.equal(
      (await readTranscription(ctx, base.group, base.project.id, base.task.id)).transcription?.status,
      'normalizing',
    )
    assert.equal(
      (await readTranscription(ctx, base.group, base.project.id, base.task.id)).transcription?.status,
      'transcribing',
    )
    assert.equal(
      (await readTranscription(ctx, base.group, base.project.id, base.task.id)).transcription?.status,
      'saving',
    )
    const done = (await readTranscription(ctx, base.group, base.project.id, base.task.id)).transcription
    assert.equal(done?.status, 'succeeded')
    assert.equal(done?.progress?.percent, 100)
  } finally {
    simulator.setSpeechScenario(undefined)
  }
}
