import { planFirstSegmentWardrobe, planReferenceChange, wardrobeUsages } from '../src/jm/reference-policy.ts'
import { prepareTourGeneration } from '../src/jm/tour/generation.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyTourPlan } from '../src/jm/tour/plan.ts'
import { normalizeTourSettings } from '../src/jm/tour/settings.ts'
import { TOUR_SEGMENTS, TOUR_SCRIPT, tourRows, tourTaskBody } from './support/jm-007-tour-http-flow.mts'
import { original, identical } from './support/jm-007-original-factory.mts'

const wardrobe = '米白色西装外套，浅色内搭，简洁首饰'
function fixture() {
  const tourSettings = normalizeTourSettings(tourTaskBody().tour_settings)
  const segments = applyTourPlan({
    settings: tourSettings,
    script: TOUR_SCRIPT,
    segments: TOUR_SEGMENTS.map((segment, i) => ({ ...segment, index: i + 1 })),
    rows: tourRows(),
  })
  segments[0]!.file = 'synthetic.mp4'
  return { id: 'fixture-0', roundKey: 'r2', wardrobe, tourSettings, script: TOUR_SCRIPT, segments }
}
const location = '场地参考只用于实际布局、材质和光线；镜头不脱离人物。'
const product = '产品参考只用于确认背景中原有相关产品的形状、颜色和材质；不单独拍摄或让人物拿取。'
test('首段成片后续段不经优化直接提交也包含跨段服装', () => {
  const task = fixture()
  identical(
    prepareTourGeneration({ task, position: 1, hasProductReference: false, hasLocationReference: false })
      .prompt,
    original(1, task.id, task.roundKey),
  )
})

test('原版三段和附件四种组合逐字核对，缓存产品不覆盖当前附件，重复调用不变更快照', () => {
  const task = fixture()
  task.segments[1]!.reference_dependencies = { product: { platform_version_id: 'old' } }
  for (const roundKey of ['', 'r2']) {
    task.roundKey = roundKey
    const before = structuredClone(task)
    for (const position of [0, 1, 2])
      for (const hasLocationReference of [false, true])
        for (const hasProductReference of [false, true]) {
          const input = { task, position, hasProductReference, hasLocationReference }
          const result = prepareTourGeneration(input)
          const expected = original(position, task.id, task.roundKey).replace(
            '不复述参考音频。',
            '不复述参考音频。' +
              (hasLocationReference ? location : '') +
              (hasProductReference ? product : ''),
          )
          identical(result.prompt, expected)
          assert.equal(result.useFirstWardrobe, position > 0)
          assert.deepEqual(result.referenceOrder, [
            'person',
            'voice',
            ...(hasProductReference ? ['product'] : []),
            ...(hasLocationReference ? ['location'] : []),
            ...(position ? ['first_segment_wardrobe'] : []),
          ])
          assert.deepEqual(prepareTourGeneration(input), result)
        }
    assert.deepEqual(task, before)
  }
})
test('首段服装按实际文字比较，A/B/B 不取上段，A/B/A 仍取首段，手改不追加换装', () => {
  const task = fixture()
  task.wardrobe = '青衣'
  const direct = () =>
    prepareTourGeneration({ task, position: 2, hasLocationReference: true, hasProductReference: true })
  const rows = tourRows()
  rows[1] = { area: 'inspection', outfit_mode: 'custom', outfit_custom: '蓝衣' }
  for (const [text, match] of [
    ['蓝衣', false],
    [' 青衣 ', true],
  ] as const) {
    rows[2] = { area: 'packing', outfit_mode: 'custom', outfit_custom: text }
    task.segments = applyTourPlan({
      settings: task.tourSettings,
      script: task.script,
      segments: task.segments,
      rows,
    })
    const result = direct()
    assert.equal(result.useFirstWardrobe, match)
    assert.equal(result.prompt.includes('【跨段服装】'), match)
    assert.ok(result.prompt.includes('本段唯一服装：' + text.trim() + '。'))
  }
  task.segments[0]!.file = null
  assert.equal(direct().useFirstWardrobe, false)
  for (const text of ['  只读这句。\n', '🧵'.repeat(7250)]) {
    task.segments[2]!.prompt_override = text
    identical(direct().prompt, text)
  }
  task.segments[2]!.prompt_override = '🧵'.repeat(7250) + '甲'
  assert.throws(direct, { code: 'JM_PROMPT_TOO_LONG' })
})

test('带看按服装实际文字比较，A/B/A 跨段复用，不吞内部空格，旧编码仍可回读', () => {
  const segment = (
    index: number,
    row: { tour: { outfit_mode: string; wardrobe?: string; outfit_custom?: string } },
  ) => ({ index, ...row })
  const segments = [
    segment(0, { tour: { outfit_mode: 'base', wardrobe: '蓝色  衬衫' } }),
    segment(1, { tour: { outfit_mode: 'custom', outfit_custom: '蓝色 衬衫' } }),
    segment(2, { tour: { outfit_mode: 'custom', outfit_custom: ' 蓝色  衬衫 ' } }),
  ]
  const result = planFirstSegmentWardrobe({
    segments,
    extractionId: 'ext_a',
    sourceSha256: 'source',
    platformVersionId: 'v1',
    now: '2026-12-26T00:00:00Z',
  })
  assert.deepEqual(result.usedIndexes, [2])
  assert.deepEqual(
    wardrobeUsages(result.segments).map((row) => [
      row.same_outfit,
      row.uses_first_segment_wardrobe,
      row.outfit_key,
    ]),
    [
      [false, false, 'custom:蓝色 衬衫'],
      [true, true, 'custom:蓝色 衬衫'],
    ],
  )
  const replaced = planReferenceChange({
    segments,
    role: 'wardrobe',
    mode: 'replace',
    tour: true,
    now: '2026-12-26T00:00:01Z',
  })
  assert.deepEqual(replaced.staleIndexes, [2])
})
