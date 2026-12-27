import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { getTask, taskOf } from './jm-http-flow.mts'
import {
  LINE,
  MISSING_TAIL,
  REVIEW_BODY,
  TRADITIONAL_LINE,
  assertJmError,
  confirmSegment,
  ctxRequest,
  gateSegment,
  readSegmentState,
  resetReviewScenarios,
  reviewSegment,
  segmentPath,
  setReviewScenarios,
  setupSegmentBase,
  uploadSegment,
  wavBytes,
  type SegmentBase,
  type SegmentReviewView,
  type SegmentState,
  type SegmentStateSegment,
} from './jm-013-segment-review-fixtures.mts'

export function reviewedOf(
  response: { status: number; text: string; body?: unknown },
  expectedStatus: 'passed' | 'review' = 'review',
): { review: SegmentReviewView; segment: SegmentStateSegment; state: SegmentState } {
  assert.equal(response.status, 200, `片段复核响应异常: ${response.text}`)
  const body = response.body as SegmentState & { review?: SegmentReviewView | null }
  assert.equal(body.status, 'ok')
  assert.equal(body.policy.silence.noiseDb, -40)
  assert.equal(body.policy.silence.minDurationMs, 1500)
  assert.equal(body.policy.gapThresholdMs, 1500)
  assert.equal(body.policy.assessmentVersion, 3)
  assert.ok(body.review, '应返回本次复核记录')
  assert.equal(body.review.status, expectedStatus)
  const segment = body.segments[0]
  assert.ok(segment)
  return { review: body.review, segment, state: body }
}

export function segmentOf(state: SegmentState, index = 0): SegmentStateSegment {
  const segment = state.segments[index]
  assert.ok(segment, `缺少第 ${index + 1} 段`)
  return segment
}

export function uploadStateOf(uploaded: { state?: SegmentState }): SegmentState {
  assert.ok(uploaded.state, '应返回片段状态')
  return uploaded.state
}

export function reasonsOf(check: Record<string, unknown>): string[] {
  assert.ok(Array.isArray(check.reasons))
  return check.reasons as string[]
}

function hasReason(reasons: readonly string[], keyword: string): boolean {
  return reasons.some((reason) => reason.includes(keyword))
}

export function checkOf(review: SegmentReviewView): Record<string, unknown> {
  assert.ok(review.check, '复核记录应包含检查结果')
  return review.check
}

async function assertTaskMirror(base: SegmentBase, index: number, status: string): Promise<void> {
  const task = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  const segment = task.segments[index] as Record<string, unknown>
  assert.equal(segment.status, status)
  assert.ok(segment.speech_check && typeof segment.speech_check === 'object')
}

