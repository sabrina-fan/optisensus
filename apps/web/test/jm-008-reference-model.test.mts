import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseReferenceMutationEnvelope,
  parseReferenceReconfirmEnvelope,
  parseReferenceStateEnvelope,
  parseWardrobeExtractionEnvelope,
} from '../lib/jm-reference-parse.ts'
import {
  REFERENCE_ROLE_LABELS,
  appearanceCopyNotice,
  emptyReferenceCropDraft,
  emptyReferenceTrimDraft,
  formatSegmentNumbers,
  parseReferenceCropDraft,
  parseReferenceTrimDraft,
  referenceAcceptAttribute,
  referenceMutationNotice,
  referenceReconfirmNotice,
  referenceReconfirmPendingText,
  referenceRemoveNotice,
  referenceResultSummary,
  wardrobeNotice,
  wardrobeStaleText,
  wardrobeStatusLabel,
} from '../lib/jm-reference-form.ts'
import {
  deepFreeze,
  extractionFixture,
  mutationFixture,
  stateFixture,
  wardrobeFixture,
} from './support/jm-008-reference-model-fixtures.mts'
import {
  assertParsedReferenceState,
  assertReferenceUploadParses,
  assertReferenceUploadRejects,
  assertRejectsInvalidNestedState,
  assertRejectsInvalidStateBase,
  assertRejectsInvalidWardrobeAndCopyState,
} from './support/jm-008-reference-model-parse-checks.mts'
import {
  assertAppearanceCopyRequestErrors,
  assertAppearanceCopyRequestSuccess,
  assertBoundAndReplacedHistoryLabels,
  assertOutfitLabels,
  assertReferenceStatusLabels,
  assertRemovedAndCopiedHistoryLabels,
} from './support/jm-008-reference-model-form-checks.mts'

test('参考状态解析：严格构造并剥离内部持有者与用户字段', () => {
  const parsed = parseReferenceStateEnvelope(deepFreeze(stateFixture()))
  assert.ok(parsed)
  assertParsedReferenceState(parsed)
  assert.equal(parseReferenceStateEnvelope(stateFixture({ locked: true }))?.locked, true)
  assert.equal(parseReferenceStateEnvelope(stateFixture({ locked: false }))?.locked, false)
  assert.equal(parseReferenceStateEnvelope(stateFixture({ locked: 'false' })), undefined)
})

test('参考状态解析拒绝缺字段、非法枚举与非法嵌套结构', () => {
  assertRejectsInvalidStateBase()
  assertRejectsInvalidNestedState()
  assertRejectsInvalidWardrobeAndCopyState()
})

test('参考变更结果解析：顶层任务版本与状态一致，分段索引只接受非负整数', () => {
  const parsed = parseReferenceMutationEnvelope(deepFreeze(mutationFixture()))
  assert.ok(parsed)
  assert.equal(parsed.changed, true)
  assert.equal(parsed.replaced, false)
  assert.equal(parsed.taskVersion, 12)
  assert.deepEqual(parsed.staleSegmentIndexes, [])
  assert.deepEqual(parsed.blockedSegmentIndexes, [])
  assert.deepEqual(parsed.unchangedSegmentIndexes, [0, 1, 2])
  assert.equal(parsed.reference.role, 'product')
  assert.equal(parsed.state.taskId, 'jmt_1')
  assert.equal(parsed.state.taskVersion, 12)
  assert.equal(parsed.state.firstSegmentWardrobe.enabled, true)

  const unchanged = parseReferenceMutationEnvelope(
    deepFreeze(
      mutationFixture({
        changed: false,
        task_version: 11,
        pending_reconfirm_segment_indexes: [],
        unchanged_segment_indexes: [],
      }),
    ),
  )
  assert.ok(unchanged)
  assert.equal(unchanged.changed, false)
  assert.equal(unchanged.state.taskVersion, 11)

  assert.equal(parseReferenceMutationEnvelope(mutationFixture({ changed: 'yes' })), undefined)
  assert.equal(parseReferenceMutationEnvelope(mutationFixture({ stale_segment_indexes: [-1] })), undefined)
  assert.equal(parseReferenceMutationEnvelope(mutationFixture({ stale_segment_indexes: [1.5] })), undefined)
  assert.equal(parseReferenceMutationEnvelope(mutationFixture({ reference: null })), undefined)
  assert.equal(parseReferenceMutationEnvelope(mutationFixture({ task_version: 0 })), undefined)
  assert.equal(parseReferenceMutationEnvelope(mutationFixture({ first_segment_wardrobe: null })), undefined)
})

