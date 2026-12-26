import type { StudioDraft, StudioCaption } from './studio-types.ts'
import { STUDIO_FPS } from './studio-constants.ts'

// CY-Studio @23c216bd book_story.py:112–150,220–230,256–305; book_free.py:129–171.
// Prefer an existing caption clock. Before a first lock we have only the submitted
// manuscript and the verified duration, so distribute complete sentences by length.
function captions(draft: StudioDraft, frames: number): StudioCaption[] {
  if (draft.locked?.captions.length) return draft.locked.captions
  const lines = draft.script.split(/(?<=[。！？!?；;])|\n+/u).filter((s) => s.trim())
  const total = lines.reduce((sum, s) => sum + Array.from(s).length, 0)
  let offset = 0
  return lines.map((text) => {
    const from = Math.round((frames * offset) / total)
    offset += Array.from(text).length
    return { text, from, to: Math.round((frames * offset) / total) }
  })
}

function boundaries(cues: StudioCaption[], frames: number, pace: number) {
  const points = [0]
  const rate = STUDIO_FPS * pace
  for (const cue of cues.slice(1)) {
    const last = points.at(-1)!
    const important = /第.{1,5}页|第.步|左边|中间|右边|往前翻|小黄车|这本书|直接点|商品资料/u.test(cue.text)
    const gap = cue.from - last
    const cut =
      gap >= rate * 1.48 || (gap >= 0.93 * STUDIO_FPS && (important || cue.to - last >= 2.82 * rate))
    if (cut && frames - cue.from >= STUDIO_FPS * 0.92) points.push(cue.from)
  }
  points.push(frames)
  const edges = [0]
  for (const end of points.slice(1)) {
    const start = edges.at(-1)!
    const length = end - start
    const count = length > 3.65 * rate ? Math.round(length / (2.45 * rate)) : 1
    for (let n = 1; n <= count; n++) edges.push(Math.round(start + (length * n) / count))
  }
  return edges
}

const kinds: [string, RegExp][] = [
  ['focus', /左边|右边|中间|这张表|这一栏|这一列|往前翻|往后翻|表格|看这里/u],
  ['page', /第.{1,5}页|这一页|书里这|翻到|图文|提示词|印刷|目录|第.{1,3}章/u],
  ['review', /没[有得]?流量|复盘|哪里出了|找不到原因|卖不出去|数据分析|评论区|看数据/u],
  ['phone', /左下角|小黄车|橱窗|发布|挂车|发视频|下单|开通|上架|账号/u],
  [
    'ai',
    /发给|输入|生成|写文案|写好|拍法|脚本|评论截图|商品资料|第一句话|AI工具|AI的玩法|使用AI|问AI|用AI写/iu,
  ],
  ['book', /这本|这套书|一本书|书里|图书|教的办法|看书|书上|翻书|带回去|实操指南|读完|照着书/u],
]
function kindOf(text: string, index: number, last: boolean) {
  if (!index) return 'hook'
  if (/左下角|下方链接/u.test(text) && text.includes('链接')) return 'end'
  if (last && /拍下|左下角|带回去|点开|下单|这本书|推荐给|这套书|小黄车|购买|入手|带回家/u.test(text))
    return 'end'
  return kinds.find(([, pattern]) => pattern.test(text))?.[0] ?? 'footage'
}

function visible(cue: StudioCaption) {
  const text = cue.text.replace(/^[，。？、！；：,.!?;:…~\s]+|[，。？、！；：,.!?;:…~\s]+$/gu, '')
  if (
    /[¥￥]\d|[零一二三四五六七八九十百千万两\d]+(?:多|余)?(?:单(?!位|品)|元(?!素|件)|块钱|笔订单|佣金)|(?:收益|收入|月销|销量|赚|卖出|成交额).{0,6}[零一二三四五六七八九十百千万两\d]/u.test(
      text,
    )
  )
    return ''
  return text
}

function emphasis(text: string, title: string) {
  const page = /第?([零一二三四五六七八九十百千万两\d]{1,6})页/u.exec(text)
  if (page) return '第' + page[1] + '页'
  const label = title.split(/[：:（(]/u)[0]!
  if (label && Array.from(label).length <= 10 && text.includes(label)) return label
  return (
    'AI宠物经济 宠物短视频 宠物视频 短视频带货 带货视频 猫粮 狗粮 宠物带货 评论截图 高频问题 商品资料 具体场景 商品橱窗 使用场景 用户问题 对应商品 养宠物 选品 痛点 拍摄剪辑 第一条视频 剪辑 拍摄 文案 脚本 不露脸 普通人 彩色印刷 左下角 小黄车 橱窗 下班以后 开头 流量 复盘 提示词 详细步骤 这张表 实操步骤 AI工具 这本书 一本书 豆包 剪映 DeepSeek AI'
      .split(' ')
      .find((word) => text.includes(word)) ?? ''
  )
}

function accents(cues: StudioCaption[], title: string, from: number, to: number) {
  return cues.slice(0, 8).flatMap((cue) => {
    const text = visible(cue)
    const key =
      emphasis(text, title) ||
      text
        .match(
          /一件代发|两种卖法|猫抓板|胸背带|尺码表|实际胸围|胸围|配音|开场|场景|镜头|翻到|评论区|关键词|下方链接|第一步|下一步|对比|操作步骤/gu,
        )
        ?.sort((a, b) => b.length - a.length)[0]
    if (!key || !text.includes(key)) return []
    const span = cue.to - cue.from
    const at =
      cue.from + Math.max(0, Math.min(span - 4, Math.round((span * text.indexOf(key)) / text.length)))
    return at >= from && at < to ? [[at - from, key]] : []
  })
}

function scene(
  index: number,
  timing: { from: number; to: number; last: boolean },
  cues: StudioCaption[],
  title: string,
) {
  const { from, to, last } = timing
  const text = cues.map(visible).filter(Boolean).join('，')
  const kind = kindOf(text, index, last)
  const cta = index && /(?:左下角|下方)(?:的)?(?:商品|购物)?链接/u.test(text) ? 'link' : ''
  const length = to - from
  const layout = { role: 'page', at: 0, hold: length, choices: ['page'] }
  const row = [
    index,
    length,
    kind,
    'page',
    Array.from(text).slice(0, 120).join(''),
    Array.from(emphasis(text, title)).slice(0, 24).join(''),
    cta,
    null,
    '书页',
    accents(cues, title, from, to),
    layout,
    null,
  ]
  return { index, kind, length, row }
}

export function storyboard(title: string, draft: StudioDraft, pace: number) {
  const frames = Math.ceil(draft.audio!.duration * STUDIO_FPS)
  const cues = captions(draft, frames)
  const edges = boundaries(cues, frames, pace)
  const all = edges.slice(1).map((to, index) => {
    const from = edges[index]!
    return scene(
      index,
      { from, to, last: to === frames },
      cues.filter((c) => c.to > from && c.from < to),
      title,
    )
  })
  const selected = new Set(Array.from({ length: 140 }, (_, i) => Math.round((i * (all.length - 1)) / 139)))
  for (const s of all.filter((s) => ['proof', 'focus', 'end', 'ai'].includes(s.kind)).slice(0, 40))
    selected.add(s.index)
  return {
    lengths: all.map((s) => s.length),
    rows: all.filter((s) => all.length <= 180 || selected.has(s.index)).map((s) => s.row),
  }
}
