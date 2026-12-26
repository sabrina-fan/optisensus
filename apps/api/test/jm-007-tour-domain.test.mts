import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JmError } from '../src/jm/errors.ts'
import { buildPromptSegmentsView } from '../src/jm/prompt-edits.ts'
import {
  DEFAULTS,
  PRODUCTS,
  THEMES,
  WARDROBES,
  allowedOutfits,
  ambience,
  areaOf,
  styleCatalog,
  tourCatalog,
} from '../src/jm/tour/catalog.ts'
import { normalizeTourSettings, productOf } from '../src/jm/tour/settings.ts'
import {
  routeDestinations,
  routeOptions,
  routeProfile,
  routeText,
  validateRoute,
} from '../src/jm/tour/routes.ts'
import { partitionText, shotOptions } from '../src/jm/tour/shots.ts'
import { applyTourPlan, decorateTourSegments, isTourSegmentFrozen } from '../src/jm/tour/plan.ts'
import type { TourPlanRow } from '../src/jm/tour/types.ts'
import type { JmSegment } from '../src/jm/types.ts'

function assertTourError(fn: () => unknown, code: string, message: string): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof JmError)
    assert.equal(error.code, code)
    assert.equal(error.message, message)
    return true
  })
}

function segment(text: string, duration: number, extra: Record<string, unknown> = {}): JmSegment {
  return {
    index: 0,
    text,
    duration,
    speech_rate: 4,
    status: 'draft',
    cost: 0,
    file: null,
    ...extra,
  } as JmSegment
}

function segmentsOf(): JmSegment[] {
  return [
    segment('我们先从生产区慢慢走向包装区。一起看看这里的日常流程。', 24),
    segment('接着看成品怎样整理装箱。最后我们一起做个体检总结。', 20),
  ]
}

function promptOf(segment: JmSegment | undefined): string {
  const prompt = segment?.prompt
  return typeof prompt === 'string' ? prompt : ''
}

function settings(overrides: Record<string, unknown> = {}) {
  return normalizeTourSettings({ theme: 'factory', shot_pacing: 'continuous', ...overrides })
}

function rowsOf(overrides: Record<string, Record<string, unknown>> = {}): TourPlanRow[] {
  return [
    { area: 'production', movement: 'walk', end_area: 'packing', ending_pose: 'auto', ...overrides[0] },
    { area: 'packing', movement: 'stay', ending_pose: 'auto', ...overrides[1] },
  ] as TourPlanRow[]
}

function planError(
  override: Record<string, unknown>,
  expected: string,
  second: Record<string, unknown> = {},
): void {
  assertTourError(
    () =>
      applyTourPlan({
        script: '',
        settings: settings(),
        segments: segmentsOf(),
        rows: rowsOf({ 0: override, ...(Object.keys(second).length ? { 1: second } : {}) }),
      }),
    'JM_TOUR_PLAN_INVALID',
    expected,
  )
}

test('场景目录覆盖六个主题与区域、风格、服装、产品和声音提示', () => {
  assert.deepEqual(
    Object.entries(THEMES).map(([id, theme]) => [id, theme.title, theme.areas.length]),
    [
      ['villa', '别墅生活', 11],
      ['yacht', '豪华游艇', 6],
      ['cruise', '豪华游船', 6],
      ['factory', '产品工厂', 8],
      ['coast', '海边出行', 8],
      ['city', '城市日常', 8],
    ],
  )
  for (const theme of Object.keys(THEMES)) {
    assert.deepEqual(
      styleCatalog(theme).map((style) => style.id),
      ['natural', 'urban', 'warm', 'heritage'],
    )
  }
  assert.deepEqual(DEFAULTS, {
    theme: 'factory',
    style: 'natural',
    route: 'theme',
    outfit_policy: 'base',
    product: 'auto',
    product_details: '',
    camera: 'follow',
    rhythm: 'auto',
    shot_pacing: 'adaptive',
    extras: true,
    notes: '',
  })
  assert.deepEqual(allowedOutfits('villa', 'pool_inside'), ['pool_water', 'custom'])
  assert.ok(allowedOutfits('villa', 'golf').includes('sport'))
  assert.ok(allowedOutfits('city', 'restaurant').includes('elegant'))
  assert.equal(WARDROBES.custom!.title, '自定义本段服装')
  assert.ok(PRODUCTS.general!.title.length > 0)
  const catalog = tourCatalog()
  assert.deepEqual(Object.keys(catalog.themes), Object.keys(THEMES))
  const villa = catalog.themes.villa
  assert.ok(villa)
  const living = villa.areas.find((area) => area.id === 'living')
  assert.ok(living)
  assert.ok(living.routes.length > 0)
  assert.ok(living.destinations.includes('kitchen'))
  assert.ok(living.shot_destinations.length > 0)
  assert.equal(living.sound, ambience('villa', 'living'))
  assert.notEqual(ambience('factory', 'production'), ambience('city', 'park'))
  assert.equal(areaOf('villa', 'missing'), undefined)
})

