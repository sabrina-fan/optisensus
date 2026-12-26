import { createHash, randomInt } from 'node:crypto'
import type { CreationRunRecord, FreeDirection } from './creation-types.ts'

// CY-Studio @23c216bd book_styles.py:155–176, book_mix.py:10–21. Names and compatible keys
// are model vocabulary. This workspace has no attached gallery.
const layouts: Record<string, [string, string, RegExp]> = {
  ledger: ['成本小票', 'compare archive swiss route', /差价|运费|利润|费用|成本|退货|进货价|结算/gu],
  prism: ['摄影取景器', 'paper film magazine minimal', /拍摄|拍照|特写|喷雾|喷头|商品图|镜头|画面/gu],
  paper: [
    '手写批注',
    'prism archive sketch sticky',
    /页码|书页|表格|选品表|这张表|第.{1,4}页|批注|划线|这一栏/gu,
  ],
  stride: [
    '问答气泡',
    'comic sticky compare paper',
    /为什么|怎么选|请问|评论区|有人问|怎么办|能不能|问我|有人说/gu,
  ],
  swiss: ['瑞士网格', 'compare news route minimal', /分类|清单|选品|关键词|第一个|第二个|三列|分开/gu],
  comic: ['漫画分镜', 'sticky stride compare kinetic', /沙发|猫抓板|拆家|抓坏|闹|乱抓|下巴|好笑|猫爪|咬/gu],
  film: [
    '电影胶片',
    'prism archive magazine paper',
    /我以前|回家|出门|那天|第一次|有一天|晚上|后来|记得|当时/gu,
  ],
  blueprint: [
    '蓝图制图',
    'prism route terminal sketch',
    /量一圈|尺码|胸围|胸背带|鞋带|直尺|尺寸|测量|围度|结构/gu,
  ],
  terminal: [
    '终端指令',
    'blueprint swiss neon route',
    /提示词|复制|粘贴|发给AI|输入|生成|指令|脚本|改写|AI工具/giu,
  ],
  collage: ['拼贴剪报', 'paper comic sticky magazine', /图片|拼起来|照片|素材|图文|几张|组合|几段/gu],
  archive: [
    '档案索引',
    'paper film minimal ledger',
    /案例|目录|印刷|资料|翻到|查一下|索引|章节|第.{1,3}章/gu,
  ],
  kinetic: ['动感大字', 'comic news swiss compare', /开头|第一句|第一秒|停下来|先别|注意|千万|开场|三秒/gu],
  news: ['快讯播报', 'swiss kinetic ledger terminal', /复盘|后台|数据|播放量|发布|发现|趋势|反馈|没流量/gu],
  magazine: ['杂志封面', 'paper minimal film collage', /这本书|书名|推荐|封面|产品|拿到手|外观|开箱/gu],
  sticky: [
    '缤纷便签',
    'comic paper stride collage',
    /记下来|记住|痛点|提醒|收藏|重点|误区|笔记|别忘|注意事项/gu,
  ],
  route: [
    '路线导览',
    'blueprint compare swiss paper',
    /流程|先把|然后|接下来|最后|步骤|第一步|第二步|操作|从头/gu,
  ],
  minimal: ['极简留白', 'magazine paper swiss prism', /简单|不用|日常|家里|清洁|除味|干净|新手|养猫|养狗/gu],
  compare: [
    '双栏对照',
    'swiss ledger route stride',
    /对比|区别|前后|左边|右边|对照|还是选|比一比|两种|不是.{0,8}而是/gu,
  ],
  neon: ['霓虹灯牌', 'terminal kinetic news prism', /账号|手机|小黄车|短视频|链接|点击|平台|挂车|上架/gu],
  sketch: [
    '黑板粉笔',
    'paper sticky blueprint route',
    /讲解|教你|示范|这道题|给你讲|举个例子|画一下|标记|原理|演示/gu,
  ],
}
// Fallback anchors (app/template/LibraryStyles.json:51,180,188 and StyleDirections.json:3),
// converted to the six contrast-adjusted channels in book_styles.py:237–258.
const swatches: Record<string, string[]> = {
  comic: ['#212535', '#212535', '#faefca', '#ebc8cc', '#ae2532', '#ce7c84'],
  paper: ['#23392d', '#23392d', '#edf1e7', '#c3d2c9', '#38684c', '#7e9d8b'],
  prism: ['#302821', '#302821', '#f3efe3', '#dccbc3', '#895337', '#b28f7d'],
  blueprint: ['#102d53', '#102d53', '#e3f4fc', '#8eeeff', '#477780', '#8eeeff'],
}

