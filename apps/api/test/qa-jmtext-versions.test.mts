import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { databaseAdminUrl } from '@optisensus/database'
import { interleaveJmTaskWrite } from '../../../infrastructure/database/support/jm-write-concurrency-probe.mts'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { narrationBase, submitCurrent } from './support/jm-010-generation-api-checks.mts'
import {
  currentTask,
  generationResponseOf,
  overridePrompt,
  segmentBaseOf,
  type GenerationBase,
} from './support/jm-010-generation-fixtures.mts'
import {
  mutateGenerationRecord,
  readGenerationRecord,
  previewOf,
  previewRemake,
  remakeGeneration,
} from './support/jm-011-recovery-fixtures.mts'
import {
  readSegmentState,
  reviewSegment,
  resetReviewScenarios,
  setReviewScenarios,
  restoreSegment,
  uploadSegment,
  wavBytes,
} from './support/jm-013-segment-review-fixtures.mts'
import { deleteTask, restoreTask, trashEntryOf } from './support/jm-016-recycle-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { assertJmError } from './support/jm-http-flow.mts'

import { appendGenerationRecord, storedGenerationState } from '../src/jm/generation-types.ts'
import { checkOf, reviewedOf } from './support/jm-013-segment-review-core.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'JM-012 历史版本',
    media: true,
    models: true,
  })
})
after(async () => {
  await env?.stop()
})

const three = '【先动作后讲话】开头0—3秒，人物走入画面。\n甲  乙😀'
const four = '【先动作后讲话】开头0—4秒，合成镜头。'

// Original first-round fixture and UTF-8 digests from jm-006-original-round.test.mts.
async function versionBase(label: string) {
  return narrationBase(env, label, {
    segments: [
      { text: '欢迎。欢迎。', duration: 8 },
      { text: '好。', duration: 8 },
    ],
  })
}

function assertAutomatic(base: GenerationBase, prompt: unknown) {
  assert.ok(typeof prompt === 'string')
  const afternoon =
    createHash('sha256')
      .update(base.task.id + 'r1')
      .digest()[3]! %
      2 ===
    1
  assert.equal(
    createHash('sha256').update(prompt).digest('hex'),
    afternoon
      ? '8f11075d25e6967b32be83063a4032499589ddeb00c6e0446dee2fa7adf42775'
      : '132c6d81d30aa245be7f9afba0420371099ac5659a465122227b054f43f7d830',
  )
}

async function remake(base: GenerationBase, text: string, idempotencyKey: string) {
  await overridePrompt(base, 1, text)
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.plan?.prompt, text)
  return remakeGeneration(base, {
    segmentIndex: 1,
    previewSignature: preview.previewSignature,
    idempotencyKey,
  })
}

async function selectVersion(
  base: GenerationBase,
  id: string,
  seconds: number,
  prompt: string | null,
  edit: string | undefined,
) {
  const state = await restoreSegment(segmentBaseOf(base), 0, id)
  assert.equal(state.segments[0]!.activeVersionId, id)
  assert.equal(state.segments[0]!.openingActivitySeconds, seconds)
  const segment = (await currentTask(base)).segments[0]!
  if (prompt === null) assertAutomatic(base, segment.prompt)
  else assert.equal(segment.prompt, prompt)
  assert.equal(segment.prompt_override, edit)
}

test('JM-012 切回自动片保留手改，失败不切版，回收再恢复后仍按历史版本读片头', async () => {
  const base = await versionBase('qa-restore-auto')
  const first = generationResponseOf(await submitCurrent(base, 1, 'qa-auto')).attempt!
  const next = generationResponseOf(await remake(base, three, 'qa-three')).attempt!
  await selectVersion(base, first.versionId!, 0, null, three)
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_REJECTED')
  assertJmError(await remake(base, four, 'qa-fail'), base.group, 502, 'MODEL_PROVIDER_REJECTED')
  const args = [base.ctx, base.group, base.project.id, base.task.id] as const
  const deleted = trashEntryOf(await deleteTask(...args, { confirmed: true }))
  assert.equal((await restoreTask(...args, { expectedVersion: deleted.version })).status, 200)
  const active = (await readSegmentState(segmentBaseOf(base))).segments[0]!
  assert.equal(active.activeVersionId, first.versionId)
  assert.equal(active.openingActivitySeconds, 0)
  assert.equal(active.versions.length, 2)
  assertAutomatic(base, (await currentTask(base)).segments[0]!.prompt)
  await selectVersion(base, next.versionId!, 3, three, four)
  await overridePrompt(base, 1, '')
  await selectVersion(base, first.versionId!, 0, null, undefined)
  await selectVersion(base, next.versionId!, 3, three, undefined)
  assertAutomatic(base, previewOf(await previewRemake(base, 1)).plan?.prompt)
})

