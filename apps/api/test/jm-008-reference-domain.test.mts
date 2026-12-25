import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { JmJsonObject } from '../src/jm/types.ts'
import {
  pendingReconfirmIndexes,
  planReferenceReconfirm,
  type ReferenceReconfirmInput,
} from '../src/jm/reference-reconfirm.ts'
import {
  checkPersonTrim,
  checkReferenceCrop,
  cropVersionOf,
  normalizeReferenceRole,
  outfitKeyFromValues,
  outfitKeyOf,
  PERSON_MIN_VIDEO_PIXELS,
  personOutputSize,
  planFirstSegmentWardrobe,
  planReferenceChange,
  REFERENCE_LOCK_MESSAGE,
  validateWardrobeRegion,
  wardrobeCacheKey,
} from '../src/jm/reference-policy.ts'

const SCOPE = {
  workspaceId: 'ws_1',
  ownerNamespace: 'ns_1',
  workbench: 'jm' as const,
  projectId: 'prj_1',
}

function segment(index: number, overrides: JmJsonObject = {}): JmJsonObject {
  return { index, text: `第${index}段`, duration: 10, status: 'draft', ...overrides }
}

test('参考角色归一化: 支持规范角色与原版名称，拒绝未知角色', () => {
  assert.equal(normalizeReferenceRole('person'), 'person')
  assert.equal(normalizeReferenceRole('person_reference'), 'person')
  assert.equal(normalizeReferenceRole('product'), 'product')
  assert.equal(normalizeReferenceRole('product_reference'), 'product')
  assert.equal(normalizeReferenceRole('wardrobe'), 'wardrobe')
  assert.equal(normalizeReferenceRole('wardrobe_image'), 'wardrobe')
  assert.equal(normalizeReferenceRole('voice'), null)
  assert.equal(normalizeReferenceRole(''), null)
})

test('人物参考裁切限制: 宽<=78%、高<=65%、最小64且必须落在源画面内', () => {
  const source = { sourceWidth: 1000, sourceHeight: 1000 }
  assert.equal(
    checkReferenceCrop({ role: 'person', region: { x: 100, y: 100, width: 780, height: 650 }, ...source }).ok,
    true,
  )
  const tooWide = checkReferenceCrop({
    role: 'person',
    region: { x: 0, y: 0, width: 781, height: 300 },
    ...source,
  })
  assert.equal(tooWide.ok, false)
  assert.match(tooWide.ok ? '' : tooWide.message, /78%/)
  const tooTall = checkReferenceCrop({
    role: 'person',
    region: { x: 0, y: 0, width: 400, height: 651 },
    ...source,
  })
  assert.equal(tooTall.ok, false)
  assert.match(tooTall.ok ? '' : tooTall.message, /65%/)
  const tooSmall = checkReferenceCrop({
    role: 'person',
    region: { x: 0, y: 0, width: 63, height: 100 },
    ...source,
  })
  assert.equal(tooSmall.ok, false)
  const outside = checkReferenceCrop({
    role: 'person',
    region: { x: 500, y: 0, width: 501, height: 200 },
    ...source,
  })
  assert.equal(outside.ok, false)
  assert.equal(
    checkReferenceCrop({ role: 'person', region: { x: 0, y: 0, width: 780, height: 650 }, ...source }).ok,
    true,
  )
})

test('产品与服装参考裁切: 落在源画面内且宽高>=64，服装裁切>=96', () => {
  const source = { sourceWidth: 800, sourceHeight: 800 }
  assert.equal(
    checkReferenceCrop({ role: 'product', region: { x: 10, y: 10, width: 64, height: 64 }, ...source }).ok,
    true,
  )
  assert.equal(
    checkReferenceCrop({ role: 'wardrobe', region: { x: 10, y: 10, width: 95, height: 100 }, ...source }).ok,
    false,
  )
  assert.equal(
    checkReferenceCrop({ role: 'wardrobe', region: { x: 10, y: 10, width: 96, height: 96 }, ...source }).ok,
    true,
  )
  assert.equal(
    checkReferenceCrop({ role: 'product', region: { x: 700, y: 700, width: 101, height: 64 }, ...source }).ok,
    false,
  )
})

test('人物参考输出尺寸: 最短边放大到720x640并按偶数向上取整，面积达标', () => {
  const size = personOutputSize(390, 325)
  assert.equal(size.width % 2, 0)
  assert.equal(size.height % 2, 0)
  assert.ok(size.width >= 720)
  assert.ok(size.height >= 640)
  assert.ok(size.width * size.height >= PERSON_MIN_VIDEO_PIXELS)
  const small = personOutputSize(100, 90)
  assert.ok(small.width >= 720 && small.height >= 640)
})

