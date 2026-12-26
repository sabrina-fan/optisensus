import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

// CY-Studio @23c216bd book_story.py:256–305, book_mix.py:93–128, book_free.py:149–180.
// Two equal 126-frame cues. Each exceeds 3.65 seconds even at pace 1.14.
// No footage, gallery, printed-page mapping, external assets or earlier films.
const rows = ['hook', 'footage', 'footage', 'footage'].map((kind, i) => [
  i,
  63,
  kind,
  'page',
  '今天天气很好',
  '',
  '',
  null,
  '书页',
  [],
  { role: 'page', at: 0, hold: 63, choices: ['page'] },
  null,
])

// Independent product vocabulary and fallback colours from book_styles.py:155–176,
// LibraryStyles.json:51,180,188 and StyleDirections.json:3. The public reservation
// determines which random input to replay, never the captured HTTP body.
const names: Record<string, string> = {
  ledger: '成本小票',
  prism: '摄影取景器',
  paper: '手写批注',
  stride: '问答气泡',
  swiss: '瑞士网格',
  comic: '漫画分镜',
  film: '电影胶片',
  blueprint: '蓝图制图',
  terminal: '终端指令',
  collage: '拼贴剪报',
  archive: '档案索引',
  kinetic: '动感大字',
  news: '快讯播报',
  magazine: '杂志封面',
  sticky: '缤纷便签',
  route: '路线导览',
  minimal: '极简留白',
  compare: '双栏对照',
  neon: '霓虹灯牌',
  sketch: '黑板粉笔',
}
const colors: Record<string, Record<string, string>> = {
  paper: {
    ink: '#23392d',
    base: '#23392d',
    paper: '#edf1e7',
    pop: '#c3d2c9',
    line: '#38684c',
    hot: '#7e9d8b',
  },
  comic: {
    ink: '#212535',
    base: '#212535',
    paper: '#faefca',
    pop: '#ebc8cc',
    line: '#ae2532',
    hot: '#ce7c84',
  },
  prism: {
    ink: '#302821',
    base: '#302821',
    paper: '#f3efe3',
    pop: '#dccbc3',
    line: '#895337',
    hot: '#b28f7d',
  },
  blueprint: {
    ink: '#102d53',
    base: '#102d53',
    paper: '#e3f4fc',
    pop: '#8eeeff',
    line: '#477780',
    hot: '#8eeeff',
  },
}
type Reserved = { home: string; partners: string[]; canvas: [number, number, number, number]; bpm: number }
export function assertFreeStoryboard(prefix: string, actual: string, seed: unknown, reservation: unknown) {
  const { home, partners, canvas, bpm } = reservation as Reserved
  assert.ok(names[home] && partners.every((key) => names[key]))
  const 主排版 = [home, names[home]]
  const 辅助版式候选 = Object.fromEntries(partners.map((key) => [key, names[key]]))
  const 本片统一配色 = colors[home] ?? {}
  assert.ok(!actual.includes('宿主限制'), '原词中没有宿主限制')
  assert.equal(主排版.length, 2)
  assert.notEqual(主排版[0], 'free')
  assert.equal(Object.keys(辅助版式候选).length, 4)
  const [推拉幅度, 切入帧, 动势延续, 重点停留] = canvas
  assert.ok(推拉幅度! >= -0.08 && 推拉幅度! <= 0.115)
  assert.ok(Number.isInteger(切入帧) && 切入帧! >= 3 && 切入帧! <= 12)
  assert.ok(动势延续! >= 0 && 动势延续! <= 1)
  assert.ok(重点停留! >= 0.38 && 重点停留! <= 0.85)
  assert.ok(
    [
      79, 82, 84, 88, 91, 92, 94, 96, 98, 100, 101, 103, 105, 107, 109, 110, 112, 113, 115, 116, 118, 119,
      120, 122, 125, 126, 128, 130, 132, 135,
    ].includes(bpm),
  )
  const original = JSON.stringify({
    书名: '合成图书',
    创作要求: '暖色"纸张"\n晨读𠀀',
    创作种子: seed,
    排版指导: { 主排版, 辅助版式候选, 本片统一配色, 本批和近期已用组合: [], 开场可断句原文: '' },
    节奏建议: { 推拉幅度, 切入帧, 动势延续, 重点停留 },
    本批序号: 1,
    避免重复这些构思: [],
    fps: 30,
    总镜头: 4,
    配乐BPM: bpm,
    分镜_序号_帧数_类别_素材类型_可上屏原话_关键词_引导_印刷页_素材线索_重读帧与词_排版选择_图解类别: rows,
  })
  const serialized = original
    .replace('"推拉幅度":0,', '"推拉幅度":0.0,')
    .replace('"动势延续":0,', '"动势延续":0.0,')
    .replace('"动势延续":1,', '"动势延续":1.0,')
  assert.equal(actual, serialized)
  const hash = (body: string) =>
    createHash('sha256')
      .update(prefix + body)
      .digest('hex')
  console.info(JSON.stringify({ original: hash(serialized), actual: hash(actual) }))
}

// Independent book_free.py:149–180,402 fixture, serialized once with Python
// json.dumps(ensure_ascii=False,separators=(',',':')). Runtime randomness is
// supplied separately by the public reservation, never parsed out of the model request.
export function assertNamedStoryboard(actual: string, seed: unknown, reservation: unknown, suffix: string) {
  const { canvas, bpm } = reservation as { canvas: [number, number, number, number]; bpm: number }
  const marker = '以下 JSON 为数据：\n'
  const prefix = actual.slice(0, actual.indexOf(marker) + marker.length)
  const fixture = {
    书名: '合成图书',
    创作要求: '手写批注，辅助摄影取景器',
    创作种子: '0123456789abcdef',
    排版指导: {
      主排版: ['paper', '手写批注'],
      辅助版式候选: { prism: '摄影取景器' },
      本片统一配色: {
        ink: '#23392d',
        base: '#23392d',
        paper: '#edf1e7',
        pop: '#c3d2c9',
        line: '#38684c',
        hot: '#7e9d8b',
      },
      本批和近期已用组合: [],
      开场可断句原文: '',
    },
    节奏建议: { 推拉幅度: 0.05, 切入帧: 6, 动势延续: 0.321, 重点停留: 0.59 },
    本批序号: 1,
    避免重复这些构思: [],
    fps: 30,
    总镜头: 4,
    配乐BPM: 91,
    分镜_序号_帧数_类别_素材类型_可上屏原话_关键词_引导_印刷页_素材线索_重读帧与词_排版选择_图解类别: rows,
  }
  const fixed = prefix + JSON.stringify(fixture)
  const hash = (value: string) => createHash('sha256').update(value).digest('hex')
  assert.equal(hash(fixed), 'd18b1b3bd288768e71fe92b0ddec7f1f77c1aacb0b967a832a1a9d53edb57e0e')
  assert.equal(hash(fixed + suffix), '0200b5d3250b2a00bcf6c0fa91ca38e4a3ffda97cb291835bf292417ba9aef2f')
  const [推拉幅度, 切入帧, 动势延续, 重点停留] = canvas
  const expected = JSON.stringify({
    ...fixture,
    创作种子: seed,
    节奏建议: { 推拉幅度, 切入帧, 动势延续, 重点停留 },
    配乐BPM: bpm,
  })
  assert.equal(
    actual,
    prefix +
      expected
        .replace('"推拉幅度":0,', '"推拉幅度":0.0,')
        .replace('"动势延续":0,', '"动势延续":0.0,')
        .replace('"动势延续":1,', '"动势延续":1.0,'),
  )
}