test('带看设置校验覆盖主题、风格、动线、服装、产品、机位、节奏、镜头密度、文本和背景人物', () => {
  assert.equal(normalizeTourSettings(undefined).theme, 'factory')
  const parsed = normalizeTourSettings({ theme: 'villa', style: 'warm', extras: false })
  assert.equal(parsed.theme, 'villa')
  assert.equal(parsed.style, 'warm')
  assert.equal(parsed.extras, false)
  for (const [key, value] of [
    ['theme', 'space'],
    ['style', 'industrial'],
    ['route', 'random'],
    ['outfit_policy', 'always'],
    ['product', 'phone'],
    ['camera', 'drone'],
    ['rhythm', 'fast'],
  ] as const) {
    assertTourError(
      () => normalizeTourSettings({ [key]: value }),
      'JM_TOUR_OPTIONS_INVALID',
      `场景带看选项无效：${key}`,
    )
  }
  assertTourError(
    () => normalizeTourSettings({ shot_pacing: 'burst' }),
    'JM_TOUR_OPTIONS_INVALID',
    '镜头密度无效',
  )
  assertTourError(
    () => normalizeTourSettings({ product_details: '字'.repeat(1001) }),
    'JM_TOUR_OPTIONS_INVALID',
    '产品说明与拍摄要求各最多1000字',
  )
  assertTourError(
    () => normalizeTourSettings({ notes: '字'.repeat(1001) }),
    'JM_TOUR_OPTIONS_INVALID',
    '产品说明与拍摄要求各最多1000字',
  )
  assertTourError(
    () => normalizeTourSettings({ extras: 'yes' }),
    'JM_TOUR_OPTIONS_INVALID',
    '背景人物设置无效',
  )
  for (const raw of [null, [], 'tour']) {
    assertTourError(() => normalizeTourSettings(raw), 'JM_TOUR_OPTIONS_INVALID', '场景带看设置无效')
  }
  assert.equal(productOf(settings({ product: 'auto' }), '今天介绍猫窝和宠物床。').id, 'pet_bed')
  assert.equal(productOf(settings({ product: 'auto' }), '一起看看这条街的咖啡店。').title, '文案所述产品')
  assert.equal(productOf(settings({ product: 'food' }), '随便看看。').title, '猫粮／狗粮')
})

test('步行路线图、最短时间与错误提示覆盖直连、通道节点、游艇台阶与不可达区域', () => {
  const direct = routeProfile('factory', 'production', 'packing')
  assert.ok(direct)
  assert.equal(direct.min_seconds, 16)
  assert.equal(direct.candidate, false)
  const passage = routeProfile('factory', 'production', 'sample')
  assert.ok(passage)
  assert.deepEqual(passage.path, ['production', '@passage', 'sample'])
  assert.equal(passage.min_seconds, 20)
  assert.equal(passage.candidate, true)
  const stairs = routeProfile('yacht', 'deck', 'upper')
  assert.ok(stairs)
  assert.equal(stairs.stairs, true)
  assert.equal(stairs.min_seconds, 24)
  const livingGarden = routeProfile('villa', 'living', 'garden')
  assert.ok(livingGarden)
  assert.equal(livingGarden.min_seconds, 20)
  assert.equal(routeProfile('villa', 'pool_inside', 'garden'), null)
  assert.equal(validateRoute('factory', 'production', 'stay', '', 10), '')
  assert.equal(validateRoute('factory', 'production', 'walk', 'packing', 16), 'packing')
  assertTourError(
    () => validateRoute('factory', 'production', 'drive', '', 20),
    'JM_TOUR_PLAN_INVALID',
    '本段活动范围无效',
  )
  assertTourError(
    () => validateRoute('villa', 'pool_inside', 'walk', 'garden', 30),
    'JM_TOUR_PLAN_INVALID',
    '请选择同一地点内可步行到达的区域；入水、上下车或跨地点移动请分段硬切',
  )
  assertTourError(
    () => validateRoute('factory', 'production', 'walk', 'packing', 15),
    'JM_TOUR_PLAN_INVALID',
    '这条路线建议至少16秒，请选择较近终点、延长本段或留在本区域',
  )
  assert.ok(routeDestinations('factory', 'production').includes('packing'))
  assert.ok(routeOptions('factory', 'production').some((option) => option.id === 'inspection'))
  const text = routeText({
    theme: 'factory',
    area: 'production',
    title: '相关产品生产区',
    movement: 'walk',
    end_area: 'packing',
    end_title: '包装与仓库',
  })
  assert.match(text, /相关产品生产区 → 包装与仓库/u)
})

