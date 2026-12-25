import assert from 'node:assert/strict'
import test from 'node:test'
import { assertTourReadBack, tourSuccessNotice } from '../lib/narration-tour-actions.ts'
import {
  CUT_POLICY_OPTIONS,
  SOURCE_LABELS,
  TOUR_LOCKED_MESSAGE,
  TOUR_NO_PENDING_MESSAGE,
  applyTourSettingsField,
  ensureOption,
  latestOperation,
  optionLabel,
  planRowsForTheme,
  planRowsFromDetail,
  segmentNumbers,
  setTourPlanField,
  tourAreaOptions,
  tourEndAreaOptions,
  tourOutfitOptions,
  tourProductOptions,
  tourResultText,
  tourShotEndOptions,
  tourStyleOptions,
  tourThemeAreas,
  tourThemeOptions,
  type TourPlanRow,
} from '../lib/narration-tour-form.ts'
import {
  catalog,
  detail,
  operation,
  pacing,
  segment,
  settings,
  snapshot,
  version,
  writeResult,
} from './support/jm-007-tour-model-fixtures.mts'

function row(overrides: Partial<TourPlanRow> = {}): TourPlanRow {
  return {
    theme: 'factory',
    area: 'production',
    notes: '备注',
    camera: 'follow',
    outfit_mode: 'custom',
    outfit_custom: '蓝色工装',
    movement: 'walk',
    end_area: 'inspection',
    cut_policy: 'reframe',
    cut_reason: '需要说明',
    shot_end_area: 'inspection',
    ending_pose: 'standing',
    ...overrides,
  }
}

test('带看选项辅助函数覆盖目录与无目录回退', () => {
  assert.deepEqual(tourThemeOptions(null), [{ value: 'factory', label: '产品工厂' }])
  assert.deepEqual(tourThemeOptions(catalog), [{ value: 'factory', label: '产品工厂' }])
  assert.deepEqual(tourStyleOptions(null, 'factory'), [{ value: 'natural', label: '自然风格' }])
  assert.equal(tourStyleOptions(catalog, 'factory')[1]!.value, 'urban')
  assert.deepEqual(tourProductOptions(null), [{ value: 'auto', label: '按文案判断' }])
  assert.equal(tourProductOptions(catalog).length, 2)
  assert.equal(tourThemeAreas(catalog, 'factory').length, 3)
  assert.equal(tourAreaOptions(catalog, 'factory')[0]!.label, '生产区')
  assert.deepEqual(tourOutfitOptions(catalog, 'factory', 'production'), [
    { value: 'base', label: '基础工装' },
    { value: 'custom', label: '自定义服装' },
  ])
  assert.deepEqual(tourOutfitOptions(null, 'factory', 'missing'), [
    { value: 'base', label: 'base' },
    { value: 'custom', label: 'custom' },
  ])
  assert.deepEqual(tourEndAreaOptions(catalog, 'factory', 'production'), [
    { value: '', label: '留在起点区域' },
    { value: 'inspection', label: '检验区' },
    { value: 'packing', label: '包装区' },
  ])
  assert.deepEqual(tourShotEndOptions(catalog, 'factory', 'production'), [
    { value: '', label: '不设置第二镜区域' },
    { value: 'inspection', label: '检验区' },
  ])
  assert.deepEqual(tourShotEndOptions(null, 'factory', 'missing'), [{ value: '', label: '不设置第二镜区域' }])
  assert.deepEqual(ensureOption(CUT_POLICY_OPTIONS, 'continuous').length, 4)
  assert.deepEqual(ensureOption(CUT_POLICY_OPTIONS, 'legacy').at(-1), { value: 'legacy', label: 'legacy' })
  assert.deepEqual(ensureOption([], ''), [])
  assert.equal(optionLabel(CUT_POLICY_OPTIONS, 'reframe'), '同段换区域两镜')
  assert.equal(optionLabel([], 'raw'), 'raw')
})

