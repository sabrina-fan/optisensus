import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { identityConfig } from './support/identity-http-fixtures.mts'
import { assertIdentityHeaders, assertServiceClaims } from './support/mp-005-test-support.mts'
import type { SimRequestRecord } from './support/mp-005-simulator-types.mts'
import {
  addScript,
  addVideo,
  assertPairingError,
  boardNow,
  boardOf,
  pairingRequest,
  startScriptPairingHarness,
  transcribeBody,
  videoOf,
  type BoardView,
  type PairingVideoView,
  type ScriptPairingHarness,
  type ScriptPairingTarget,
} from './support/script-pairing-harness.mts'

let harness: ScriptPairingHarness

before(async () => {
  harness = await startScriptPairingHarness()
})

after(async () => {
  await harness?.close()
})

type MissingVideo = {
  target: ScriptPairingTarget
  videoId: string
  versionId: string
  sha256: string
  byteSize: number
}

type ReadyVideo = {
  target: ScriptPairingTarget
  videoId: string
  transcriptionId: string
  board: BoardView
}

async function missingVideo(label: string, fileName = 'narration.mp4', seed = 41): Promise<MissingVideo> {
  const target = await harness.newTarget(label)
  const added = await addVideo(harness, target, fileName, seed)
  assert.equal(added.response.status, 201)
  const board = await boardNow(harness, target)
  const video = videoOf(board, fileName)
  assert.equal(video.pairing.status, 'missing')
  return {
    target,
    videoId: video.videoId,
    versionId: added.uploaded.version.versionId,
    sha256: added.uploaded.sha256,
    byteSize: added.uploaded.bytes.length,
  }
}

async function saveManuscript(target: ScriptPairingTarget, videoId: string, text: string): Promise<void> {
  const response = await pairingRequest(harness, target, `/videos/${videoId}/manuscript`, {
    method: 'POST',
    body: { text },
  })
  assert.equal(response.status, 200)
}

function postTranscription(target: ScriptPairingTarget, videoId: string, body: unknown = transcribeBody()) {
  return pairingRequest(harness, target, `/videos/${videoId}/transcriptions`, { method: 'POST', body })
}

function refreshDraft(target: ScriptPairingTarget, videoId: string) {
  return pairingRequest(harness, target, `/videos/${videoId}/draft/refresh`, { method: 'POST' })
}

function correctSentences(
  target: ScriptPairingTarget,
  videoId: string,
  sentences: readonly { index: number; text: string }[],
) {
  return pairingRequest(harness, target, `/videos/${videoId}/draft/corrections`, {
    method: 'POST',
    body: { sentences },
  })
}