test('参考重新确认解析：更新当前参考状态并保留待确认分段', () => {
  const state = stateFixture({ task_version: 12, pending_reconfirm_segment_indexes: [1] })
  const parsed = parseReferenceReconfirmEnvelope(
    deepFreeze({
      ...state,
      changed: true,
      task_version: 12,
      confirmed_segment_indexes: [1],
      unchanged_segment_indexes: [0, 2],
    }),
  )
  assert.ok(parsed)
  assert.equal(parsed.changed, true)
  assert.equal(parsed.taskVersion, 12)
  assert.deepEqual(parsed.confirmedSegmentIndexes, [1])
  assert.deepEqual(parsed.unchangedSegmentIndexes, [0, 2])
  assert.deepEqual(parsed.state.pendingReconfirmSegmentIndexes, [1])
  const unchanged = parseReferenceReconfirmEnvelope(
    deepFreeze({
      ...state,
      changed: false,
      pending_reconfirm_segment_indexes: [],
      confirmed_segment_indexes: [],
      unchanged_segment_indexes: [],
    }),
  )
  assert.ok(unchanged)
  assert.equal(unchanged.changed, false)
  assert.deepEqual(unchanged.confirmedSegmentIndexes, [])

  const invalid = [
    { changed: 'yes' },
    { confirmed_segment_indexes: [-1] },
    { unchanged_segment_indexes: [1.5] },
    { task_version: 0 },
    { pending_reconfirm_segment_indexes: null },
    { first_segment_wardrobe: null },
  ]
  for (const override of invalid) {
    assert.equal(
      parseReferenceReconfirmEnvelope(
        deepFreeze({
          ...state,
          changed: true,
          task_version: 12,
          confirmed_segment_indexes: [1],
          unchanged_segment_indexes: [0, 2],
          ...override,
        }),
      ),
      undefined,
      `拒绝非法重新确认响应：${JSON.stringify(override)}`,
    )
  }
})

test('参考重新确认展示文案覆盖待确认与完成状态', () => {
  assert.equal(referenceReconfirmPendingText([]), '所有未冻结分段均已确认当前参考')
  assert.equal(referenceReconfirmPendingText([1, 2]), '待重新确认分段：第 2、3 段')
  assert.equal(
    referenceReconfirmNotice({ changed: true, taskVersion: 12, confirmedSegmentIndexes: [1, 2] }),
    '已重新确认受影响分段：第 2、3 段（v12）',
  )
  assert.equal(
    referenceReconfirmNotice({ changed: false, taskVersion: 12, confirmedSegmentIndexes: [] }),
    '参考确认无需更新（v12）',
  )
})

test('参考上传会话解析：保留分片参数与上传授权', () => {
  assertReferenceUploadParses()
  assertReferenceUploadRejects()
})

