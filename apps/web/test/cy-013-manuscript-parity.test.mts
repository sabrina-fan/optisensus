import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createInsertionDraft, draftPlanOf } from '../lib/manuscript-model.ts'
import type { ManuscriptAssetOption } from '../lib/manuscript-types.ts'

function picture(name: string): ManuscriptAssetOption {
  return {
    assetId: name,
    versionId: name + '-v2',
    name,
    kind: 'image',
    contentType: 'image/png',
    fileName: name + '.png',
  }
}

const bars = picture('bars')
const cat = picture('cat')
const timeline = { fps: 30, frameCount: 300 }
const automatic = createInsertionDraft('a', bars)

// CY-Studio 1.3.0 web/book-studio.js:710 and book_story.cut_list:280–294.
// Explicit screenshot cue beats a prior amount. 60 + 97 lands inside [150, 171).
test('CY-013 留空按截图提示定位并延至字幕结束，提交值与预览一致', () => {
  const cues = [
    { fromFrame: 0, toFrame: 45, text: '价格三十元' },
    { fromFrame: 60, toFrame: 120, text: '给大家看这张图' },
    { fromFrame: 150, toFrame: 171, text: '公园入口' },
  ]
  const plan = draftPlanOf(timeline, [automatic], [bars], cues)
  assert.equal(plan.error, null)
  assert.deepEqual(
    plan.segments.map((s) => [s.kind, s.fromFrame, s.toFrame]),
    [
      ['source', 0, 60],
      ['insertion', 60, 171],
      ['source', 171, 300],
    ],
  )
  assert.deepEqual(plan.insertions[0]?.input, {
    assetId: 'bars',
    versionId: 'bars-v2',
    atSeconds: 2,
    durationSeconds: 3.7,
  })
})

// book_story.py:13–23, 286–291. No explicit cue: use a monetary claim or 23%, capped at 6s.
test('CY-013 收益提示优先于比例位置，普通页码与评论截图不误触发', () => {
  const cues = [
    { fromFrame: 6, toFrame: 27, text: '打开第12页的评论截图' },
    { fromFrame: 30, toFrame: 45, text: '价格三十元' },
  ]
  const start = (text: string) =>
    draftPlanOf(timeline, [automatic], [bars], [...cues.slice(0, 1), { fromFrame: 30, toFrame: 45, text }])
      .insertions[0]?.startFrame
  assert.equal(start('价格三十元'), 30)
  assert.equal(start('销售额大约1,200'), 30)
  assert.equal(start('卖出了12本书'), 69)
  assert.equal(start('一块木板'), 69)
  assert.equal(
    draftPlanOf({ ...timeline, frameCount: 1200 }, [automatic], [bars]).insertions[0]?.startFrame,
    180,
  )
})

test('CY-013 逆序添加图片，显式 0、1、1.25 秒优先，播放顺序与素材版本对应', () => {
  const drafts = [
    createInsertionDraft('second', cat, '1.25'),
    { ...createInsertionDraft('first', bars, '1'), durationSeconds: '0.25' },
  ]
  const cues = [{ fromFrame: 0, toFrame: 60, text: '给大家看' }]
  const plan = draftPlanOf(timeline, drafts, [cat, bars], cues)
  assert.equal(plan.error, null)
  assert.deepEqual(
    plan.insertions.map((item) => [item.key, item.input.versionId, item.startFrame]),
    [
      ['second', 'cat-v2', 38],
      ['first', 'bars-v2', 30],
    ],
  )
  assert.deepEqual(
    plan.segments.filter((s) => s.kind === 'insertion').map((s) => [s.assetId, s.fromFrame, s.toFrame]),
    [
      ['bars', 30, 38],
      ['cat', 38, 135],
    ],
  )
  const zero = draftPlanOf(timeline, [createInsertionDraft('zero', bars, '0')], [bars])
  assert.equal(zero.insertions[0]?.startFrame, 0)
})