test('JM-012 同名上传片按各自导入时实拍提示恢复，不借后来的重做或待用手改', async (t) => {
  const base = await versionBase('qa-restore-upload')
  const first = generationResponseOf(await submitCurrent(base, 1, 'qa-upload-first')).attempt!
  const upload = async (hz: number) =>
    (await uploadSegment(segmentBaseOf(base), 0, wavBytes(hz, 3.6))).state!.segments[0]!.activeVersionId!
  const a = await upload(180)
  const next = generationResponseOf(await remake(base, three, 'qa-upload-three')).attempt!
  await overridePrompt(base, 1, four)
  const b = await upload(200)
  generationResponseOf(await remake(base, four, 'qa-upload-four'))
  for (const [operation, model] of [
    ['speech.transcribe', 'synthetic-speech-v1'],
    ['speech.analyze', 'synthetic-speech-analysis-v1'],
  ] as const) {
    await configureTestModelBudget(env.base, base.group.account, {
      entitlementId: openingIdFor(base.group.namespace),
      workspaceId: base.group.workspaceId,
      workbench: 'jm',
      model,
      operation,
      taskKind: 'speech',
    })
  }
  const clips = segmentBaseOf(base)
  const line = (await readSegmentState(clips)).segments[0]!.text
  t.after(() => resetReviewScenarios(base.models))
  setReviewScenarios(base.models, line, {
    durationMs: 3600,
    silenceIntervals: [{ beginMs: 500, endMs: 3500 }],
  })
  await selectVersion(base, a, 0, null, four)
  const original = reviewedOf(await reviewSegment(clips, 0)).review
  assert.deepEqual(checkOf(original).silences, [[0.5, 3.5]])
  await selectVersion(base, b, 3, three, four)
  const later = reviewedOf(await reviewSegment(clips, 0), 'passed').review
  assert.equal(checkOf(later).opening_activity_seconds, 3)
  assert.deepEqual(checkOf(later).silences, [])
  await selectVersion(base, a, 0, null, four)
  assert.equal((await readSegmentState(clips)).segments[0]!.latestReview?.reviewId, original.reviewId)
  await selectVersion(base, first.versionId!, 0, null, four)
  await selectVersion(base, next.versionId!, 3, three, four)
})

test('JM-012 旧片没有匹配生成依据，不从其他版本借实拍提示，也不清除待用手改', async () => {
  const base = await versionBase('qa-restore-unknown')
  const first = generationResponseOf(await submitCurrent(base, 1, 'qa-missing-first')).attempt!
  const next = generationResponseOf(await remake(base, three, 'qa-missing-three')).attempt!
  await mutateGenerationRecord(env, base.task.id, first.attemptId, (r) => ({ ...r, versionId: null }))
  await restoreSegment(segmentBaseOf(base), 0, first.versionId!)
  const segment = (await currentTask(base)).segments[0]!
  assert.equal(segment.prompt, undefined)
  assert.equal(segment.prompt_override, three)
  const clips = segmentBaseOf(base)
  const upload = await uploadSegment(clips, 0, wavBytes(180, 2.4))
  const unknown = upload.state!.segments[0]!.activeVersionId!
  await selectVersion(base, next.versionId!, 3, three, three)
  await restoreSegment(clips, 0, unknown)
  const restored = (await currentTask(base)).segments[0]!
  assert.equal(restored.prompt, undefined)
  assert.equal(restored.prompt_override, three)
})

test('JM-012 生成尝试滚出200条后，序列化回读保留原片提示，不收录失败记录', async () => {
  const base = await versionBase('qa-restore-rotation')
  const first = generationResponseOf(await submitCurrent(base, 1, 'qa-rotation-first')).attempt!
  const raw = await readGenerationRecord(env, base.task.id, first.attemptId)
  const source = storedGenerationState({ records: [raw], stoppedAt: null, stopReason: null })!
  const firstRecord = source.records[0]!
  let state = source
  for (let i = 0; i < 201; i++) {
    state = appendGenerationRecord(state, {
      ...firstRecord,
      attemptId: 'failed-' + i,
      status: 'failed',
      prompt: four,
      versionId: null,
    })
  }
  const saved = storedGenerationState(JSON.parse(JSON.stringify(state)))!
  assert.equal(saved.records.length, 200)
  assert.deepEqual(Object.keys(saved.versionPrompts!), [first.versionId])
  assertAutomatic(base, saved.versionPrompts![first.versionId!])
})

test('JM-012 切版并发保存手稿时，片头跟随目标版本，编辑区保留最新手稿', async () => {
  const base = await versionBase('qa-restore-live-edit')
  await submitCurrent(base, 1, 'qa-live-first')
  const target = generationResponseOf(await remake(base, three, 'qa-live-three')).attempt!
  generationResponseOf(await remake(base, four, 'qa-live-four'))
  const clips = segmentBaseOf(base)
  const current = await currentTask(base)
  const edit = '【先动作后讲话】开头0—4秒，刚保存的手稿。'
  const { result } = await interleaveJmTaskWrite(
    databaseAdminUrl(env.container.adminUrl, env.space.database),
    {
      taskId: current.id,
      segments: current.segments.map((row, index) =>
        index ? row : { ...row, prompt: edit, prompt_override: edit, manual: true },
      ),
    },
    () => restoreSegment(clips, 0, target.versionId!),
  )
  assert.equal(result.segments[0]!.activeVersionId, target.versionId)
  assert.equal(result.segments[0]!.openingActivitySeconds, 3)
  assert.equal((await readSegmentState(clips)).segments[0]!.openingActivitySeconds, 3)
  const segment = (await currentTask(base)).segments[0]!
  assert.equal(segment.prompt, edit)
  assert.equal(segment.prompt_override, edit)
})