test('首段上衣提取结果解析：缓存命中、提取记录与受影响分段', () => {
  const payload = {
    status: 'ok',
    task_id: 'jmt_1',
    task_version: 13,
    cache_hit: false,
    extraction: extractionFixture(),
    first_segment_wardrobe: wardrobeFixture(),
    used_segment_indexes: [1],
    frozen_affected_indexes: [],
    stale_segment_indexes: [],
    unchanged_segment_indexes: [0, 2],
  }
  const parsed = parseWardrobeExtractionEnvelope(deepFreeze(payload))
  assert.ok(parsed)
  assert.equal(parsed.taskId, 'jmt_1')
  assert.equal(parsed.taskVersion, 13)
  assert.equal(parsed.cacheHit, false)
  assert.equal(parsed.extraction.id, 'jmwe_1')
  assert.equal(parsed.extraction.quality.outputWidth, 400)
  assert.equal(parsed.firstSegmentWardrobe.ready, true)
  assert.deepEqual(parsed.usedSegmentIndexes, [1])
  assert.deepEqual(parsed.frozenAffectedIndexes, [])
  assert.deepEqual(parsed.staleSegmentIndexes, [])
  assert.deepEqual(parsed.unchangedSegmentIndexes, [0, 2])

  const hit = parseWardrobeExtractionEnvelope(
    deepFreeze({ ...payload, cache_hit: true, stale_segment_indexes: [1], frozen_affected_indexes: [1] }),
  )
  assert.ok(hit)
  assert.equal(hit.cacheHit, true)
  assert.deepEqual(hit.staleSegmentIndexes, [1])
  assert.deepEqual(hit.frozenAffectedIndexes, [1])

  assert.equal(parseWardrobeExtractionEnvelope({ ...payload, cache_hit: 'no' }), undefined)
  assert.equal(parseWardrobeExtractionEnvelope({ ...payload, extraction: null }), undefined)
  assert.equal(parseWardrobeExtractionEnvelope({ ...payload, used_segment_indexes: '1' }), undefined)
  assert.equal(parseWardrobeExtractionEnvelope({ ...payload, first_segment_wardrobe: {} }), undefined)
})

test('裁切区域草稿：全空表示全图，部分输入或非法数值给出明确错误', () => {
  assert.deepEqual(emptyReferenceCropDraft(), { x: '', y: '', width: '', height: '' })
  assert.deepEqual(parseReferenceCropDraft(emptyReferenceCropDraft()), { ok: true, value: null })
  assert.deepEqual(parseReferenceCropDraft({ x: ' 0 ', y: '0', width: '400', height: '300' }), {
    ok: true,
    value: { x: 0, y: 0, width: 400, height: 300 },
  })
  assert.deepEqual(parseReferenceCropDraft({ x: '72', y: '160', width: '500', height: '700' }), {
    ok: true,
    value: { x: 72, y: 160, width: 500, height: 700 },
  })
  for (const draft of [
    { x: '10', y: '', width: '400', height: '300' },
    { x: '-1', y: '0', width: '400', height: '300' },
    { x: '0', y: '0', width: '0', height: '300' },
    { x: '0', y: '0', width: '400', height: '0' },
    { x: '1.5', y: '0', width: '400', height: '300' },
    { x: 'abc', y: '0', width: '400', height: '300' },
  ]) {
    const parsed = parseReferenceCropDraft(draft)
    assert.equal(parsed.ok, false, `应拒绝 ${JSON.stringify(draft)}`)
    if (!parsed.ok) assert.match(parsed.message, /裁切区域/u)
  }
})

test('裁短草稿：全空表示原始时长，缺时长、负起点与非数值给出明确错误', () => {
  assert.deepEqual(emptyReferenceTrimDraft(), { start: '', duration: '' })
  assert.deepEqual(parseReferenceTrimDraft(emptyReferenceTrimDraft()), { ok: true, value: null })
  assert.deepEqual(parseReferenceTrimDraft({ start: '', duration: '2' }), {
    ok: true,
    value: { start: 0, duration: 2 },
  })
  assert.deepEqual(parseReferenceTrimDraft({ start: '1', duration: '2' }), {
    ok: true,
    value: { start: 1, duration: 2 },
  })
  assert.deepEqual(parseReferenceTrimDraft({ start: '0.5', duration: '1.5' }), {
    ok: true,
    value: { start: 0.5, duration: 1.5 },
  })
  for (const draft of [
    { start: '1', duration: '' },
    { start: '0', duration: '0' },
    { start: '-1', duration: '2' },
    { start: '1', duration: '-2' },
    { start: 'x', duration: '2' },
    { start: '1', duration: 'y' },
  ]) {
    const parsed = parseReferenceTrimDraft(draft)
    assert.equal(parsed.ok, false, `应拒绝 ${JSON.stringify(draft)}`)
    if (!parsed.ok) assert.match(parsed.message, /裁短/u)
  }
})

test('复制换装请求：名称、分段编号、服装模式与自定义描述校验', () => {
  assertAppearanceCopyRequestSuccess()
  assertAppearanceCopyRequestErrors()
})