test('人物参考裁短: 默认最多10秒，最短2秒，起点与源时长合法', () => {
  assert.deepEqual(checkPersonTrim({ sourceSeconds: 30 }), { ok: true, start: 0, duration: 10 })
  assert.deepEqual(checkPersonTrim({ sourceSeconds: 6.5 }), { ok: true, start: 0, duration: 6.5 })
  assert.deepEqual(checkPersonTrim({ sourceSeconds: 30, start: 3, duration: 4 }), {
    ok: true,
    start: 3,
    duration: 4,
  })
  const tooShort = checkPersonTrim({ sourceSeconds: 30, duration: 1.5 })
  assert.equal(tooShort.ok, false)
  assert.match(tooShort.ok ? '' : tooShort.message, /2/)
  const tooLong = checkPersonTrim({ sourceSeconds: 5, duration: 6 })
  assert.equal(tooLong.ok, false)
  const negative = checkPersonTrim({ sourceSeconds: 5, start: -1 })
  assert.equal(negative.ok, false)
  const clamped = checkPersonTrim({ sourceSeconds: 20, duration: 18 })
  assert.deepEqual(clamped, { ok: true, start: 0, duration: 10 })
})

test('带看服装键: 区分基础服装与自定义服装', () => {
  assert.equal(outfitKeyFromValues('base', ''), 'base:')
  assert.equal(outfitKeyFromValues('custom', ' 蓝色衬衫 '), 'custom:蓝色衬衫')
  assert.notEqual(outfitKeyFromValues('custom', '蓝色衬衫'), outfitKeyFromValues('custom', '红色外套'))
  assert.equal(
    outfitKeyOf(segment(1, { tour: { outfit_mode: 'custom', outfit_custom: ' 蓝色衬衫 ' } })),
    'custom:蓝色衬衫',
  )
  assert.equal(outfitKeyOf(segment(0)), 'base:')
})

test('上衣缓存键: 含用户、工作空间、来源摘要与裁切版本，不同输入不冲突', () => {
  const base = {
    userId: 'u1',
    scope: SCOPE,
    sourceSha256: 'a'.repeat(64),
    cropVersion: cropVersionOf(null),
  }
  const key = wardrobeCacheKey(base)
  assert.match(key, /^wardrobe-v1-[0-9a-f]{64}$/)
  assert.equal(wardrobeCacheKey({ ...base }), key)
  assert.notEqual(wardrobeCacheKey({ ...base, userId: 'u2' }), key)
  assert.notEqual(wardrobeCacheKey({ ...base, scope: { ...SCOPE, workspaceId: 'ws_2' } }), key)
  assert.notEqual(wardrobeCacheKey({ ...base, scope: { ...SCOPE, ownerNamespace: 'ns_2' } }), key)
  assert.notEqual(wardrobeCacheKey({ ...base, sourceSha256: 'b'.repeat(64) }), key)
  assert.notEqual(
    wardrobeCacheKey({ ...base, cropVersion: cropVersionOf({ x: 0, y: 0, width: 100, height: 100 }) }),
    key,
  )
})

test('上衣区域质量: 首段分辨率过低或裁切区域过小明确要求重新选取', () => {
  const lowFrame = validateWardrobeRegion({ region: null, frameWidth: 240, frameHeight: 135 })
  assert.equal(lowFrame.ok, false)
  assert.match(lowFrame.ok ? '' : lowFrame.message, /重新选取/)
  const smallRegion = validateWardrobeRegion({
    region: { x: 0, y: 0, width: 80, height: 70 },
    frameWidth: 720,
    frameHeight: 1280,
  })
  assert.equal(smallRegion.ok, false)
  assert.match(smallRegion.ok ? '' : smallRegion.message, /重新选取/)
  const ok = validateWardrobeRegion({ region: null, frameWidth: 1280, frameHeight: 720 })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.ok(ok.outputWidth >= 320 && ok.outputHeight >= 320)
})