function assertPlanCountMismatch(): void {
  assert.throws(
    () =>
      applyTourPlan({ script: '', settings: settings(), segments: segmentsOf(), rows: rowsOf().slice(0, 1) }),
    (error: unknown) =>
      error instanceof JmError &&
      error.code === 'JM_TOUR_PLAN_INVALID' &&
      error.message === '分镜数量与分段不一致',
  )
}

test('连续拍摄、硬切校验、镜头分区与第二镜区域约束保持原版边界', () => {
  assert.deepEqual(
    partitionText('第一句完整台词。第二句完整台词。', 2, 20).map((part) => part.length > 0),
    [true, true],
  )
  assert.equal(partitionText('只有一句完整台词。', 2, 20).length, 1)
  assert.equal(partitionText('第一句。第二句。', 2, 8).length, 1)
  assert.ok(shotOptions('factory', 'production', 'base').includes('inspection'))
  assert.ok(!shotOptions('factory', 'production', 'base').includes('production'))
  assert.ok(!shotOptions('villa', 'living', 'pool_water').includes('kitchen'))
  planError({ area: 'unknown' }, '请在本段主题中选择区域')
  planError(
    { cut_policy: 'multi_area' },
    '只有本段路线包含三个及以上实际区域时才允许多区域硬切；两个区域请连续拍摄',
  )
  planError({ cut_policy: 'long_action' }, '请说明需要省略的较长路程，不为改变构图随意硬切')
  assertTourError(
    () =>
      applyTourPlan({
        script: '',
        settings: settings(),
        segments: [segment('只有一句完整台词，时长不足十二秒。', 10)],
        rows: [{ area: 'production', movement: 'stay', cut_policy: 'long_action', cut_reason: '省略长动作' }],
      }),
    'JM_TOUR_PLAN_INVALID',
    '本段太短，请连续拍摄；例外硬切两侧需留足完整句子和镜头时间',
  )
  assertTourError(
    () =>
      applyTourPlan({
        script: '',
        settings: settings(),
        segments: [segment('只有一句完整台词，无法切成两个镜头。', 16)],
        rows: [{ area: 'production', movement: 'stay', cut_policy: 'reframe' }],
      }),
    'JM_TOUR_PLAN_INVALID',
    '本段需要至少两个完整句子，且每个镜头至少6秒，才能安排一次硬切',
  )
  planError(
    { movement: 'walk', end_area: 'packing', cut_policy: 'reframe', shot_end_area: 'inspection' },
    '请在连续步行路线与两镜头换区域之间选择一种，避免同时出现冲突路线',
  )
  planError(
    { movement: 'stay', cut_policy: 'reframe', shot_end_area: 'garden' },
    '第二镜区域不适合起点、服装或实际场地，请重新选择；不在镜头内变装、入水或离开安全区域',
  )
  planError({ outfit_mode: 'pool_water' }, '本段服装不适用于所选区域，请重新选择')
  planError({ outfit_mode: 'custom', outfit_custom: '' }, '自定义服装须填写1至1000字')
  planError({ notes: '字'.repeat(1001) }, '本段补充要求最多1000字')
  planError({ camera: 'drone' }, '本段拍摄方式无效')
  planError({ ending_pose: 'jump' }, '收尾姿态无效')
  planError({ theme: 'villa', area: 'garden' }, '主题无效；跨主题行程请先启用“按文案推荐行程”', {
    area: 'packing',
  })
  assertPlanCountMismatch()
})

