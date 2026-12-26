import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { assertJmError, getTask, taskOf, updateTask } from './jm-http-flow.mts'
import {
  createTranscriptionTask,
  previewOf,
  previewPunctuation,
  readTranscription,
  seedSpeechProfiles,
  transcriptionOf,
  uploadBenchmark,
  transcribe,
  type JmBenchmarkHttpView,
  type JmTranscriptionHttpView,
} from './jm-004-http-support.mts'
import {
  PUNCTUATION_PREVIEW_NOTE,
  PUNCTUATION_WARNING_GARBLED,
  PUNCTUATION_WARNING_UNRELIABLE,
} from '../../src/jm/punctuation.ts'
import { repeatedTenSecondTimeline, tenSecondDurationPts } from './jm-004-transcription-fixtures.mts'
import { identityConfig } from './identity-http-fixtures.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'

export const TRANSCRIBE_BODY = {
  modelProfileKey: 'speech-primary',
  modelParameters: { language: 'zh' },
  transcribeModel: 'small',
  keywords: '合成词, 地名',
}

export type TranscriptionBase = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  task: JmTaskView
  benchmark: JmBenchmarkHttpView
  platform: AssetsPlatformStub
  simulator: Mp005Simulator
}

export async function setupTranscriptionBase(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
  label: string,
): Promise<TranscriptionBase> {
  const group = await createSyntheticGroup(ctx, label, 'jm')
  const project = await createNamedProject(ctx, group, `${label}项目`)
  seedSpeechProfiles(simulator, group.namespace)
  const task = await createTranscriptionTask(ctx, group, project)
  const benchmark = await uploadBenchmark(ctx, group, project.id, task.id)
  return { ctx, group, project, task, benchmark, platform, simulator }
}