test('替换人物参考: 只失效未冻结的后续分段，冻结分段阻止替换且不静默覆盖', () => {
  const segments = [
    segment(0, { reference_dependencies: { person: { revision: 1 } } }),
    segment(1, { reference_dependencies: { person: { revision: 1 } } }),
    segment(2, { status: 'submitted', file: '/v/seg2.mp4', cost: 12 }),
  ]
  const blocked = planReferenceChange({
    segments,
    role: 'person',
    mode: 'replace',
    nextRevision: 2,
    platformVersionId: 'ver-new',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(blocked.blocked, true)
  assert.deepEqual(blocked.blockedIndexes, [2])
  assert.equal(blocked.segments, segments)
  assert.equal(blocked.message, REFERENCE_LOCK_MESSAGE)
  const draft = planReferenceChange({
    segments: [segments[0]!, segments[1]!, segment(2)],
    role: 'person',
    mode: 'replace',
    nextRevision: 2,
    platformVersionId: 'ver-new',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(draft.blocked, false)
  assert.deepEqual(draft.staleIndexes, [1, 2])
  assert.deepEqual(draft.unchangedIndexes, [0])
  const seg1 = draft.segments[1] as Record<string, unknown>
  const deps = seg1.reference_dependencies as Record<string, Record<string, unknown>>
  assert.equal(deps.person?.revision, 2)
  assert.equal(deps.person?.stale, true)
  assert.equal(deps.person?.stale_reason, 'reference_replaced')
  const seg0 = draft.segments[0] as Record<string, unknown>
  assert.equal((seg0.reference_dependencies as Record<string, Record<string, unknown>>).person?.revision, 1)
})

test('替换服装参考: 同服装后续段失效，不同服装且已生成的段保持原状', () => {
  const segments = [
    segment(0, { tour: { outfit_mode: 'base' } }),
    segment(1, { tour: { outfit_mode: 'base' }, reference_dependencies: { wardrobe: { revision: 1 } } }),
    segment(2, {
      tour: { outfit_mode: 'custom', outfit_custom: '红色外套' },
      status: 'submitted',
      file: '/v/seg2.mp4',
      cost: 8,
    }),
    segment(3, { tour: { outfit_mode: 'custom', outfit_custom: '红色外套' } }),
  ]
  const result = planReferenceChange({
    segments,
    role: 'wardrobe',
    mode: 'replace',
    nextRevision: 2,
    platformVersionId: 'ver-new',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(result.blocked, false)
  assert.deepEqual(result.staleIndexes, [1])
  assert.deepEqual(result.unchangedIndexes, [0, 2, 3])
  assert.deepEqual(segments[2], segments[2])
  const unchanged2 = result.segments[2] as Record<string, unknown>
  assert.equal(unchanged2.file, '/v/seg2.mp4')
  assert.equal(unchanged2.cost, 8)
})

test('移除参考: 有冻结依赖时拒绝，否则标记移除并保留历史段', () => {
  const frozen = planReferenceChange({
    segments: [segment(0), segment(1, { status: 'succeeded', file: '/v/a.mp4', cost: 3 })],
    role: 'product',
    mode: 'remove',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(frozen.blocked, true)
  assert.deepEqual(frozen.blockedIndexes, [1])
  const ok = planReferenceChange({
    segments: [segment(0), segment(1), segment(2)],
    role: 'product',
    mode: 'remove',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(ok.blocked, false)
  assert.deepEqual(ok.staleIndexes, [1, 2])
  const dep = (ok.segments[1] as Record<string, unknown>).reference_dependencies as Record<
    string,
    Record<string, unknown>
  >
  assert.equal(dep.product?.stale, true)
  assert.equal(dep.product?.stale_reason, 'reference_removed')
})

test('首段上衣图: 仅同服装后续段绑定，不同服装不上报使用，冻结同服装段不静默重写', () => {
  const segments = [
    segment(0, { tour: { outfit_mode: 'base' } }),
    segment(1, { tour: { outfit_mode: 'base' } }),
    segment(2, { tour: { outfit_mode: 'custom', outfit_custom: '蓝色衬衫' } }),
    segment(3, { tour: { outfit_mode: 'base' }, status: 'submitted', file: '/v/seg3.mp4' }),
  ]
  const plan = planFirstSegmentWardrobe({
    segments,
    extractionId: 'ext_1',
    sourceSha256: 's1',
    platformVersionId: 'ver_1',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(plan.blocked, false)
  assert.deepEqual(plan.usedIndexes, [1])
  assert.deepEqual(plan.frozenAffectedIndexes, [3])
  assert.deepEqual(plan.unchangedIndexes, [0, 2, 3])
  const seg1 = plan.segments[1] as Record<string, unknown>
  const dep = seg1.reference_dependencies as Record<string, Record<string, unknown>>
  assert.equal(dep.first_segment_wardrobe?.extraction_id, 'ext_1')
  assert.equal(dep.first_segment_wardrobe?.stale, false)
  const seg2 = plan.segments[2] as Record<string, unknown>
  assert.equal(seg2.reference_dependencies, undefined)
  assert.equal(plan.applicableIndexes.includes(2), false)
})

function reconfirmInput(overrides: Partial<ReferenceReconfirmInput> = {}): ReferenceReconfirmInput {
  const segments = [
    segment(0, {
      tour: { outfit_mode: 'base' },
      reference_dependencies: { person: { revision: 1, stale: true, stale_reason: 'reference_replaced' } },
    }),
    segment(1, {
      tour: { outfit_mode: 'base' },
      reference_dependencies: {
        person: {
          revision: 1,
          platform_version_id: 'pv_person_1',
          stale: true,
          stale_reason: 'reference_replaced',
          stale_at: 'old',
        },
        wardrobe: { revision: 2, platform_version_id: 'pv_wardrobe_2', stale: false },
        first_segment_wardrobe: {
          extraction_id: 'ext_old',
          source_sha256: 'src',
          platform_version_id: 'pv_ext_old',
          stale: true,
          stale_reason: 'first_segment_wardrobe_changed',
        },
      },
    }),
    segment(2, {
      tour: { outfit_mode: 'base' },
      status: 'submitted',
      file: '/v/seg3.mp4',
      cost: 5,
      reference_dependencies: {
        first_segment_wardrobe: {
          extraction_id: 'ext_frozen',
          stale: true,
          stale_reason: 'first_segment_wardrobe_changed',
        },
      },
    }),
    segment(3, {
      tour: { outfit_mode: 'custom', outfit_custom: '红色外套' },
      reference_dependencies: {
        person: { revision: 2, platform_version_id: 'pv_person_2', stale: false },
        wardrobe: { revision: 1, stale: true, stale_reason: 'reference_replaced' },
      },
    }),
  ]
  return {
    segments: segments as never,
    taskKind: 'tour',
    references: [
      { role: 'person', revision: 2, status: 'active', processed: { platformVersionId: 'pv_person_2' } },
      { role: 'wardrobe', revision: 2, status: 'active', processed: { platformVersionId: 'pv_wardrobe_2' } },
    ] as never,
    extraction: { id: 'ext_new', platformVersionId: 'pv_ext_new' } as never,
    sourceSha256: 'src',
    now: '2026-12-25T00:00:00.000Z',
    ...overrides,
  }
}

test('重新确认: 清理受影响未冻结依赖，保护位置0、冻结段、换装段与历史', () => {
  const input = reconfirmInput()
  assert.deepEqual(pendingReconfirmIndexes(input), [1])
  const frozenBefore = JSON.stringify(input.segments[2])
  const plan = planReferenceReconfirm(input)
  assert.equal(plan.changed, true)
  assert.deepEqual(plan.changedIndexes, [1])
  assert.deepEqual(plan.unchangedIndexes, [0, 2, 3])
  assert.deepEqual(plan.segments[0], input.segments[0])
  assert.equal(JSON.stringify(plan.segments[2]), frozenBefore)
  assert.deepEqual(plan.segments[3], input.segments[3])
  const deps = (plan.segments[1] as Record<string, unknown>).reference_dependencies as Record<
    string,
    Record<string, unknown>
  >
  assert.equal(deps.person?.revision, 2)
  assert.equal(deps.person?.platform_version_id, 'pv_person_2')
  assert.equal(deps.person?.stale, false)
  assert.equal(deps.person?.stale_reason, undefined)
  assert.equal(deps.person?.stale_at, undefined)
  assert.equal(deps.first_segment_wardrobe?.extraction_id, 'ext_new')
  assert.equal(deps.first_segment_wardrobe?.source_sha256, 'src')
  assert.equal(deps.first_segment_wardrobe?.stale, false)
  assert.equal(deps.first_segment_wardrobe?.stale_reason, undefined)
  assert.deepEqual(pendingReconfirmIndexes({ ...input, segments: plan.segments }), [])
})

test('重新确认: 移除参考或首段上衣缺失时拒绝并保留旧依赖，待确认分段仍可识别', () => {
  const removed = reconfirmInput({ references: [] })
  assert.deepEqual(pendingReconfirmIndexes(removed), [1, 3])
  assert.throws(() => planReferenceReconfirm(removed), /已移除.*重新绑定/u)
  const noExtraction = reconfirmInput({
    segments: [
      segment(0, { tour: { outfit_mode: 'base' } }),
      segment(1, {
        tour: { outfit_mode: 'base' },
        reference_dependencies: {
          first_segment_wardrobe: {
            extraction_id: 'ext_old',
            source_sha256: 'src',
            platform_version_id: 'pv_ext_old',
            stale: true,
          },
        },
      }),
    ] as never,
    extraction: null,
  })
  assert.deepEqual(pendingReconfirmIndexes(noExtraction), [1])
  assert.throws(() => planReferenceReconfirm(noExtraction), /首段上衣参考.*提取/u)
})