function assertSpeechSubmit(
  submit: SimRequestRecord,
  target: ScriptPairingTarget,
  traceId: string | null,
  source: MissingVideo,
  model: unknown,
): void {
  assert.equal(submit.path, '/v1/speech/transcriptions')
  assert.equal(submit.traceHeader, traceId)
  assertServiceClaims(
    submit,
    target.group.namespace,
    target.group.account.userId,
    'platform.probe speech.execute',
  )
  const body = submit.body as Record<string, unknown>
  assert.equal(body.contractVersion, '0.4.0')
  assert.equal('normalization' in body, false)
  assert.deepEqual(body.context, {
    clientId: identityConfig.clientId,
    environment: 'test',
    tenantId: identityConfig.tenantId,
    namespace: target.group.namespace,
    actorId: target.group.account.userId,
    traceId: submit.traceHeader,
  })
  assert.match(String(body.idempotencyKey), /^pairing-[0-9a-f-]{36}$/u)
  const grant = (body.source as { readGrant: Record<string, unknown> }).readGrant
  assert.deepEqual(
    { sha256: grant.sha256, byteSize: grant.byteSize, objectVersion: grant.objectVersion },
    { sha256: source.sha256, byteSize: source.byteSize, objectVersion: source.versionId },
  )
  assert.match(String(grant.url), /^http:\/\/127\.0\.0\.1:\d+\//u)
  assert.ok(!Number.isNaN(Date.parse(String(grant.expiresAt))))
  assert.deepEqual(body.model, model)
}

async function saveAndSubmit(label: string, seed = 41): Promise<ReadyVideo> {
  const info = await missingVideo(label, 'narration.mp4', seed)
  await saveManuscript(info.target, info.videoId, '手稿：今天天气很好。')
  const submitted = boardOf(await postTranscription(info.target, info.videoId), 202)
  const transcriptionId = videoOf(submitted, 'narration.mp4').draft?.transcriptionId
  assert.ok(transcriptionId)
  return { target: info.target, videoId: info.videoId, transcriptionId, board: submitted }
}

async function refreshCase(label: string, seed = 41): Promise<ReadyVideo> {
  const submitted = await saveAndSubmit(label, seed)
  const board = boardOf(await refreshDraft(submitted.target, submitted.videoId))
  return { ...submitted, board }
}

function assertReadyEvidence(video: PairingVideoView): void {
  assert.equal(video.manuscript, '手稿：今天天气很好。')
  const draft = video.draft
  assert.ok(draft)
  assert.equal(draft.status, 'ready')
  assert.equal(draft.error, null)
  assert.equal(draft.revision, 0)
  assert.equal(draft.corrected, null)
  assert.equal(draft.reviewRequired, true)
  assert.deepEqual(draft.reviewReasons, ['missing_word_timing', 'missing_confidence'])
  const original = draft.original
  assert.ok(original)
  assert.equal(original.schemaVersion, '1.0')
  assert.equal(original.sentences.length, 2)
  assert.equal(original.sentences[0]?.reviewRequired, false)
  const missingSentence = original.sentences[1]
  assert.ok(missingSentence)
  assert.equal(missingSentence.reviewRequired, true)
  assert.deepEqual(missingSentence.reviewReasons, ['missing_word_timing', 'missing_confidence'])
  assert.deepEqual(
    missingSentence.words.map((item) => [
      item.index,
      item.text,
      item.beginMs,
      item.endMs,
      item.reviewRequired,
    ]),
    [
      [0, '今天', 6000, 6700, false],
      [1, '天氣', null, null, true],
      [2, '很好', 7400, 8400, false],
    ],
  )
  const gapWord = missingSentence.words[1]
  assert.equal(gapWord?.timingGap, true)
  assert.equal(gapWord?.timingReason, 'missing_word_timing')
  assert.equal(gapWord?.confidence, null)
  assert.deepEqual(gapWord?.reviewReasons, ['missing_word_timing', 'missing_confidence'])
}

const CORRECTIONS = [
  { index: 0, text: '今天天气很好。' },
  { index: 1, text: '今天天气很好！' },
]

test('缺稿原片复用 MP-006 提交转写并核对来源授权、模型选择与身份声明', async () => {
  const source = await missingVideo('submit')
  const notes = '口述手稿：先报标题，再讲天气。'
  await saveManuscript(source.target, source.videoId, notes)
  const model = {
    purpose: 'speech.transcribe',
    profileKey: 'custom-speech-profile.v2',
    parameters: { language: 'zh', punctuation: true, hint: ['天气'] },
  }
  const before = harness.simulator.requests.length
  const response = await postTranscription(source.target, source.videoId, { model })
  const board = boardOf(response, 202)
  const video = videoOf(board, 'narration.mp4')
  assert.equal(video.manuscript, notes)
  assert.equal(video.draft?.status, 'generating')
  assert.ok(video.draft?.transcriptionId?.startsWith('spc_sim_'))
  assert.equal(video.draft?.error, null)
  assert.equal(video.draft?.original, null)
  assert.deepEqual(video.draft?.model, model)
  const records = harness.simulator.requests.slice(before)
  const submit = records.find((item) => item.method === 'POST')
  assert.ok(submit)
  assertSpeechSubmit(submit, source.target, response.headers.get('x-trace-id'), source, model)
})

test('刷新取得带时间底稿并核对轮询身份声明，缺失词级证据标明待核', async () => {
  const submitted = await saveAndSubmit('review')
  const earlyCorrection = await correctSentences(submitted.target, submitted.videoId, [
    { index: 0, text: '未就绪' },
  ])
  assertPairingError(earlyCorrection, 409, 'SCRIPT_PAIRING_DRAFT_NOT_READY')

  const before = harness.simulator.requests.length
  const refreshed = await refreshDraft(submitted.target, submitted.videoId)
  const board = boardOf(refreshed)
  const poll = harness.simulator.requests.slice(before).find((item) => item.method === 'GET')
  assert.ok(poll)
  assert.equal(poll.path, `/v1/speech/transcriptions/${submitted.transcriptionId}`)
  assert.equal(poll.traceHeader, refreshed.headers.get('x-trace-id'))
  assertServiceClaims(
    poll,
    submitted.target.group.namespace,
    submitted.target.group.account.userId,
    'platform.probe speech.read',
  )
  assertIdentityHeaders(poll, submitted.target.group.namespace, submitted.target.group.account.userId)
  assertReadyEvidence(videoOf(board, 'narration.mp4'))
})

test('校订保存后重开仍保留原始时间证据与待核标记', async () => {
  const { target, videoId } = await refreshCase('review-correct')
  const correctedBoard = boardOf(await correctSentences(target, videoId, [CORRECTIONS[1]!, CORRECTIONS[0]!]))
  const correctedDraft = videoOf(correctedBoard, 'narration.mp4').draft
  assert.ok(correctedDraft)
  const corrected = correctedDraft.corrected
  assert.ok(corrected)
  assert.equal(correctedDraft.status, 'ready')
  assert.equal(correctedDraft.revision, 1)
  assert.equal(corrected.revision, 1)
  assert.equal(corrected.updatedByUserId, target.group.account.userId)
  assert.deepEqual(corrected.sentences, CORRECTIONS)
  assert.equal(correctedDraft.reviewRequired, true)
  const original = correctedDraft.original
  assert.ok(original)
  const missingSentence = original.sentences[1]
  assert.ok(missingSentence)
  const gapWord = missingSentence.words[1]
  assert.ok(gapWord)
  assert.equal(gapWord.beginMs, null)
  assert.equal(missingSentence.reviewRequired, true)

  const reloaded = await boardNow(harness, target)
  const reopened = videoOf(reloaded, 'narration.mp4').draft
  assert.ok(reopened)
  const reopenedCorrected = reopened.corrected
  assert.ok(reopenedCorrected)
  const reopenedOriginal = reopened.original
  assert.ok(reopenedOriginal)
  assert.equal(reopened.status, 'ready')
  assert.equal(reopened.revision, 1)
  assert.deepEqual(reopenedCorrected.sentences, CORRECTIONS)
  assert.deepEqual(reopened.reviewReasons, ['missing_word_timing', 'missing_confidence'])
  assert.equal(reopenedOriginal.sentences.length, 2)
})

test('刷新失败持久化失败底稿并保留校订与原始证据，恢复后继续可重开', async () => {
  const { target, videoId } = await refreshCase('review-failure', 42)
  boardOf(await correctSentences(target, videoId, CORRECTIONS))
  harness.simulator.failNext(503, 'MODEL_UNAVAILABLE')
  assertPairingError(await refreshDraft(target, videoId), 503, 'PLATFORM_UNAVAILABLE')
  const degraded = videoOf(await boardNow(harness, target), 'narration.mp4')
  assert.equal(degraded.manuscript, '手稿：今天天气很好。')
  const degradedDraft = degraded.draft
  assert.ok(degradedDraft)
  const degradedError = degradedDraft.error
  assert.ok(degradedError)
  const degradedCorrected = degradedDraft.corrected
  assert.ok(degradedCorrected)
  assert.equal(degradedDraft.status, 'failed')
  assert.equal(degradedError.code, 'PLATFORM_UNAVAILABLE')
  assert.equal(degradedError.retryable, true)
  assert.deepEqual(degradedCorrected.sentences, CORRECTIONS)
  assert.equal(degradedDraft.revision, 1)
  assert.ok(degradedDraft.original)

  const recovered = boardOf(await refreshDraft(target, videoId))
  const recoveredDraft = videoOf(recovered, 'narration.mp4').draft
  assert.ok(recoveredDraft)
  const recoveredCorrected = recoveredDraft.corrected
  assert.ok(recoveredCorrected)
  const recoveredOriginal = recoveredDraft.original
  assert.ok(recoveredOriginal)
  assert.equal(recoveredDraft.status, 'ready')
  assert.equal(recoveredDraft.error, null)
  assert.equal(recoveredDraft.revision, 1)
  assert.deepEqual(recoveredCorrected.sentences, CORRECTIONS)
  assert.equal(recoveredOriginal.schemaVersion, '1.0')
})

test('已配对或同名多份未选择时拒绝转写，非缺稿与无效请求被拒', async () => {
  const { target, videoId } = await missingVideo('gates', 'gates.mp4', 51)
  assert.equal((await addScript(harness, target, 'gates.txt', '配稿文案')).status, 201)
  const video = videoOf(await boardNow(harness, target), 'gates.mp4')
  assert.equal(video.pairing.status, 'auto_matched')
  assertPairingError(await postTranscription(target, video.videoId), 409, 'SCRIPT_PAIRING_HAS_SCRIPT')
  assert.equal((await addScript(harness, target, 'gates.md', '另一份配稿')).status, 201)
  const ambiguous = videoOf(await boardNow(harness, target), 'gates.mp4')
  assert.equal(ambiguous.pairing.status, 'ambiguous')
  assertPairingError(await postTranscription(target, video.videoId), 409, 'SCRIPT_PAIRING_CHOICE_AMBIGUOUS')
  const none = boardOf(
    await pairingRequest(harness, target, `/videos/${video.videoId}/choice`, {
      method: 'POST',
      body: { choice: 'none' },
    }),
  )
  assert.equal(videoOf(none, 'gates.mp4').pairing.status, 'none')
  assertPairingError(await refreshDraft(target, video.videoId), 404, 'SCRIPT_PAIRING_DRAFT_NOT_FOUND')
  const badBody = await postTranscription(target, video.videoId, {
    model: { ...(transcribeBody().model as Record<string, unknown>), purpose: 'text.generate' },
  })
  assertPairingError(badBody, 400, 'SCRIPT_PAIRING_INVALID_INPUT')
  const unknownVideo = await pairingRequest(harness, target, '/videos/spv_missing/transcriptions', {
    method: 'POST',
    body: transcribeBody(),
  })
  assertPairingError(unknownVideo, 404, 'SCRIPT_PAIRING_VIDEO_NOT_FOUND')
  assert.equal((await postTranscription(target, videoId)).status, 202)
})

test('校订请求在生成中、句数不符或空白内容时被严格拒绝', async () => {
  const { videoId, target } = await missingVideo('gates-correction', 'gates.mp4', 52)
  await saveManuscript(target, videoId, '校订校验手稿')
  await postTranscription(target, videoId)
  const badCount = await correctSentences(target, videoId, [{ index: 0, text: '只有一句' }])
  assertPairingError(badCount, 409, 'SCRIPT_PAIRING_DRAFT_NOT_READY')
  await refreshDraft(target, videoId)
  const wrongShape = await correctSentences(target, videoId, [{ index: 0, text: '甲' }])
  assertPairingError(wrongShape, 422, 'SCRIPT_PAIRING_CORRECTION_INVALID')
  const blank = await correctSentences(target, videoId, [
    { index: 0, text: '   ' },
    { index: 1, text: '乙' },
  ])
  assertPairingError(blank, 422, 'SCRIPT_PAIRING_CORRECTION_INVALID')
})

test('转写失败持久化失败底稿且保留原片与手稿，停用配置失败后可重试', async () => {
  const { target, videoId } = await missingVideo('failure', 'failure.mp4', 61)
  await saveManuscript(target, videoId, '失败也要保留的手稿')
  harness.simulator.failNext(503, 'MODEL_UNAVAILABLE')
  assertPairingError(await postTranscription(target, videoId), 503, 'PLATFORM_UNAVAILABLE')
  const retained = videoOf(await boardNow(harness, target), 'failure.mp4')
  assert.equal(retained.manuscript, '失败也要保留的手稿')
  const retainedDraft = retained.draft
  assert.ok(retainedDraft)
  const retainedError = retainedDraft.error
  assert.ok(retainedError)
  assert.equal(retainedDraft.status, 'failed')
  assert.equal(retainedDraft.transcriptionId, null)
  assert.equal(retainedError.code, 'PLATFORM_UNAVAILABLE')
  assert.equal(retainedError.retryable, true)
  assertPairingError(await refreshDraft(target, videoId), 409, 'SCRIPT_PAIRING_DRAFT_NOT_READY')

  harness.simulator.failNext(403, 'MODEL_PROFILE_DISABLED')
  const denied = await postTranscription(target, videoId, transcribeBody('disabled-profile'))
  assertPairingError(denied, 403, 'MODEL_PROFILE_DISABLED')
  const deniedBoard = videoOf(await boardNow(harness, target), 'failure.mp4')
  assert.equal(deniedBoard.manuscript, '失败也要保留的手稿')
  const deniedDraft = deniedBoard.draft
  assert.ok(deniedDraft)
  const deniedError = deniedDraft.error
  assert.ok(deniedError)
  assert.equal(deniedDraft.status, 'failed')
  assert.equal(deniedError.code, 'MODEL_PROFILE_DISABLED')
  assert.equal(deniedError.retryable, false)
  assert.equal(deniedDraft.model.profileKey, 'disabled-profile')

  const retried = boardOf(await postTranscription(target, videoId), 202)
  const generating = videoOf(retried, 'failure.mp4')
  const generatingDraft = generating.draft
  assert.ok(generatingDraft)
  assert.equal(generatingDraft.status, 'generating')
  assert.equal(generatingDraft.error, null)
})

test('刷新失败保留原片、手稿与转录编号，重试后恢复带时间底稿', async () => {
  const { target, videoId } = await missingVideo('refresh-failure', 'failure.mp4', 62)
  await saveManuscript(target, videoId, '失败也要保留的手稿')
  boardOf(await postTranscription(target, videoId), 202)
  harness.simulator.failNext(503, 'MODEL_UNAVAILABLE')
  const refreshFailed = await refreshDraft(target, videoId)
  assertPairingError(refreshFailed, 503, 'PLATFORM_UNAVAILABLE')
  const afterFailure = videoOf(await boardNow(harness, target), 'failure.mp4')
  assert.equal(afterFailure.manuscript, '失败也要保留的手稿')
  assert.equal(afterFailure.draft?.status, 'failed')
  assert.equal(afterFailure.draft?.error?.code, 'PLATFORM_UNAVAILABLE')
  assert.ok(afterFailure.draft?.transcriptionId)

  const recovered = videoOf(boardOf(await refreshDraft(target, videoId)), 'failure.mp4')
  assert.equal(recovered.manuscript, '失败也要保留的手稿')
  assert.equal(recovered.draft?.status, 'ready')
  assert.equal(recovered.draft?.error, null)
  assert.equal(recovered.draft?.original?.sentences.length, 2)
})
