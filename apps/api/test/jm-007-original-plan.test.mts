import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyTourPlan } from '../src/jm/tour/plan.ts'
import { normalizeTourSettings } from '../src/jm/tour/settings.ts'
import { prepareTourCreate, prepareTourSegments } from '../src/jm/tour-task.ops.ts'

function requireText(value: unknown) {
  assert.ok(typeof value === 'string')
  return value
}

function plan(script: string, duration: number) {
  return prepareTourCreate({
    kind: 'tour',
    script,
    speed: 4,
    tourSettingsRaw: { route: 'auto' },
    segments: [{ text: script, duration, index: 1, status: 'draft', cost: 0, file: null }],
  }).segments
}

test('JM-007 逐句换景受全片镜头预算限制，明确跨主题才切段', () => {
  const first = '在工厂生产区。',
    second = '到海边沙滩上。'
  const result = plan(first + second, 30)
  assert.deepEqual(
    result.map((s) => [s.index, s.duration, s.text, (s.tour as Record<string, unknown>).area]),
    [
      [1, 15, first, 'production'],
      [2, 15, second, 'beach'],
    ],
  )
  assert.equal(plan(first + second, 20).length, 1)
  assert.equal(plan('在工厂生产区。走到检验区。', 30).length, 1)
})

function storyboard(
  settings: Record<string, unknown>,
  row: Record<string, unknown>,
  text = '第一句说完整。第二句说完整。',
) {
  const [segment] = applyTourPlan({
    settings: normalizeTourSettings(settings),
    rows: [row],
    script: text,
    segments: [{ index: 1, duration: 20, text }],
  })
  return requireText(segment!.prompt)
}
test('泳池内转池边按镜换机位，甲板走进会客舱按遮挡改变声场', () => {
  const pool = storyboard(
    { theme: 'villa' },
    { area: 'pool_inside', outfit_mode: 'pool_water', cut_policy: 'reframe', shot_end_area: 'pool_edge' },
  )
  assert.match(pool, /第二镜机位：【逐镜眼高平拍】镜头与人物当时的双眼等高/u)
  assert.match(
    pool,
    /0—10秒：[^“]*【本镜拍摄归属】仅本人持手机[^“]*，对应台词“第一句说完整。”。10—20秒：[^“]*【首要机位】仅由画外摄影者[^“]*，对应台词“第二句说完整。”。/u,
  )
  assert.ok(pool.includes('【逐镜环境声】第一镜：室外保留'))
  const boat = storyboard({ theme: 'yacht' }, { area: 'deck', movement: 'walk', end_area: 'saloon' })
  assert.ok(boat.includes('路线依次为：后甲板休闲区 → 游艇会客舱。'))
  assert.match(
    boat,
    /起点或本区域：室外保留.*开放甲板或码头.*终点区域：室内或封闭空间.*舱内柔和室内底声.*进入室内海风和车流自然变远变闷/u,
  )
})
test('产品自动分类和保护文本保留空格、换行、引号和表情，混合品类回退', () => {
  const notes = '  真实\n“甲”🧵  '
  const prompt = storyboard(
    { notes, extras: false, product_details: '  猫窝  ' },
    { area: 'packing', notes: '  场内  ' },
    '看包装。',
  )
  assert.ok(
    prompt.includes(
      '背景仅保留猫窝／宠物床的相关陈设：  猫窝  。符合实际用途的背景工序：布料裁片、缝制、填充、整理成型及外观检查；不使用食品加工设备。画面只有主人物出镜。',
    ),
  )
  assert.ok(prompt.includes('眼高平拍：' + notes + '；场内。'))
  assert.ok(
    storyboard({ product_details: '项圈' }, { area: 'display' }, '猫窝。').includes(
      '背景仅保留宠物用品综合展示的相关陈设：项圈。',
    ),
  )
})
test('受保护的用户词命中长规则时不缩写该规则，四舍六入五成双保留两位', () => {
  const prompt = storyboard({ notes: '真实拍摄质感' }, { area: 'packing' }, '看包装。')
  assert.ok(prompt.includes('【真实拍摄质感】整段是现实生活中用相机实拍的真人口播'))
  const text = '看包装。'
  const [segment] = applyTourPlan({
    settings: normalizeTourSettings({}),
    rows: [{ area: 'packing' }],
    script: text,
    segments: [{ index: 1, duration: 24, text }],
  })
  assert.ok(requireText(segment!.prompt).includes('按约0.12字/秒自然说完本段'))
})

test('JM-007 变更服装、日光和两层备注后重开，无改动保存保持原文', () => {
  const script = '看包装。'
  const original = plan(script, 5)
  const previousSettings = normalizeTourSettings({ route: 'auto' })
  const settings = normalizeTourSettings({ route: 'auto', style: 'warm', notes: '  光线\n保持  ' })
  const task = {
    script,
    speed: 4,
    id: 'synthetic-007',
    roundKey: 'round-2',
    wardrobe: '青色工装',
    segments: original,
  }
  const notes = '🧵'.repeat(1000)
  const changed = prepareTourSegments({
    task,
    nextScript: script,
    nextSpeed: 4,
    segments: original,
    previousSettings,
    nextSettings: settings,
    source: 'save_plan',
    segmentsChanged: false,
    plan: [{ area: 'packing', notes }],
  })
  const prompt = requireText(changed[0]!.prompt)
  assert.ok(prompt.includes('本段唯一服装：青色工装。'))
  assert.ok(prompt.includes('整条行程统一采用晴天下午的温和自然光线'))
  assert.ok(prompt.includes('眼高平拍：  光线\n保持  ；' + notes + '。'))
  const reopened = prepareTourSegments({
    task: { ...task, segments: changed },
    segments: changed,
    nextScript: script,
    nextSpeed: 4,
    previousSettings: settings,
    nextSettings: settings,
    source: 'save_plan',
    segmentsChanged: false,
  })
  assert.deepEqual(reopened, changed)
  assert.throws(() => storyboard({}, { area: 'packing', notes: notes + '字' }), /最多1000字/u)
})

test('JM-007 自动换景保留 9 秒前组和 8 秒末组边界，手动段不可拆', () => {
  const first = (n: number) => '工厂' + '甲'.repeat(n - 2) + '。'
  const last = (n: number) => '沙滩' + '乙'.repeat(n - 2) + '。'
  for (const [a, b, count] of [
    [8, 22, 1],
    [9, 21, 2],
    [22, 8, 2],
    [23, 7, 1],
  ] as const) {
    const rows = plan(first(a) + last(b), 30)
    assert.equal(rows.length, count)
    assert.equal(rows.map((s) => requireText(s.text)).join(''), first(a) + last(b))
  }
  const script = first(9) + last(21)
  const manual = prepareTourCreate({
    kind: 'tour',
    speed: 4,
    script,
    tourSettingsRaw: { route: 'auto' },
    segments: [{ index: 1, text: script, duration: 30, manual: true }],
  })
  assert.equal(manual.segments.length, 1)
})
