import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  LINE,
  confirmSegment,
  ctxRequest,
  putSegmentParts,
  readSegmentState,
  resetReviewScenarios,
  restoreSegment,
  reviewSegment,
  segmentPath,
  setReviewScenarios,
  setupSegmentBase,
  sha256Hex,
  startSegmentUpload,
  uploadSegment,
  wavBytes,
  type SegmentBase,
} from './support/jm-013-segment-review-fixtures.mts'
import { reviewedOf, segmentOf } from './support/jm-013-segment-review-core.mts'
import { interleaveJmTaskWrite } from '../../../infrastructure/database/support/jm-write-concurrency-probe.mts'
import {
  assertConcurrencySegmentsPreserved,
  concurrencySegments,
  segmentAt,
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'

let harness: JmConcurrencyHarness
let adminUrl: string

before(async () => {
  harness = await startJmConcurrencyHarness('即梦并发分段回写 API')
  adminUrl = harness.adminUrl
})

after(async () => {
  await harness?.env.stop()
})

async function setupEditableSegments(id: string) {
  const sim = harness.simulator()
  resetReviewScenarios(sim)
  const base = await setupSegmentBase(harness.context(), harness.env.platform, sim, id, {
    segments: [
      { text: LINE, prompt: '原提示一' },
      { text: '第二段原文', prompt: '原提示二' },
    ],
  })
  return { base, sim }
}

async function assertReviewedTask(base: SegmentBase, taskVersion: number, status: 'passed' | 'confirmed') {
  const task = await harness.taskSnapshot(base)
  assert.equal(task.version, taskVersion + 1)
  const target = segmentAt(task, 0)
  assert.equal(target.status, 'complete')
  const check = target.speech_check as Record<string, unknown> | undefined
  assert.ok(check)
  assert.equal(check.status, status)
  assertConcurrencySegmentsPreserved(task)
}

function completeUploadPath(base: SegmentBase, uploadId: string): string {
  return `${segmentPath(base.group, base.project.id, base.task.id)}/0/uploads/${uploadId}/complete`
}

test('片段上传完成与任务手改交错时保留其他段落、提示词和时长并可继续手改', async () => {
  const { base, sim } = await setupEditableSegments('jm-write-upload')
  try {
    const bytes = wavBytes(180, 2.4)
    const upload = await startSegmentUpload(base, 0, bytes, '并发上传.mp4')
    await putSegmentParts(base, upload, bytes)
    const before = await harness.taskSnapshot(base)
    const { taskVersion, result: response } = await interleaveJmTaskWrite(
      adminUrl,
      { taskId: base.task.id, segments: concurrencySegments(before) },
      () =>
        ctxRequest(base, 'POST', completeUploadPath(base, upload.uploadId), {
          sha256: sha256Hex(bytes),
        }),
    )
    assert.equal(response.status, 201, `完成片段上传响应异常: ${response.text}`)
    assert.equal((response.body as { status?: string }).status, 'ok')
    const task = await harness.taskSnapshot(base)
    assert.equal(task.version, taskVersion + 1)
    const target = segmentAt(task, 0)
    assert.equal(target.file, '并发上传.mp4')
    assert.equal(target.status, 'complete')
    assertConcurrencySegmentsPreserved(task)
    setReviewScenarios(sim, LINE, { durationMs: 2400 })
    reviewedOf(await reviewSegment(base, 0), 'passed')
    const reviewed = await harness.taskSnapshot(base)
    assert.equal(reviewed.version, task.version + 1)
    const reviewedTarget = segmentAt(reviewed, 0)
    assert.equal(reviewedTarget.file, '并发上传.mp4')
    assertConcurrencySegmentsPreserved(reviewed)
  } finally {
    resetReviewScenarios(sim)
  }
})

test('片段复核完成与任务手改交错时保留其他段落、提示词和时长', async () => {
  const { base, sim } = await setupEditableSegments('jm-write-review')
  try {
    setReviewScenarios(sim, LINE, { durationMs: 2400 })
    await uploadSegment(base, 0, wavBytes(180, 2.4))
    const before = await harness.taskSnapshot(base)
    const { taskVersion, result: response } = await interleaveJmTaskWrite(
      adminUrl,
      { taskId: base.task.id, segments: concurrencySegments(before) },
      () => reviewSegment(base, 0),
    )
    reviewedOf(response, 'passed')
    await assertReviewedTask(base, taskVersion, 'passed')
  } finally {
    resetReviewScenarios(sim)
  }
})

test('片段确认与任务手改交错时保留其他段落、提示词和时长', async () => {
  const { base, sim } = await setupEditableSegments('jm-write-confirm')
  try {
    setReviewScenarios(sim, LINE, { durationMs: 2400 })
    await uploadSegment(base, 0, wavBytes(180, 2.4))
    const reviewed = reviewedOf(await reviewSegment(base, 0), 'passed')
    const before = await harness.taskSnapshot(base)
    const { taskVersion, result: state } = await interleaveJmTaskWrite(
      adminUrl,
      { taskId: base.task.id, segments: concurrencySegments(before) },
      () => confirmSegment(base, 0, reviewed.review.versionId),
    )
    const confirmed = segmentOf(state)
    assert.equal(confirmed.state, 'confirmed')
    assert.ok(confirmed.confirmation)
    await assertReviewedTask(base, taskVersion, 'confirmed')
  } finally {
    resetReviewScenarios(sim)
  }
})

test('片段恢复版本与任务手改交错时恢复目标版本并保留其他段落、提示词和时长', async () => {
  const { base, sim } = await setupEditableSegments('jm-write-restore')
  try {
    setReviewScenarios(sim, LINE, { durationMs: 2400 })
    const firstUpload = await uploadSegment(base, 0, wavBytes(180, 2.4), { fileName: '第一版.mp4' })
    const firstVersionId = segmentOf(firstUpload.state!).activeVersionId
    assert.ok(firstVersionId)
    reviewedOf(await reviewSegment(base, 0), 'passed')
    const confirmed = await confirmSegment(base, 0, firstVersionId)
    assert.equal(segmentOf(confirmed).state, 'confirmed')
    const secondUpload = await uploadSegment(base, 0, wavBytes(220, 2.4), {
      fileName: '第二版.mp4',
    })
    const secondVersionId = segmentOf(secondUpload.state!).activeVersionId
    assert.ok(secondVersionId)
    assert.notEqual(secondVersionId, firstVersionId)
    const before = await harness.taskSnapshot(base)
    const { taskVersion, result: restoredState } = await interleaveJmTaskWrite(
      adminUrl,
      { taskId: base.task.id, segments: concurrencySegments(before) },
      () => restoreSegment(base, 0, firstVersionId),
    )
    const restored = segmentOf(restoredState)
    assert.equal(restored.activeVersionId, firstVersionId)
    assert.equal(restored.versionNumber, 1)
    assert.equal(restored.state, 'confirmed')
    const task = await harness.taskSnapshot(base)
    assert.equal(task.version, taskVersion + 1)
    const target = segmentAt(task, 0)
    assert.equal(target.file, '第一版.mp4')
    assert.equal(target.status, 'complete')
    const check = target.speech_check as Record<string, unknown> | undefined
    assert.ok(check)
    assert.equal(check.status, 'confirmed')
    assertConcurrencySegmentsPreserved(task)
    const state = await readSegmentState(base)
    const current = segmentOf(state)
    assert.equal(current.activeVersionId, firstVersionId)
    const inactive = current.versions.find((version) => version.versionId === secondVersionId)
    assert.ok(inactive)
    assert.equal(inactive.isActive, false)
    assert.equal(segmentOf(state, 1).activeVersionId, null)
  } finally {
    resetReviewScenarios(sim)
  }
})
