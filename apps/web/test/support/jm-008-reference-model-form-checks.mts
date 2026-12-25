import assert from 'node:assert/strict'
import {
  appearanceRelationLabel,
  buildAppearanceCopyRequest,
  promptHistoryReasonLabel,
  referenceHistoryLabel,
  referenceStatusLabel,
  segmentOutfitLabel,
  segmentOutfitOf,
  wardrobeUsageText,
} from '../../lib/jm-reference-form.ts'
import type { ReferenceView } from '../../lib/jm-reference-types.ts'
import { AT, SHA_A, historyOf, viewOf } from './jm-008-reference-model-fixtures.mts'

export function assertAppearanceCopyRequestSuccess(): void {
  assert.deepEqual(
    buildAppearanceCopyRequest({
      name: '  换装副本  ',
      rows: [
        { segmentNumber: 3, mode: 'custom', custom: '  白色毛衣  ' },
        { segmentNumber: 2, mode: 'keep', custom: '' },
      ],
    }),
    {
      ok: true,
      value: {
        name: '换装副本',
        segmentOutfits: [{ index: 3, outfitMode: 'custom', outfitCustom: '白色毛衣' }],
      },
    },
  )
  assert.deepEqual(
    buildAppearanceCopyRequest({
      name: '   ',
      rows: [
        { segmentNumber: 2, mode: 'base', custom: '忽略' },
        { segmentNumber: 3, mode: 'pool', custom: '忽略' },
      ],
    }),
    {
      ok: true,
      value: {
        name: null,
        segmentOutfits: [
          { index: 2, outfitMode: 'base', outfitCustom: '' },
          { index: 3, outfitMode: 'pool', outfitCustom: '' },
        ],
      },
    },
  )
}

export function assertAppearanceCopyRequestErrors(): void {
  const cases: { input: Parameters<typeof buildAppearanceCopyRequest>[0]; message: RegExp }[] = [
    {
      input: { name: 'x'.repeat(81), rows: [] },
      message: /不超过 80 个字符/u,
    },
    {
      input: { name: '副本', rows: [{ segmentNumber: 1, mode: 'base', custom: '' }] },
      message: /仅可从第 2 段起调整服装/u,
    },
    {
      input: {
        name: '副本',
        rows: [
          { segmentNumber: 2, mode: 'base', custom: '' },
          { segmentNumber: 2, mode: 'pool', custom: '' },
        ],
      },
      message: /换装分段编号不能重复/u,
    },
    {
      input: {
        name: '副本',
        rows: [{ segmentNumber: 2, mode: 'weird' as 'base', custom: '' }],
      },
      message: /换装分段服装模式不合法/u,
    },
    {
      input: { name: '副本', rows: [{ segmentNumber: 2, mode: 'custom', custom: '   ' }] },
      message: /自定义服装须填写1至1000字/u,
    },
    {
      input: { name: '副本', rows: [{ segmentNumber: 2, mode: 'custom', custom: '衣'.repeat(1001) }] },
      message: /自定义服装须填写1至1000字/u,
    },
  ]
  for (const entry of cases) {
    const parsed = buildAppearanceCopyRequest(entry.input)
    assert.equal(parsed.ok, false)
    if (!parsed.ok) assert.match(parsed.message, entry.message)
  }
}

function removedReferenceView(): ReferenceView {
  return viewOf({
    role: 'person',
    revision: 2,
    status: 'removed',
    source: {
      kind: 'upload',
      platformVersionId: 'pv',
      sha256: SHA_A,
      byteSize: 1,
      contentType: 'video/mp4',
      fileName: 'a.mp4',
      width: 1,
      height: 1,
    },
    processed: {
      kind: 'video',
      platformVersionId: 'pv',
      sha256: SHA_A,
      byteSize: 1,
      contentType: 'video/mp4',
      fileName: 'a.mp4',
      width: 1,
      height: 1,
      audio: null,
      version: 'v',
      crop: null,
      trim: null,
    },
    history: [],
  })
}