test('planRowsFromDetail 与 planRowsForTheme 保留并重置片段编辑字段', () => {
  const detailValue = detail({ segments: [segment({ index: 0, area: 'production' })] })
  const rows = planRowsFromDetail(detailValue)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]!.notes, '')
  assert.equal(rows[0]!.movement, 'walk')
  assert.equal(rows[0]!.cut_reason, '')
  assert.deepEqual(planRowsFromDetail(null), [])
  const snapshotOnly = detail({ segments: [], snapshot: snapshot({ segments: [segment()] }) })
  assert.equal(planRowsFromDetail(snapshotOnly)[0]!.area, 'production')
  const reset = planRowsForTheme(
    [row({ area: 'unknown' }), row({ area: 'packing', cut_reason: '保留?' })],
    'factory',
    catalog,
  )
  assert.equal(reset[0]!.area, 'production')
  assert.equal(reset[1]!.area, 'packing')
  for (const item of reset) {
    assert.equal(item.theme, 'factory')
    assert.equal(item.movement, 'stay')
    assert.equal(item.end_area, '')
    assert.equal(item.shot_end_area, '')
    assert.equal(item.cut_policy, 'continuous')
    assert.equal(item.cut_reason, '')
    assert.equal(item.outfit_mode, 'base')
    assert.equal(item.outfit_custom, '')
  }
})

test('setTourPlanField 处理区域重置、动作、切镜策略与服装联动', () => {
  const base = [row()]
  const first = (field: Parameters<typeof setTourPlanField>[2], value: string) =>
    setTourPlanField(base, 0, field, value)[0]!
  const areaChanged = first('area', 'packing')
  assert.deepEqual(areaChanged, {
    ...row(),
    area: 'packing',
    movement: 'stay',
    end_area: '',
    shot_end_area: '',
    cut_policy: 'continuous',
    cut_reason: '',
    outfit_mode: 'base',
    outfit_custom: '',
  })
  assert.equal(first('movement', 'stay').end_area, '')
  assert.equal(first('movement', 'walk').end_area, 'inspection')
  const continuous = first('cut_policy', 'continuous')
  assert.equal(continuous.cut_reason, '')
  assert.equal(continuous.shot_end_area, '')
  assert.equal(first('cut_policy', 'long_action').shot_end_area, '')
  assert.equal(first('cut_policy', 'reframe').shot_end_area, 'inspection')
  assert.equal(first('outfit_mode', 'base').outfit_custom, '')
  assert.equal(first('outfit_mode', 'custom').outfit_custom, '蓝色工装')
  assert.equal(first('notes', '新备注').notes, '新备注')
  assert.equal(setTourPlanField(base, 1, 'notes', '不影响')[0]!.notes, '备注')
})