function assertSpeechRequests(simulator: Mp005Simulator): void {
  const requests = simulator.requests
  assert.ok(
    requests.every((entry) => !entry.path.includes('/v1/speech/syntheses')),
    '不得调用付费语音合成',
  )
  const transcribe = [...requests]
    .reverse()
    .find((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
  const analyze = [...requests]
    .reverse()
    .find((entry) => entry.method === 'POST' && entry.path === '/v1/speech/analyses')
  assert.ok(transcribe, '缺少转写提交请求')
  assert.ok(analyze, '缺少语音分析提交请求')
  const txBody = transcribe.body as { model: { purpose: string; profileKey: string } }
  assert.equal(txBody.model.purpose, 'speech.transcribe')
  assert.equal(txBody.model.profileKey, 'speech-primary')
  const anBody = analyze.body as {
    model: { purpose: string; profileKey: string }
    analysis: { silence: { noiseDb: number; minDurationMs: number } }
  }
  assert.equal(anBody.model.purpose, 'speech.analyze')
  assert.equal(anBody.model.profileKey, 'speech-analysis-primary')
  assert.deepEqual(anBody.analysis, { silence: { noiseDb: -40, minDurationMs: 1500 } })
}

async function missingTailReview(base: SegmentBase, simulator: Mp005Simulator): Promise<SegmentReviewView> {
  setReviewScenarios(simulator, MISSING_TAIL, { durationMs: 2400 })
  const { review } = reviewedOf(await reviewSegment(base, 0), 'review')
  return review
}

function assertMissingTailCheck(review: SegmentReviewView): void {
  const check = checkOf(review)
  assert.ok((check.coverage as number) < 0.85)
  assert.ok((check.tail_coverage as number) < 0.7)
  assert.deepEqual(check.missed_words, ['公园散步'])
  assert.equal(check.recognized_text, MISSING_TAIL)
  assert.equal(check.assessment_version, 3)
  const reasons = reasonsOf(check)
  assert.ok(hasReason(reasons, '漏词'))
  assert.equal(hasReason(reasons, '静音'), false)
}

async function assertInvalidMissingWordOptions(base: SegmentBase): Promise<void> {
  assertJmError(
    await reviewSegment(base, 0, { ...REVIEW_BODY, noiseDb: -45 }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await reviewSegment(base, 0, { ...REVIEW_BODY, minDurationMs: 620 }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${segmentPath(base.group, base.project.id, base.task.id)}/0/confirm`, {}),
    base.group,
    400,
    'JM_REVIEW_CONFIRM_REQUIRED',
  )
}

async function assertConfirmedMissingTail(base: SegmentBase, versionId: string): Promise<void> {
  const confirmed = await confirmSegment(base, 0, versionId)
  const segment = segmentOf(confirmed)
  assert.equal(segment.state, 'confirmed')
  assert.equal(confirmed.ready, true)
  assert.equal(confirmed.taskStatus, 'complete')
  assert.ok(segment.check)
  const check = segment.check as Record<string, unknown>
  assert.deepEqual(check.missed_words, ['公园散步'])
  assert.equal(check.status, 'confirmed')
  assert.equal(typeof check.manual_confirmed_at, 'string')
  assert.ok(segment.latestReview)
  assert.equal(segment.latestReview.status, 'review')
  assert.ok(segment.confirmation)
  assert.equal(segment.confirmation.versionId, segment.activeVersionId)
  await assertTaskMirror(base, 0, 'complete')
  const gate = await gateSegment(base)
  assert.equal(gate.status, 200, gate.text)
  assert.deepEqual(gate.body, { status: 'ok', ready: true, blockers: [] })
}

export async function runMissingWordsScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-missing', {
    segments: [{ text: LINE }],
  })
  const uploaded = await uploadSegment(base, 0, wavBytes(180, 2.4))
  assert.equal(uploaded.response.status, 201)
  const uploadedState = uploadStateOf(uploaded)
  assert.equal(uploadedState.ready, false)
  assert.equal(segmentOf(uploadedState).state, 'unreviewed')
  assertJmError(await gateSegment(base), base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  const review = await missingTailReview(base, simulator)
  assertMissingTailCheck(review)
  const afterReview = await readSegmentState(base)
  assert.equal(segmentOf(afterReview).state, 'review')
  assert.equal(afterReview.ready, false)
  assert.equal(afterReview.taskStatus, 'review')
  assertJmError(await gateSegment(base), base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  await assertTaskMirror(base, 0, 'review')
  await assertInvalidMissingWordOptions(base)
  await assertConfirmedMissingTail(base, review.versionId)
  assertSpeechRequests(simulator)
  assert.equal(simulator.requests.filter((entry) => entry.path === '/v1/speech/analyses').length, 1)
  const task = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(task.spent, 0)
  resetReviewScenarios(simulator)
}

export async function runSilenceAndBoundaryScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-silence', {
    segments: [{ text: LINE }],
  })
  await uploadSegment(base, 0, wavBytes(180, 3.6))
  setReviewScenarios(simulator, LINE, {
    durationMs: 3600,
    silenceIntervals: [{ beginMs: 1000, endMs: 2600 }],
  })
  const { review } = reviewedOf(await reviewSegment(base, 0), 'review')
  const check = checkOf(review)
  assert.equal(check.coverage, 1)
  assert.equal(check.tail_coverage, 1)
  assert.deepEqual(check.missed_words, [])
  assert.deepEqual(check.silences, [[1, 2.6]])
  assert.deepEqual(check.reasons, ['发现超过1.5秒的静音，需检查是否停顿过长'])
  assert.equal(check.duration, 3.6)
  assertJmError(await gateSegment(base), base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')

  const edge = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-edge', {
    segments: [{ text: LINE }],
  })
  await uploadSegment(edge, 0, wavBytes(180, 3.6))
  setReviewScenarios(simulator, LINE, {
    durationMs: 3600,
    silenceIntervals: [{ beginMs: 1000, endMs: 2490 }],
  })
  const passed = reviewedOf(await reviewSegment(edge, 0), 'passed')
  assert.equal(passed.review.status, 'passed')
  assert.deepEqual(checkOf(passed.review).silences, [])
  assert.equal(passed.review.check?.status, 'passed')
  assert.equal((await gateSegment(edge)).status, 200)
  await uploadSegment(edge, 0, wavBytes(200, 3.6))
  setReviewScenarios(simulator, LINE, {
    durationMs: 3600,
    silenceIntervals: [{ beginMs: 1000, endMs: 2500 }],
  })
  const boundary = reviewedOf(await reviewSegment(edge, 0), 'review')
  assert.deepEqual(checkOf(boundary.review).silences, [[1, 2.5]])
  assert.deepEqual(checkOf(boundary.review).reasons, ['发现超过1.5秒的静音，需检查是否停顿过长'])
  assertJmError(await gateSegment(edge), edge.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  resetReviewScenarios(simulator)
}

export async function runOpenCcAndOpeningScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-opencc', {
    segments: [{ text: TRADITIONAL_LINE }],
  })
  await uploadSegment(base, 0, wavBytes(180, 2.4))
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const { review } = reviewedOf(await reviewSegment(base, 0), 'passed')
  const check = checkOf(review)
  assert.equal(check.coverage, 1)
  assert.equal(check.tail_coverage, 1)
  assert.deepEqual(check.missed_words, [])
  assert.equal(check.normalized_text, '今天天气很好我们一起去公园散步')
  assert.equal(check.status, 'passed')
  assert.equal((await gateSegment(base)).status, 200)

  const opening = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-opening', {
    segments: [{ text: LINE, prompt: '【先动作后讲话】开头0—3秒，人物走入画面' }],
  })
  await uploadSegment(opening, 0, wavBytes(180, 3.6))
  setReviewScenarios(simulator, LINE, {
    durationMs: 3600,
    silenceIntervals: [{ beginMs: 500, endMs: 3500 }],
  })
  const opened = reviewedOf(await reviewSegment(opening, 0), 'passed')
  assert.equal(checkOf(opened.review).opening_activity_seconds, 3)
  assert.deepEqual(checkOf(opened.review).silences, [])
  resetReviewScenarios(simulator)
}
