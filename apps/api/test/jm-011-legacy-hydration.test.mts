import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { JmGenerationRecord } from '../src/jm/generation-types.ts'
import type { JmTaskRecord } from '../src/jm/types.ts'

const { hydrateLegacyGenerationTask } = (await import(
  new URL('../dist/jm/generation-hydration.js', import.meta.url).href
)) as typeof import('../src/jm/generation-hydration.ts')
const { storedGenerationState } = (await import(
  new URL('../dist/jm/generation-types.js', import.meta.url).href
)) as typeof import('../src/jm/generation-types.ts')
const { portraitHold } = (await import(
  new URL('../dist/jm/generation-portrait.js', import.meta.url).href
)) as typeof import('../src/jm/generation-portrait.ts')
const { PORTRAIT_VERSION } = (await import(
  new URL('../dist/jm/reference-media-video.js', import.meta.url).href
)) as typeof import('../src/jm/reference-media-video.ts')

test('旧迁移快照仅在边界补齐缺失预算与参考列表，不修改原始数据', () => {
  const record = { attemptId: 'attempt-legacy' } as JmGenerationRecord
  const state = { stoppedAt: null, stopReason: null, records: [record] }
  const task = {
    id: 'task-legacy',
    generationState: state,
  } as unknown as JmTaskRecord
  const hydrated = hydrateLegacyGenerationTask(task)
  assert.deepEqual(hydrated.budgetRequests, [])
  assert.deepEqual(hydrated.generationState?.records[0]?.references, [])
  assert.equal('budgetRequests' in task, false)
  assert.equal('references' in record, false)
  assert.notEqual(hydrated.generationState?.records[0], record)
  assert.equal(
    hydrateLegacyGenerationTask({ id: 'task-without-generation' } as unknown as JmTaskRecord).generationState,
    null,
  )
})

test('水合保留合法列表并拒绝错误类型，不把损坏值当成空列表', () => {
  const record = {
    attemptId: 'attempt-valid',
    references: [],
  } as unknown as JmGenerationRecord
  const task = {
    budgetRequests: [],
    generationState: { stoppedAt: null, stopReason: null, records: [record] },
  } as unknown as JmTaskRecord
  const hydrated = hydrateLegacyGenerationTask(task)
  assert.deepEqual(hydrated.budgetRequests, [])
  assert.deepEqual(hydrated.generationState?.records[0]?.references, [])
  assert.throws(
    () => hydrateLegacyGenerationTask({ ...task, budgetRequests: {} } as unknown as JmTaskRecord),
    /JM 预算预留记录损坏/u,
  )
  assert.throws(
    () =>
      hydrateLegacyGenerationTask({
        ...task,
        generationState: { ...task.generationState!, records: [{ references: 'broken' }] },
      } as unknown as JmTaskRecord),
    /JM 生成参考记录损坏/u,
  )
})

test('旧记录缺参考时没有人物持有，存在人物取景记录时仍返回原尝试的持有', () => {
  assert.equal(portraitHold({ attemptId: 'attempt-legacy' }), null)
  assert.equal(portraitHold({ attemptId: 'attempt-empty', references: [] }), null)
  const portrait = {
    role: 'reference',
    label: 'person',
    platformVersionId: 'version-portrait',
    digest: 'a'.repeat(64),
    mediaType: 'video/mp4',
    sourceVersionId: 'version-source',
    cropVersion: PORTRAIT_VERSION,
  } as const
  assert.deepEqual(portraitHold({ attemptId: 'attempt-current', references: [portrait] }), {
    id: 'jmpr_attempt-current',
    holderId: 'jm-portrait:attempt-current',
    platformVersionId: 'version-portrait',
  })
  assert.throws(
    () => portraitHold({ attemptId: 'attempt-broken', references: 'broken' as unknown as [] }),
    /JM 生成参考记录损坏/u,
  )
})

test('正式读取水合旧生成记录缺少的参考列表，同时拒绝损坏类型', () => {
  const record = {
    attemptId: 'attempt-production-legacy',
    segmentIndex: 1,
    position: 0,
    mode: 'generate',
    idempotencyKey: 'submit-once',
    requestDigest: 'a'.repeat(64),
    status: 'running',
    profileKey: 'video-test',
    configVersion: 1,
    modelId: 'seedance-test',
    resolution: '720p',
    aspectRatio: '9:16',
    durationSec: 5,
    prompt: '合成口播',
    parameters: {},
    modelIdempotencyKey: 'model-once',
    budgetRequestKey: 'budget-once',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  }
  const state = storedGenerationState({ stoppedAt: null, stopReason: null, records: [record] })
  assert.deepEqual(state?.records[0]?.references, [])
  assert.equal('references' in record, false)
  assert.throws(
    () =>
      storedGenerationState({
        stoppedAt: null,
        stopReason: null,
        records: [{ ...record, references: 'broken' }],
      }),
    /JM 生成记录损坏/u,
  )
})