test('带看结果文案、操作摘要与设置字段更新保持类型安全', () => {
  assert.equal(segmentNumbers([]), '无')
  assert.equal(segmentNumbers([0, 2]), '第 1 段、第 3 段')
  assert.equal(
    tourResultText('optimize_pending', [1, 2], [0]),
    '仅优化未生成片段：更新 第 2 段、第 3 段；保持原样 第 1 段',
  )
  assert.equal(tourResultText('unknown_kind', [], []), 'unknown_kind：更新 无；保持原样 无')
  assert.equal(SOURCE_LABELS.save_plan, '保存带看路线')
  assert.equal(latestOperation(detail())!.sequence, 1)
  assert.equal(latestOperation(null), null)
  assert.equal(TOUR_LOCKED_MESSAGE, '本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留')
  assert.equal(TOUR_NO_PENDING_MESSAGE, '没有未生成的片段；已付费片段请预览后再决定是否重新制作')
  assert.equal(applyTourSettingsField(settings, 'extras', false).extras, false)
  assert.equal(applyTourSettingsField(settings, 'extras', 'true').extras, false)
  assert.equal(applyTourSettingsField(settings, 'route', 'auto').route, 'auto')
  assert.equal(applyTourSettingsField(settings, 'route', 'bad').route, 'theme')
  assert.equal(applyTourSettingsField(settings, 'outfit_policy', 'occasional').outfit_policy, 'occasional')
  assert.equal(applyTourSettingsField(settings, 'outfit_policy', 'bad').outfit_policy, 'base')
  assert.equal(applyTourSettingsField(settings, 'camera', 'selfie').camera, 'selfie')
  assert.equal(applyTourSettingsField(settings, 'camera', 'bad').camera, 'follow')
  assert.equal(applyTourSettingsField(settings, 'rhythm', 'short').rhythm, 'short')
  assert.equal(applyTourSettingsField(settings, 'rhythm', 'bad').rhythm, 'auto')
  assert.equal(applyTourSettingsField(settings, 'shot_pacing', 'continuous').shot_pacing, 'continuous')
  assert.equal(applyTourSettingsField(settings, 'shot_pacing', 'bad').shot_pacing, 'adaptive')
  assert.equal(applyTourSettingsField(settings, 'theme', 'other').theme, 'other')
  assert.equal(applyTourSettingsField(settings, 'style', 'urban').style, 'urban')
  assert.equal(applyTourSettingsField(settings, 'product', 'bed').product, 'bed')
  assert.equal(applyTourSettingsField(settings, 'product_details', '详情').product_details, '详情')
  assert.equal(applyTourSettingsField(settings, 'notes', '备注').notes, '备注')
})

test('assertTourReadBack 核对版本、操作历史与快照摘要', () => {
  const expected = writeResult()
  const history = {
    task_id: 'jm-task-1',
    enabled: true,
    route_version: 1,
    route_versions: [version],
    operations: [
      {
        ...operation,
        kind: 'optimize_pending',
        updated_segments: [1, 2],
        unchanged_segments: [0],
      },
    ],
  }
  assert.doesNotThrow(() => assertTourReadBack(expected, detail(), history))
  assert.throws(
    () => assertTourReadBack(expected, detail({ route_version: 2 }), history),
    /带看路线回读版本不一致/u,
  )
  assert.throws(
    () =>
      assertTourReadBack(expected, detail(), {
        ...history,
        operations: [{ ...history.operations[0]!, updated_segments: [0], unchanged_segments: [1, 2] }],
      }),
    /带看操作历史回读不一致/u,
  )
  assert.throws(
    () => assertTourReadBack(expected, detail({ snapshot: snapshot({ digest: 'other' }) }), history),
    /带看路线快照回读不一致/u,
  )
  assert.throws(
    () =>
      assertTourReadBack(expected, detail(), {
        ...history,
        operations: [
          {
            ...history.operations[0]!,
            after_snapshot: snapshot({ digest: 'other' }),
          },
        ],
      }),
    /带看路线快照回读不一致/u,
  )
})

test('tourSuccessNotice 生成保存与局部优化通知并可附带语速提示', () => {
  const result = writeResult()
  assert.equal(
    tourSuccessNotice('save_plan', result),
    '带看路线已保存（v1）：更新 第 2 段、第 3 段；保持原样 第 1 段；已回读核对',
  )
  assert.equal(
    tourSuccessNotice('optimize_pending', result, { ...pacing, warning: '目标时长偏短' }),
    '仅优化未生成段完成（v1）：更新 第 2 段、第 3 段；保持原样 第 1 段；已回读核对（目标时长偏短）',
  )
  assert.equal(
    tourSuccessNotice(
      'optimize_pending',
      { ...result, updatedSegments: [], unchangedSegments: [0, 1, 2] },
      { ...pacing, warning: '  ' },
    ),
    '仅优化未生成段完成（v1）：更新 无；保持原样 第 1 段、第 2 段、第 3 段；已回读核对',
  )
})