function lastSpeechSubmit(simulator: Mp005Simulator) {
  const request = [...simulator.requests]
    .reverse()
    .find((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
  assert.ok(request, '缺少语音转写提交请求')
  return request
}

function assertSubmitSource(
  grant: { url: string; expiresAt: string; sha256: string; byteSize: number; objectVersion: string },
  base: TranscriptionBase,
): void {
  const versionId = base.platform.holdEvents.filter((event) => event.action === 'acquire').at(-1)?.versionId
  assert.ok(versionId)
  assert.match(grant.url, /^http:\/\/127\.0\.0\.1:\d+\//u)
  assert.ok(!Number.isNaN(Date.parse(grant.expiresAt)))
  assert.equal(grant.sha256, base.benchmark.sha256)
  assert.equal(grant.byteSize, base.benchmark.byteSize)
  assert.equal(grant.objectVersion, versionId)
}

function assertSubmitRequest(base: TranscriptionBase): void {
  const request = lastSpeechSubmit(base.simulator)
  const body = request.body as {
    contractVersion: string
    context: Record<string, string>
    idempotencyKey: string
    source: {
      readGrant: { url: string; expiresAt: string; sha256: string; byteSize: number; objectVersion: string }
    }
    model: Record<string, unknown>
  }
  assert.equal(body.contractVersion, '0.5.0')
  assert.deepEqual(
    { ...body.context, traceId: typeof body.context.traceId },
    {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      namespace: base.group.namespace,
      actorId: base.group.account.userId,
      traceId: 'string',
    },
  )
  assert.ok(body.idempotencyKey.startsWith('jm-'))
  assertSubmitSource(body.source.readGrant, base)
  assert.deepEqual(body.model, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-primary',
    parameters: { language: 'zh', transcribeModel: 'small', keywords: '合成词，地名' },
  })
  assert.equal(request.claims?.ownerNamespace, base.group.namespace)
  assert.equal(request.claims?.actorId, base.group.account.userId)
  assert.ok(request.claims?.scope.includes('speech.execute'))
}

function assertInitialTranscription(posted: JmTranscriptionHttpView): void {
  assert.equal(posted.status, 'normalizing')
  assert.equal(posted.profileKey, 'speech-primary')
  assert.equal(posted.transcribeModel, 'small')
  assert.equal(posted.keywords, '合成词，地名')
  assert.deepEqual(posted.parameters, {
    language: 'zh',
    transcribeModel: 'small',
    keywords: '合成词，地名',
  })
  assert.ok(posted.transcriptionId?.startsWith('spc_sim_'))
  assert.ok(posted.progress)
  assert.equal(posted.progress.stage, 'extracting')
  assert.equal(posted.progress.message, '正在提取视频音轨')
  assert.equal(posted.progress.totalSeconds, 10)
  assert.equal(posted.progress.processedSeconds, 0)
  assert.equal(posted.progress.percent, null)
  assert.equal(posted.originalText, null)
  assert.equal(posted.rawText, null)
  assert.equal(posted.segments.length, 0)
  assert.equal(posted.punctuationChanges.length, 0)
  assert.equal(posted.timelineSummary, null)
  assert.equal(posted.reviewCount, 0)
  assert.equal(posted.note, '')
  assert.equal(posted.error, null)
  assert.deepEqual(posted.backups, [])
  assert.equal(posted.completedAt, null)
  assert.deepEqual(Object.keys(posted).sort(), [
    'backups',
    'beforePunctuation',
    'completedAt',
    'createdAt',
    'error',
    'keywords',
    'note',
    'originalText',
    'parameters',
    'profileKey',
    'progress',
    'punctuationChanges',
    'rawText',
    'reviewCount',
    'segments',
    'status',
    'timelineSummary',
    'transcribeModel',
    'transcriptionId',
    'updatedAt',
  ])
}

function assertStage(
  progress: {
    stage: string
    message: string
    percent: number | null
    totalSeconds: number | null
    processedSeconds: number
  } | null,
  stage: string,
  message: string,
): void {
  assert.ok(progress)
  assert.equal(progress.stage, stage)
  assert.equal(progress.message, message)
  assert.equal(progress.percent, null)
  assert.equal(progress.totalSeconds, 10)
  assert.equal(progress.processedSeconds, 0)
}

async function readState(base: TranscriptionBase): Promise<JmTranscriptionHttpView> {
  const { transcription } = await readTranscription(base.ctx, base.group, base.project.id, base.task.id)
  assert.ok(transcription)
  return transcription
}

async function assertRemoteStages(base: TranscriptionBase): Promise<void> {
  const one = await readState(base)
  assert.equal(one.status, 'normalizing')
  assertStage(one.progress, 'extracting', '正在提取视频音轨')
  assert.equal(one.originalText, null)
  const two = await readState(base)
  assert.equal(two.status, 'transcribing')
  assertStage(two.progress, 'decoding', '正在分析人声并识别文字，等待本轮结果')
  assert.ok(two.progress)
  const stageStartedAt = two.progress.stageStartedAt
  const three = await readState(base)
  assert.equal(three.status, 'transcribing')
  assert.ok(three.progress)
  assert.equal(three.progress.stageStartedAt, stageStartedAt)
  assert.equal(three.progress.percent, null)
}

function assertCompleteProgress(transcription: JmTranscriptionHttpView): void {
  assert.equal(transcription.status, 'succeeded')
  assert.ok(transcription.progress)
  assert.equal(transcription.progress.stage, 'complete')
  assert.equal(transcription.progress.message, 'complete')
  assert.equal(transcription.progress.percent, 100)
  assert.equal(transcription.progress.processedSeconds, 10)
  assert.equal(transcription.progress.totalSeconds, 10)
  assert.ok(transcription.completedAt)
  assert.equal(transcription.error, null)
}

function assertOutcomeText(transcription: JmTranscriptionHttpView): void {
  const line = '今天天气很好，我们一起去公园散步。'
  assert.equal(transcription.originalText, `${line}${line}`)
  assert.equal(transcription.originalText?.split('今天天气很好').length, 3)
  assert.ok(transcription.rawText?.includes('今天天氣很好,我們一起去公園散步。'))
  assert.equal(transcription.rawText?.split('\n').length, 2)
  assert.equal(transcription.beforePunctuation?.split(',').length, 3)
  assert.equal(transcription.segments.length, 2)
  assert.deepEqual(
    transcription.segments.map((segment) => [segment.beginMs, segment.endMs]),
    [
      [0, 4280],
      [5760, 9720],
    ],
  )
  assert.equal(transcription.segments[0]?.rawText, '今天天氣很好,我們一起去公園散步。')
  assert.equal(transcription.segments[0]?.text, line)
  assert.equal(transcription.segments[1]?.text, line)
  assert.equal(transcription.segments[1]?.beginMs, 5760)
}

function assertOutcomeReview(transcription: JmTranscriptionHttpView, originalTask: JmTaskView): void {
  assert.equal(transcription.reviewCount, 2)
  assert.deepEqual(transcription.segments[0]?.uncertainWords, ['公园'])
  assert.ok(transcription.segments[0]?.reasons.includes('部分词语把握较低'))
  assert.deepEqual(
    transcription.punctuationChanges.map((change) => [
      change.position,
      change.from,
      change.to,
      change.startMs,
    ]),
    [
      [6, ',', '，', 0],
      [23, ',', '，', 5760],
    ],
  )
  assert.deepEqual(transcription.timelineSummary, {
    schemaVersion: '1.0',
    sentenceCount: 2,
    wordCount: 16,
    gapCount: 0,
    repeatedLinesPreserved: true,
  })
  assert.equal(transcription.backups.length, 1)
  const backup = transcription.backups[0]
  assert.ok(backup)
  assert.match(backup.fileName, /^重新识别前文案_\d{8}-\d{6}_[0-9a-f]{6}\.txt$/u)
  assert.equal(backup.text, originalTask.script)
}

async function assertSavingAndComplete(base: TranscriptionBase): Promise<void> {
  const { ctx, group, project, task } = base
  const four = (await readTranscription(ctx, group, project.id, task.id)).transcription
  assert.equal(four?.status, 'saving')
  assertStage(four?.progress ?? null, 'saving', '文字识别完成，正在备份文案、整理校对信息并保存')
  assert.equal(four?.originalText, null)
  assert.deepEqual(four?.backups, [])
  const five = (await readTranscription(ctx, group, project.id, task.id)).transcription
  assert.ok(five)
  assertCompleteProgress(five)
  assertOutcomeText(five)
  assertOutcomeReview(five, base.task)
  const six = (await readTranscription(ctx, group, project.id, task.id)).transcription
  assert.deepEqual(six, five)
}

async function assertPreviewErrors(base: TranscriptionBase): Promise<void> {
  for (const [body, status, code] of [
    [{ script: '   ' }, 400, 'JM_SCRIPT_INVALID'],
    [{ script: 'x'.repeat(50_001) }, 400, 'JM_SCRIPT_INVALID'],
    [{ script: 12 }, 400, 'JM_SCRIPT_INVALID'],
    [{ script: 'x', workspaceId: 'ws-forged' }, 400, 'INVALID_JM_INPUT'],
  ] as const) {
    assertJmError(
      await previewPunctuation(base.ctx, base.group, base.project.id, base.task.id, body),
      base.group,
      status,
      code,
    )
  }
}

async function assertPreviewOnly(base: TranscriptionBase): Promise<void> {
  const { ctx, group, project, task } = base
  const beforeTask = taskOf(await getTask(ctx, group, project.id, task.id), 200)
  const beforeState = await readTranscription(ctx, group, project.id, task.id)
  const script = '今天天气很好,我们一起去公园散步。\n第二段,继续。'
  const response = await previewPunctuation(ctx, group, project.id, task.id, { script })
  const preview = previewOf(response)
  assert.equal(preview.text, '今天天气很好，我们一起去公园散步。\n第二段，继续。')
  assert.equal(preview.changed, true)
  assert.equal(preview.note, PUNCTUATION_PREVIEW_NOTE)
  assert.deepEqual(
    preview.changes.map((change) => [change.position, change.from, change.to]),
    [
      [6, ',', '，'],
      [21, ',', '，'],
    ],
  )
  assert.deepEqual(Object.keys(response.body as object).sort(), [
    'changed',
    'changes',
    'note',
    'status',
    'text',
  ])
  const afterTask = taskOf(await getTask(ctx, group, project.id, task.id), 200)
  const afterState = await readTranscription(ctx, group, project.id, task.id)
  assert.deepEqual(afterTask, beforeTask)
  assert.deepEqual(afterState, beforeState)
  const defaultPreview = previewOf(await previewPunctuation(ctx, group, project.id, task.id, {}))
  assert.equal(defaultPreview.text, beforeTask.script)
  assert.equal(defaultPreview.changed, false)
  const garbled = previewOf(
    await previewPunctuation(ctx, group, project.id, task.id, { script: '你好\uFFFD世界' }),
  )
  assert.equal(garbled.changed, false)
  assert.equal(garbled.text, '你好\uFFFD世界')
  assert.equal(garbled.note, PUNCTUATION_WARNING_GARBLED)
  const unreliable = previewOf(
    await previewPunctuation(ctx, group, project.id, task.id, { script: '甲'.repeat(15) }),
  )
  assert.equal(unreliable.changed, false)
  assert.equal(unreliable.note, PUNCTUATION_WARNING_UNRELIABLE)
  await assertPreviewErrors(base)
}

export async function runTranscriptionHappyScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const base = await setupTranscriptionBase(ctx, platform, simulator, 'jm-transcription-happy')
  simulator.setSpeechScenario({
    submitStatus: 'normalizing',
    steps: ['normalizing', 'transcribing', 'transcribing', 'succeeded', 'succeeded'],
    timeline: repeatedTenSecondTimeline(),
    durationPts: tenSecondDurationPts,
  })
  try {
    const posted = transcriptionOf(
      await transcribe(ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY),
      202,
    )
    assertSubmitRequest(base)
    assertInitialTranscription(posted)
    await assertRemoteStages(base)
    await assertSavingAndComplete(base)
    const reopened = taskOf(await getTask(ctx, base.group, base.project.id, base.task.id), 200)
    assert.equal(reopened.version, 2)
    assert.equal(reopened.script, '今天天气很好，我们一起去公园散步。今天天气很好，我们一起去公园散步。')
    await assertPreviewOnly(base)
  } finally {
    simulator.setSpeechScenario(undefined)
  }
}

export async function correctedTask(base: TranscriptionBase, script: string): Promise<JmTaskView> {
  const before = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  const updated = await updateTask(base.ctx, base.group, base.project.id, base.task.id, {
    name: before.name,
    script,
    scene: before.scene,
    speed: before.speed,
    budget: before.budget,
    expectedVersion: before.version,
  })
  return taskOf(updated, 200)
}