test('分段编号与状态文案：与接口返回格式一致', () => {
  assert.equal(formatSegmentNumbers([]), '无')
  assert.equal(formatSegmentNumbers([1]), '第 2 段')
  assert.equal(formatSegmentNumbers([1, 2]), '第 2、3 段')

  assert.deepEqual(REFERENCE_ROLE_LABELS, { person: '人物', product: '产品', wardrobe: '服装' })
  assert.equal(referenceAcceptAttribute('person'), 'video/mp4')
  assert.equal(referenceAcceptAttribute('wardrobe'), 'image/png,image/jpeg')
  assert.equal(referenceAcceptAttribute('product'), 'image/png,image/jpeg,video/mp4')

  assertReferenceStatusLabels()
})

test('参考变更与移除提示：未变化、绑定、替换与分段影响摘要', () => {
  assert.equal(
    referenceMutationNotice('person', { changed: false, replaced: false, taskVersion: 7 }),
    '人物参考未发生变化（v7）',
  )
  assert.equal(
    referenceMutationNotice('person', { changed: true, replaced: false, taskVersion: 7 }),
    '已绑定人物参考（v7）',
  )
  assert.equal(
    referenceMutationNotice('product', { changed: true, replaced: true, taskVersion: 8 }),
    '已替换产品参考（v8）',
  )
  assert.equal(referenceRemoveNotice('wardrobe', 9), '已移除服装参考（v9）')

  assert.equal(
    referenceResultSummary({ changed: false, staleSegmentIndexes: [], unchangedSegmentIndexes: [] }),
    '未发生变化',
  )
  assert.equal(
    referenceResultSummary({ changed: true, staleSegmentIndexes: [1, 2], unchangedSegmentIndexes: [0] }),
    '受影响分段：第 2、3 段；未受影响分段：第 1 段',
  )
})

test('首段上衣状态：未绑定、待提取、首段更换、待重算与就绪', () => {
  const base = wardrobeFixture()
  assert.equal(
    wardrobeStatusLabel({ ...base, enabled: false, source: null, extraction: null, usages: [] }),
    '未绑定首段视频',
  )
  assert.equal(
    wardrobeStaleText({ ...base, enabled: false, source: null, extraction: null, usages: [] }),
    null,
  )

  const pending = { ...base, ready: false, stale: false, stale_reason: null, extraction: null }
  assert.equal(wardrobeStatusLabel(pending), '待提取首段上衣')
  assert.equal(wardrobeStaleText(pending), null)

  const sourceChanged = {
    ...base,
    ready: false,
    stale: true,
    stale_reason: 'first_segment_changed',
    extraction: null,
  }
  assert.equal(wardrobeStatusLabel(sourceChanged), '首段视频已更换，待重新提取')
  assert.equal(wardrobeStaleText(sourceChanged), '首段视频已更换，待重新提取')

  const staleUsage = {
    ...base.usages[0]!,
    stale: true,
    stale_reason: 'first_segment_changed',
  }
  const stale = {
    ...base,
    ready: true,
    stale: true,
    stale_reason: 'first_segment_changed',
    usages: [staleUsage],
  }
  assert.equal(wardrobeStatusLabel(stale), '需重算受影响分段')
  assert.equal(wardrobeStaleText(stale), '需重算受影响分段：第 2 段')

  assert.equal(wardrobeStatusLabel(base), '已就绪')
  assert.equal(wardrobeStaleText(base), null)

  assert.equal(wardrobeNotice({ cacheHit: false, taskVersion: 11 }), '已提取首段上衣参考（v11）')
  assert.equal(wardrobeNotice({ cacheHit: true, taskVersion: 11 }), '已命中首段上衣参考缓存（v11）')
  assert.equal(appearanceCopyNotice({ version: 1 }), '已复制换装任务（v1）')
})

test('服装与历史文案：同服装复用说明、复制关系与提示词历史', () => {
  assertOutfitLabels()
  assertBoundAndReplacedHistoryLabels()
  assertRemovedAndCopiedHistoryLabels()
})
