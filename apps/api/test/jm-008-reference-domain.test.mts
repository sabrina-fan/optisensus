import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { JmJsonObject } from '../src/jm/types.ts'
import {
  pendingReconfirmIndexes,
  planReferenceReconfirm,
  type ReferenceReconfirmInput,
} from '../src/jm/reference-reconfirm.ts'
import {
  cropVersionOf,
  outfitKeyFromValues,
  outfitKeyOf,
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

test('替换服装参考: 草稿仅同装后段失效，异装段回片后整轮锁定', () => {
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
  const locked = planReferenceChange({
    segments,
    role: 'wardrobe',
    mode: 'replace',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(locked.blocked, true)
  assert.deepEqual(locked.blockedIndexes, [2])
  assert.deepEqual(locked.segments, segments)
  const draft = segments.with(2, segment(2, { tour: { outfit_mode: 'custom', outfit_custom: '红色外套' } }))
  const result = planReferenceChange({
    segments: draft,
    role: 'wardrobe',
    mode: 'replace',
    nextRevision: 2,
    platformVersionId: 'ver-new',
    now: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(result.blocked, false)
  assert.deepEqual(result.staleIndexes, [1])
  assert.deepEqual(result.unchangedIndexes, [0, 2, 3])
  assert.deepEqual(result.segments[2], draft[2])
  const unchanged2 = locked.segments[2] as Record<string, unknown>
  assert.equal(unchanged2.file, '/v/seg2.mp4')
  assert.equal(unchanged2.cost, 8)
})

test('本轮发生过结算后即使冲正也保护原任务，预留释放且无实耗可编辑', () => {
  const input = {
    segments: [segment(1)],
    role: 'product',
    mode: 'bind',
    now: '2026-01-01T00:00:00Z',
    spent: 0,
  } as const
  assert.equal(planReferenceChange({ ...input, budgetRequests: [{ settledAmount: 80 }] }).blocked, true)
  assert.equal(planReferenceChange({ ...input, budgetRequests: [{ settledAmount: 0 }] }).blocked, false)
})

for (const role of ['person', 'product', 'wardrobe'] as const) {
  for (const mode of ['bind', 'replace', 'remove'] as const) {
    for (const [reason, first, spent, blockedIndexes] of [
      ['首段回片但未引用该素材', segment(1, { file: 'first.mp4' }), 0, [0]],
      ['首段等待回执', segment(1, { status: 'submitted' }), 0, [0]],
      ['本轮已有支出但没有回片', segment(1), 12, []],
    ] as const) {
      test(`参考 ${role} ${mode}：${reason}时保护原任务`, () => {
        const segments = [
          first,
          segment(2, {
            reference_dependencies:
              mode === 'bind' ? {} : { [role]: { platform_version_id: 'p1', revision: 1, stale: false } },
          }),
        ]
        const before = structuredClone(segments)
        const input = {
          segments,
          spent,
          role,
          mode,
          now: '2026-12-25T00:00:00.000Z',
          ...(mode === 'replace' ? { nextRevision: 2, platformVersionId: 'p2' } : {}),
        }
        const plan = planReferenceChange(input)
        assert.equal(plan.blocked, true)
        assert.deepEqual(plan.blockedIndexes, blockedIndexes)
        assert.deepEqual(plan.staleIndexes, [])
        assert.deepEqual(plan.segments, before)
        assert.deepEqual(segments, before)
      })
    }
  }
}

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

test('重新确认只允许锁定前已绑定的同一参考版本消除待确认标记', () => {
  const base = reconfirmInput()
  const person = base.references.find((r) => r.role === 'person')!
  const active = { revision: person.revision, platform_version_id: person.processed.platformVersionId }
  const confirm = (binding: JmJsonObject) =>
    planReferenceReconfirm({
      ...base,
      taskKind: 'narration',
      references: [person],
      extraction: null,
      sourceSha256: null,
      segments: [
        { ...base.segments[0]!, file: 'first.mp4' },
        {
          ...base.segments[1]!,
          reference_dependencies: { person: { ...binding, stale: true, stale_reason: 'reference_replaced' } },
        },
      ],
    })
  const confirmed = confirm(active)
  assert.equal(confirmed.changed, true)
  assert.equal(confirmed.rebindsRole, false)
  assert.deepEqual(confirmed.changedIndexes, [1])
  assert.equal(confirm({ ...active, revision: 1 }).rebindsRole, true)
  assert.equal(confirm({ ...active, platform_version_id: 'other' }).rebindsRole, true)
  assert.equal(confirm({}).rebindsRole, true)
})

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