type Canvas = [number, number, number, number]
export type FreeReservation = {
  home: string
  partners: string[]
  recent: string[][]
  avoid: string[]
  bpm: number
  pace: number
  canvas: Canvas
}
type Prior = { home: string; partner: string; sequence: string; name: string; bpm: number; canvas: Canvas }
// The current free storyboard only offers page shots. Recover omitted scenes
// by index and apply the original visible partner rule before recording history.
export function partnerPages(visible: readonly boolean[], shots: FreeDirection['shots']) {
  const partners = new Set(
    shots.filter((s) => s.style === 'partner' || s.caption === 'partner').map((s) => s.scene),
  )
  const body = visible.flatMap((shown, index) => (shown ? [index] : []))
  if (body.length >= 2 && !body.some((index) => partners.has(index))) partners.add(body[0]!)
  return partners
}

export function pageSequence(visible: readonly boolean[], shots: FreeDirection['shots']) {
  const partners = partnerPages(visible, shots)
  return visible
    .map((_, index) => (partners.has(index) ? 'page+' : 'page'))
    .join(' ')
    .slice(0, 72)
}

function previousSequence(saved: unknown, shots?: { role: string; style: string; caption: string }[]) {
  if (typeof saved === 'string') return saved
  // Older exports have no record of which shots had visible text.
  return (shots ?? [])
    .map((s) => s.role + (s.style === 'partner' || s.caption === 'partner' ? '+' : ''))
    .join(' ')
    .slice(0, 72)
}

function previous(run: CreationRunRecord): Prior[] {
  if (run.mode !== 'free' || run.status === 'failed') return []
  const design = run.confirmation?.reservation as FreeReservation | undefined
  if (!design) return []
  const output = run.render?.output as
    | { name: string; partner: string; shots: { role: string; style: string; caption: string }[] }
    | undefined
  const sequence = previousSequence(run.confirmation?.pageSequence, output?.shots)
  return [
    {
      home: design.home,
      partner: output ? output.partner : design.partners[0]!,
      sequence,
      name: output ? output.name : '',
      bpm: design.bpm,
      canvas: design.canvas,
    },
  ]
}

const weights: Record<string, RegExp> = {
  paper: /第.{1,4}页.{0,8}表|选品表/u,
  blueprint: /胸背带|尺码图/u,
  comic: /猫抓板|抓沙发/u,
  prism: /喷雾|特写|商品图/u,
  ledger: /成本|进货价|差价/u,
  terminal: /提示词|复制粘贴/u,
}
function layoutScores(text: string) {
  const scores: Record<string, number> = {}
  for (const [key, [, , pattern]] of Object.entries(layouts)) {
    const words = text.match(pattern) ?? []
    const opening = Array.from(text).slice(0, 45).join('').match(pattern)
    scores[key] =
      Math.min(5, new Set(words).size) * 4 +
      Math.min(words.length, 9) * 1.2 +
      (opening ? 3 : 0) +
      (weights[key]?.test(text) ? 14 : 0)
  }
  scores.neon! *= 0.55
  if (/不是.{0,9}也不是|可我卖的是|其实卖的是|卖的却是/u.test(text)) scores.paper! += 15
  if (/我拿什么拍|拍什么|没.{0,4}怎么拍|看这张图/u.test(text)) scores.prism! += 12
  if (/怎么量|量胸围|围度|尺寸怎么/u.test(text)) scores.blueprint! += 10
  return scores
}

function random() {
  return randomInt(1_000_000) / 1_000_000
}
function direction(brief: string, text: string, current: Prior[], history: Prior[]) {
  const scores = layoutScores(text)
  const keys = Object.keys(layouts)
  const lead = keys.toSorted((a, b) => scores[b]! - scores[a]!)[0]!
  const preferred = keys
    .filter((key) => {
      const label = layouts[key]![0]
      return (
        brief.includes(label) && !['不要', '不用', '避免', '禁用'].some((no) => brief.includes(no + label))
      )
    })
    .sort((a, b) => brief.indexOf(layouts[a]![0]) - brief.indexOf(layouts[b]![0]))
  const related = layouts[lead]![1].split(' ')
  const ranked = keys.map((key) => {
    const fit = related.includes(key) ? Math.min(14, scores[lead]! * 0.44) : 0
    const penalty =
      current.filter((x) => x.home === key).length * 24 +
      history.slice(0, 10).filter((x) => x.home === key).length * 10
    return { key, rank: Math.min(32, scores[key]!) + fit - penalty + randomInt(33) / 10 }
  })
  const home = preferred[0] ?? ranked.sort((a, b) => b.rank - a.rank)[0]!.key
  const pairs = [...current, ...history.slice(0, 12)].filter((x) => x.home === home)
  const choices = layouts[home]![1].split(' ').map((key) => ({
    key,
    count: pairs.filter((x) => x.partner === key).length,
    tie: random(),
  }))
  const unused = choices.filter((x) => x.count === 0)
  const pool = unused.length ? unused : choices
  const partners = pool
    .sort((a, b) => a.count - b.count || scores[b.key]! - scores[a.key]! || a.tie - b.tie)
    .map((x) => x.key)
  return { home, partners: preferred[1] ? [preferred[1]] : partners }
}