test('带看后续镜头不标记口播尾帧，连续口播仍引用首段尾帧', () => {
  const segments = segmentsOf().map((row, i) => ({ ...row, index: i + 1 }))
  const tourSettings = settings()
  const planned = applyTourPlan({ script: '', settings: tourSettings, segments, rows: rowsOf() })
  const tour = buildPromptSegmentsView({ kind: 'tour', scene: '', tourSettings, segments: planned })
  const narration = buildPromptSegmentsView({ kind: 'narration', scene: '书房', segments })
  assert.deepEqual(
    tour.map((row) => row.uses_first_segment_tail_frame),
    [false, false],
  )
  assert.deepEqual(
    narration.map((row) => row.uses_first_segment_tail_frame),
    [false, true],
  )
})

test('路线、动作、声音与风格进入分段计划', () => {
  const segments = segmentsOf()
  const planned = applyTourPlan({
    script: '',
    settings: settings({ style: 'urban', extras: false }),
    segments,
    rows: rowsOf({ 1: { cut_policy: 'reframe', shot_end_area: '' } }),
  })
  assert.equal(planned.length, 2)
  const first = planned[0]?.tour as Record<string, unknown>
  const second = planned[1]?.tour as Record<string, unknown>
  assert.equal(first.theme, 'factory')
  assert.equal(first.area, 'production')
  assert.equal(first.movement, 'walk')
  assert.equal(first.end_area, 'packing')
  assert.match(promptOf(planned[0]), /整组场景风格：/u)
  assert.match(promptOf(planned[0]), /相关产品生产区 → 包装与仓库/u)
  assert.match(promptOf(planned[0]), /环境声|声音/u)
  assert.match(promptOf(planned[1]), /本段两镜头场景推进/u)
  assert.equal((first.shots as unknown[]).length, 1)
  assert.equal((second.shots as unknown[]).length, 2)
  assert.equal((second.shot_end_area as string).length > 0, true)
  assert.ok(Array.isArray(second.shots))
  assert.equal(second.movement, 'stay')
  assert.equal(second.ending_pose, 'auto')
  const action = String(first.action)
  assert.ok(action.length > 0)
  const sound = ambience('factory', 'production')
  assert.ok(sound.length > 0)
  const naturalPrompt = promptOf(
    decorateTourSegments({
      script: '',
      speed: 5,
      settings: settings({ style: 'natural' }),
      segments,
    })[0],
  )
  const urbanPrompt = promptOf(planned[0])
  assert.notEqual(naturalPrompt, urbanPrompt)
  assert.equal(isTourSegmentFrozen(planned[0] as JmSegment), false)
  assert.equal(isTourSegmentFrozen({ ...(planned[0] as JmSegment), file: 'first.mp4' }), true)
  assert.equal(isTourSegmentFrozen({ ...(planned[0] as JmSegment), status: 'submitted' }), true)
  assert.equal(isTourSegmentFrozen({ ...(planned[0] as JmSegment), cost: 5 }), true)
})

test('结尾站坐姿态连续且例外硬切受限', () => {
  const lines = [
    segment('第一句完整台词。第二句完整台词。', 20),
    segment('第三句完整台词。第四句完整台词。', 20),
  ]
  const fixed = applyTourPlan({
    script: '',
    settings: settings(),
    segments: lines,
    rows: [
      { area: 'entrance', movement: 'stay' },
      { area: 'production', movement: 'stay' },
    ],
  })
  assert.equal(fixed[1]?.tour && (fixed[1].tour as Record<string, unknown>).ending_pose, 'auto')
  assertTourError(
    () =>
      applyTourPlan({
        script: '',
        settings: settings(),
        segments: lines,
        rows: [
          { area: 'entrance', movement: 'stay' },
          { area: 'production', movement: 'stay', cut_policy: 'long_action', cut_reason: '省略长动作' },
        ],
      }),
    'JM_TOUR_PLAN_INVALID',
    '结尾需平缓承接并连续收束，请关闭最后一段的段内例外硬切',
  )
  assertTourError(
    () =>
      applyTourPlan({
        script: '',
        settings: settings(),
        segments: lines,
        rows: [
          { area: 'production', movement: 'stay' },
          { area: 'production', movement: 'walk', end_area: 'packing' },
        ],
      }),
    'JM_TOUR_PLAN_INVALID',
    '结尾保持上一段同类站坐姿态，暂不安排跨区长走动；请将最后一段改为留在本区域自然收尾',
  )
})
