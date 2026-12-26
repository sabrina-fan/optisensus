import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildInsertions, insertionAssetKey } from '../src/manuscript/plan.ts'
import { proofread } from '../src/manuscript/proofread.ts'
import { buildSnapshot } from '../src/manuscript/snapshot.ts'
import { validateSource, validateTimeline } from '../src/manuscript/source.ts'
import type { ManuscriptAssetRef, RecognizeCue } from '../src/manuscript/types.ts'

const PACE =
  '清晨，我们在公园门口集合。沿着小路走到湖边，先听一听鸟叫，再看阳光落在水面上。回程经过一座小桥，别忘了带走自己的物品。'

function cue(id: string, fromFrame: number, toFrame: number, text: string): RecognizeCue {
  return { id, fromFrame, toFrame, text }
}

function image(assetId: string, versionId: string): ManuscriptAssetRef {
  return {
    assetId,
    versionId,
    name: assetId,
    kind: 'image',
    contentType: 'image/png',
    fileName: `${assetId}.png`,
    sha256: 'a'.repeat(64),
    byteSize: 128,
  }
}

test('自动校对只接受原版允许的单段短句，长句和跨段保留听写供人工复核', () => {
  const heard = PACE.replace('公园', '公圆')
  assert.deepEqual(proofread([cue('cue_1', 0, 180, heard)], PACE).autoTexts, [heard])
  const script = '今天去公园，\n看到一只猫。'
  const crossed = '今天去公圆看到一只猫'
  assert.deepEqual(proofread([cue('cue_1', 0, 90, crossed)], script).autoTexts, [crossed])
  const split = [cue('cue_1', 0, 40, '今天去公圆'), cue('cue_2', 40, 90, '看到一只猫')]
  assert.deepEqual(proofread(split, script).autoTexts, ['今天去公园，', '看到一只猫。'])
})

function filmTail() {
  const timeline = validateTimeline({ fps: 30, frameCount: 150 })
  const assets = new Map([
    [insertionAssetKey('ast_bars', 'av_bars_1'), image('ast_bars', 'av_bars_1')],
    [insertionAssetKey('ast_cat', 'av_cat_1'), image('ast_cat', 'av_cat_1')],
  ])
  const inputs = [
    { assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 4, durationSeconds: 0.4, label: '前一张' },
    { assetId: 'ast_cat', versionId: 'av_cat_1', atSeconds: 4.7, durationSeconds: 0.2, label: '后一张' },
  ]
  const source = validateSource({
    format: 'txt',
    fileName: '合成文案.txt',
    byteSize: 24,
    parsedBy: 'browser',
    text: '今天去公园，看到一只猫。',
  })
  return { source, timeline, inputs, assets }
}

test('只让最后一张插图贴合片尾，不依赖录入顺序', () => {
  const { timeline, inputs, assets } = filmTail()
  const single = buildInsertions(
    timeline,
    [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 4, durationSeconds: 0.5 }],
    assets,
  )
  assert.deepEqual(
    single.map((item) => [item.startFrame, item.endFrame]),
    [[120, 150]],
  )
  const reversed = buildInsertions(timeline, [...inputs].reverse(), assets)
  assert.deepEqual(
    reversed.map((item) => [item.startFrame, item.endFrame]),
    [
      [141, 150],
      [120, 132],
    ],
  )
})

test('片尾前两张插图按各自起止保存，再次打开帧界不变', () => {
  const { source, timeline, inputs, assets } = filmTail()
  const opened = buildSnapshot({
    source,
    timeline,
    cueInputs: [{ id: 'cue_1', fromFrame: 0, toFrame: 45, text: '今天去公圆' }],
    finalCues: [{ id: 'cue_1', text: '今天去公园。' }],
    insertionInputs: inputs,
    assets,
  })
  assert.equal(opened.snapshot.cues[0]?.text, '今天去公园。')
  assert.deepEqual(
    opened.snapshot.insertions.map((item) => [item.startFrame, item.endFrame]),
    [
      [120, 132],
      [141, 150],
    ],
  )
  const reopened = buildSnapshot({
    source,
    timeline,
    cueInputs: opened.snapshot.recognizedCues.map((item) => ({
      id: item.id,
      fromFrame: item.fromFrame,
      toFrame: item.toFrame,
      text: item.text,
    })),
    finalCues: opened.snapshot.cues.map((item) => ({ id: item.id, text: item.text })),
    insertionInputs: opened.snapshot.insertions.map((item) => ({
      id: item.id,
      assetId: item.asset.assetId,
      versionId: item.asset.versionId,
      atSeconds: item.atSeconds,
      durationSeconds: item.durationSeconds,
      label: item.label,
    })),
    assets,
  })
  assert.equal(reopened.snapshot.cues[0]?.text, '今天去公园。')
  assert.equal(reopened.snapshot.cues[0]?.edited, true)
  assert.deepEqual(reopened.plan, opened.plan)
  assert.deepEqual(
    reopened.snapshot.insertions.map((item) => [
      item.atSeconds,
      item.durationSeconds,
      item.startFrame,
      item.endFrame,
    ]),
    [
      [4, 0.4, 120, 132],
      [4.7, 0.2, 141, 150],
    ],
  )
})