// Only tempo metadata is sent. book_music.py:38–125, book_free.py:48–66.
const tempos = [
  110, 122, 91, 103, 113, 84, 128, 101, 107, 132, 96, 116, 119, 79, 125, 92, 98, 88, 135, 105, 120, 109, 82,
  115, 100, 126, 94, 130, 112, 118,
]
function tempo(cps: number, current: Prior[], history: Prior[]) {
  const target = Math.min(133, Math.max(84, 102 + (cps - 4.5) * 6 + 24 * random() - 12))
  return tempos
    .map((bpm) => ({
      bpm,
      active: current.filter((x) => x.bpm === bpm).length,
      used: history.slice(0, 15).filter((x) => x.bpm === bpm).length,
      distance: Math.abs(bpm - target) + random() * 15,
    }))
    .sort((a, b) => a.active - b.active || a.used - b.used || a.distance - b.distance)[0]!.bpm
}
function round(value: number) {
  return Math.round(value * 1000) / 1000
}
function rhythm(run: CreationRunRecord, neighbors: Prior[]) {
  const phase =
    createHash('sha256')
      .update(run.batchId ?? String(run.plan.seed))
      .digest()
      .readUIntBE(0, 3) % 360
  const angle = run.batchId ? ((run.batchIndex ?? 1) - 1) * 137.508 : 360 * random()
  const scales = [0.195, 9, 1, 0.47]
  const options = Array.from({ length: 24 }, () => {
    const canvas: Canvas = [
      round(random() * 0.195 - 0.08),
      randomInt(3, 13),
      round(((phase + angle + random() * 52 + 334) % 360) / 360),
      round(0.38 + random() * 0.47),
    ]
    const distance = Math.min(
      ...neighbors.map((n) => canvas.reduce((sum, v, i) => sum + ((v - n.canvas[i]!) / scales[i]!) ** 2, 0)),
    )
    return { canvas, distance }
  })
  return options.sort((a, b) => b.distance - a.distance)[0]!.canvas
}

export function reserveDesign(
  run: CreationRunRecord,
  runs: CreationRunRecord[],
  text: string,
  duration: number,
): FreeReservation {
  const others = runs.filter((r) => r.id !== run.id)
  const current = others.filter((r) => run.batchId && r.batchId === run.batchId).flatMap(previous)
  const history = others
    .filter((r) => !run.batchId || r.batchId !== run.batchId)
    .flatMap(previous)
    .slice(0, 40)
  const recent = [...current, ...history.slice(0, 8)]
  const cps = Array.from(text).length / duration
  return {
    ...direction(typeof run.plan.brief === 'string' ? run.plan.brief : '', text, current, history),
    recent: recent.slice(0, 12).map((x) => [x.home, x.partner, x.sequence]),
    avoid: recent
      .map((x) => x.name)
      .filter(Boolean)
      .slice(0, 30),
    pace: round(Math.max(0.85, Math.min(1.14, 1 + (4.4 - cps) * 0.022 + random() * 0.17 - 0.085))),
    bpm: tempo(cps, current, history),
    canvas: rhythm(run, [...current, ...history.slice(0, 6)]),
  }
}

export function layoutGuide(plan: FreeReservation) {
  const colors = swatches[plan.home]
  const [ink, base, paper, pop, line, hot] = colors ?? []
  return {
    主排版: [plan.home, layouts[plan.home]![0]],
    辅助版式候选: Object.fromEntries(plan.partners.map((key) => [key, layouts[key]![0]])),
    本片统一配色: colors ? { ink, base, paper, pop, line, hot } : {},
    本批和近期已用组合: plan.recent,
    开场可断句原文: '',
  }
}
