import { execFileSync } from 'node:child_process'
import { intercept, analysis } from './qa-spjm-proxy.mts'
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { createTestFlowContext, type ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { tourTaskBody, TOUR_SEGMENTS } from './jm-007-tour-http-flow.mts'
import { checkOf, reviewedOf } from './jm-013-segment-review-core.mts'
import {
  LINE,
  MISSING_TAIL,
  REVIEW_BODY,
  setupSegmentBase,
  uploadSegment,
  wavBytes,
  reviewSegment,
  readSegmentState,
  setReviewScenarios,
  resetReviewScenarios,
  assertJmError,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'

const fileKey = 'jm-file-asr'
const body = { modelProfileKey: fileKey }
const tx = '/v1/speech/transcriptions'
const an = '/v1/speech/analyses'
function seed(base: SegmentBase, provider = 'bailian', capability = 'audio.transcribe') {
  const { simulator, group } = base
  simulator.seedCredential(group.namespace, {
    alias: 'file-asr',
    provider,
    mode: 'encrypted',
    secret: 'synthetic-asr',
  })
  simulator.seedProfile(group.namespace, {
    purpose: 'speech.transcribe',
    profileKey: fileKey,
    displayName: '合成百炼文件转写',
    modelId: 'synthetic-speech-v1',
    provider,
    credentialAlias: 'file-asr',
    capabilities: [capability],
    parameters: { language: { type: 'string', required: false, default: 'zh' } },
  })
}

async function fixture(env: ApiHttpTestEnvironment, label: string, tour = false) {
  const base = await setupSegmentBase(createTestFlowContext(env), env.platform, env.modelsSimulator!, label, {
    segments: [{ text: LINE }],
    ...(tour ? { taskOverrides: tourTaskBody() } : { voiceHz: 180 }),
  })
  const bytes = wavBytes(180, 4)
  if (tour) bytes.fill(0, 44 + 32000, 44 + 96000)
  await uploadSegment(base, 0, bytes)
  return base
}
function submissions(base: SegmentBase, start: number) {
  return base.simulator.requests
    .slice(start)
    .filter((r) => r.method === 'POST' && [tx, an].includes(r.path))
    .map((r) => r.path)
}

async function guard(
  env: ApiHttpTestEnvironment,
  label: string,
  provider: string,
  capability: string,
  revoked = false,
) {
  const base = await fixture(env, label)
  seed(base, provider, capability)
  if (revoked) base.simulator.setAuthorization(base.group.namespace, fileKey, 'revoked', null)
  const start = base.simulator.requests.length
  assertJmError(
    await reviewSegment(base, 0, body),
    base.group,
    revoked ? 403 : 404,
    revoked ? 'JM_AUTHORIZATION_REVOKED' : 'JM_MODEL_NOT_FOUND',
  )
  assertJmError(await reviewSegment(base, 0, REVIEW_BODY), base.group, 404, 'JM_MODEL_NOT_FOUND')
  assert.deepEqual(submissions(base, start), [])
  assert.equal((await readSegmentState(base)).segments[0]?.latestReview, null)
}

async function checkClip(env: ApiHttpTestEnvironment, tour: boolean) {
  const base = await fixture(env, tour ? 'asr-tour' : 'asr-narration', tour)
  seed(base)
  const { simulator: sim } = base
  sim.setAuthorization(base.group.namespace, 'speech-analysis-primary', 'revoked', null)
  setReviewScenarios(sim, tour ? TOUR_SEGMENTS[0]!.text : MISSING_TAIL)
  const start = sim.requests.length
  const { review } = reviewedOf(await reviewSegment(base, 0, body))
  assert.ok(review.transcriptionId)
  assert.equal(review.analysisId, null)
  assert.equal(review.analysisProfileKey, 'local/ffmpeg')
  const check = checkOf(review)
  assert.deepEqual(check.missed_words, tour ? [] : ['公园散步'])
  assert.deepEqual(check.silences, tour ? [[1, 3]] : [])
  assert.ok(Math.abs(Number(check.median_pitch_hz) - 180) < 5)
  if (!tour) assert.ok(Math.abs(Number(check.reference_pitch_hz) - 180) < 5)
  const repeat = reviewedOf(await reviewSegment(base, 0, body))
  assert.equal(repeat.review.reviewId, review.reviewId)
  const state = await readSegmentState(base)
  assert.deepEqual(state.segments[0]?.latestReview, review)
  assert.deepEqual(submissions(base, start), [tx])
  assert.equal(
    sim.requests.slice(start).some((r) => decodeURIComponent(r.path).includes('speech.analyze')),
    false,
  )
}

async function noAudio(env: ApiHttpTestEnvironment) {
  const base = await setupSegmentBase(
    createTestFlowContext(env),
    env.platform,
    env.modelsSimulator!,
    'file-asr-mute',
    { segments: [{ text: LINE }] },
  )
  seed(base)
  const video = execFileSync(
    process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=black:s=128x128:d=2',
      '-threads',
      '1',
      '-an',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { timeout: 15000 },
  )
  await uploadSegment(base, 0, video)
  setReviewScenarios(base.simulator, LINE)
  const start = base.simulator.requests.length
  const first = reviewedOf(await reviewSegment(base, 0, body))
  assert.ok(first.review.transcriptionId)
  assert.equal(first.review.analysisId, null)
  assert.equal(first.state.ready, false)
  assert.equal(first.review.check?.pending_speech, 'transcription')
  const again = reviewedOf(await reviewSegment(base, 0, { ...body, resumeReviewId: first.review.reviewId }))
  assert.equal(again.review.transcriptionId, first.review.transcriptionId)
  assert.equal(again.review.check?.silences, undefined)
  assert.deepEqual(submissions(base, start), [tx])
}

async function pending(env: ApiHttpTestEnvironment, extraEnv: Record<string, string>) {
  const base = await fixture(env, 'asr-pending')
  seed(base)
  const { simulator: sim } = base
  setReviewScenarios(sim, LINE, { speechFailure: { status: 503, code: 'SPEECH_UNAVAILABLE' } })
  const start = sim.requests.length
  const { review } = reviewedOf(await reviewSegment(base, 0, body))
  assert.ok(review.transcriptionId)
  assert.equal(review.check?.analysis_review_id, undefined)
  extraEnv.OPTISENSUS_FILE_ASR_PROFILE = 'new-asr-key'
  await env.restart()
  base.ctx = createTestFlowContext(env)
  sim.setAuthorization(base.group.namespace, fileKey, 'revoked', null)
  assertJmError(
    await reviewSegment(base, 0, { modelProfileKey: 'new-asr-key' }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
  const old = { ...body, resumeReviewId: review.reviewId, modelParameters: review.parameters }
  const found = reviewedOf(await reviewSegment(base, 0, old), 'passed')
  assert.equal(found.review.transcriptionId, review.transcriptionId)
  assert.equal(found.review.analysisId, null)
  assert.deepEqual(submissions(base, start), [tx])
}

async function pendingLegacyAnalysis(env: ApiHttpTestEnvironment) {
  const base = await fixture(env, 'legacy-failed-analysis')
  seed(base)
  setReviewScenarios(base.simulator, LINE)
  base.simulator.setAnalysisScenario({ steps: ['failed'] })
  const start = base.simulator.requests.length
  const first = reviewedOf(await reviewSegment(base, 0)).review
  assert.ok(first.transcriptionId && first.analysisId)
  return async () => {
    base.ctx = createTestFlowContext(env)
    const state = await readSegmentState(base)
    assert.partialDeepStrictEqual(state.segments[0], { recovery: 'pending' })
    const recovered = reviewedOf(
      await reviewSegment(base, 0, { ...REVIEW_BODY, resumeReviewId: first.reviewId }),
      'passed',
    ).review
    assert.equal(recovered.transcriptionId, first.transcriptionId)
    assert.equal(recovered.analysisId, null)
    assert.deepEqual(submissions(base, start), [tx, an])
  }
}

export async function reviewWithFileAsr(
  t: TestContext,
  env: ApiHttpTestEnvironment,
  extraEnv: Record<string, string>,
) {
  const recover = await pendingLegacyAnalysis(env)
  extraEnv.OPTISENSUS_FILE_ASR_PROFILE = fileKey
  await env.restart()
  await t.test('旧分析已失败时复用转写，不再申请分析', recover)
  t.after(() => resetReviewScenarios(env.modelsSimulator!))
  await t.test('拒绝非百炼和替代档案', () => guard(env, 'asr-provider', 'http', 'audio.transcribe'))
  await t.test('拒绝无文件转写能力', () => guard(env, 'asr-capability', 'bailian', 'speech.transcribe'))
  await t.test('拒绝已撤权档案', () => guard(env, 'asr-revoked', 'bailian', 'audio.transcribe', true))
  await t.test('口播漏词与音高回读', () => checkClip(env, false))
  await t.test('带看长静音只提示复核', () => checkClip(env, true))
  await t.test('无音轨不误判通过，复查只取原转写', () => noAudio(env))
  await t.test('改档重启后只查原转写', () => pending(env, extraEnv))
}

export async function recoverLegacyAnalysis(
  base: SegmentBase,
  env: ApiHttpTestEnvironment,
  extraEnv: Record<string, string>,
) {
  intercept.drop = analysis
  const first = reviewedOf(await reviewSegment(base, 0)).review
  assert.ok(first.transcriptionId)
  assert.equal(first.analysisId, null)
  extraEnv.OPTISENSUS_FILE_ASR_PROFILE = fileKey
  base.simulator.publish(base.group.namespace, 'speech-primary', { parameters: {} })
  await env.restart()
  base.ctx = createTestFlowContext(env)
  const recovered = reviewedOf(
    await reviewSegment(base, 0, { ...REVIEW_BODY, resumeReviewId: first.reviewId }),
    'passed',
  ).review
  assert.equal(recovered.transcriptionId, first.transcriptionId)
  assert.ok(recovered.analysisId)
}