function activeProductReferenceView(): ReferenceView {
  return viewOf({
    role: 'product',
    revision: 3,
    status: 'active',
    source: {
      kind: 'upload',
      platformVersionId: 'pv',
      sha256: SHA_A,
      byteSize: 1,
      contentType: 'image/png',
      fileName: 'a.png',
      width: 1,
      height: 1,
    },
    processed: {
      kind: 'image',
      platformVersionId: 'pv',
      sha256: SHA_A,
      byteSize: 1,
      contentType: 'image/png',
      fileName: 'a.png',
      width: 1,
      height: 1,
      audio: null,
      version: 'v',
      crop: null,
      trim: null,
    },
    history: [],
  })
}

export function assertReferenceStatusLabels(): void {
  assert.equal(referenceStatusLabel(null), '未绑定')
  assert.equal(referenceStatusLabel(removedReferenceView()), '已移除')
  assert.equal(referenceStatusLabel(activeProductReferenceView()), '已绑定 r3')
}

export function assertOutfitLabels(): void {
  const usage = {
    index: 1,
    outfitMode: 'base',
    outfitCustom: '',
    outfitKey: 'base:',
    sameOutfit: true,
    usesFirstSegmentWardrobe: true,
    stale: false,
    staleReason: null,
    extractionId: 'jmwe_1',
  }
  assert.equal(wardrobeUsageText(usage), '第 2 段 · 同服装 · 复用首段上衣参考 · 基础服装')
  assert.equal(
    wardrobeUsageText({
      ...usage,
      index: 2,
      outfitMode: 'custom',
      outfitCustom: '红色连衣裙',
      outfitKey: 'custom:红色连衣裙',
      sameOutfit: false,
      usesFirstSegmentWardrobe: false,
      stale: true,
      staleReason: 'first_segment_changed',
    }),
    '第 3 段 · 不同服装 · 不复用首段上衣参考 · 自定义：红色连衣裙 · 需重算',
  )
  assert.equal(segmentOutfitLabel('pool', ''), '服装池')
  assert.equal(segmentOutfitLabel('base', '忽略'), '基础服装')
  assert.equal(segmentOutfitLabel('custom', '白色毛衣'), '自定义：白色毛衣')
  assert.deepEqual(segmentOutfitOf({ tour: { outfit_mode: 'custom', outfit_custom: '红色连衣裙' } }), {
    outfitMode: 'custom',
    outfitCustom: '红色连衣裙',
  })
  assert.deepEqual(segmentOutfitOf({}), { outfitMode: 'base', outfitCustom: '' })
  assert.deepEqual(segmentOutfitOf(null), { outfitMode: 'base', outfitCustom: '' })
}

export function assertBoundAndReplacedHistoryLabels(): void {
  assert.equal(
    referenceHistoryLabel(
      historyOf({
        event: 'bound',
        revision: 1,
        platformVersionId: 'pv',
        at: AT,
        previousRevision: null,
        staleSegmentIndexes: [],
        sourceTaskId: null,
        sourceRevision: null,
      }),
    ),
    '已绑定 r1',
  )
  assert.equal(
    referenceHistoryLabel(
      historyOf({
        event: 'replaced',
        revision: 2,
        platformVersionId: 'pv',
        at: AT,
        previousRevision: 1,
        staleSegmentIndexes: [1, 2],
        sourceTaskId: null,
        sourceRevision: null,
      }),
    ),
    '已替换（原 r1）',
  )
}

export function assertRemovedAndCopiedHistoryLabels(): void {
  assert.equal(
    referenceHistoryLabel(
      historyOf({
        event: 'removed',
        revision: 2,
        platformVersionId: 'pv',
        at: AT,
        previousRevision: null,
        staleSegmentIndexes: [],
        sourceTaskId: null,
        sourceRevision: null,
      }),
    ),
    '已移除 r2',
  )
  assert.equal(
    referenceHistoryLabel(
      historyOf({
        event: 'copied_from',
        revision: 1,
        platformVersionId: 'pv',
        at: AT,
        previousRevision: null,
        staleSegmentIndexes: [],
        sourceTaskId: 'jmt_source',
        sourceRevision: 3,
      }),
    ),
    '复制自任务 jmt_source r3',
  )
  assert.equal(appearanceRelationLabel('copied_without_charge'), '复制不计费（copied_without_charge）')
  assert.equal(promptHistoryReasonLabel('edit'), '自定义修改')
  assert.equal(promptHistoryReasonLabel('reset'), '恢复自动提示词')
}
