import { createHash } from 'node:crypto'
import { THEMES } from './catalog-areas.ts'
import { routeProfile } from './routes.ts'
import type { TourArea, TourThemeId } from './types.ts'

const topics: Record<TourThemeId, string> = {
  factory: '我的工厂 工厂 厂区 生产线 生产 制造 质检 仓库 发货 供应链',
  villa: '别墅 泳池 台球 书房',
  yacht: '游艇 私人船',
  cruise: '轮船 游船 邮轮',
  coast: '海边 沙滩 海滨 跑车 下车 滨海',
  city: '街角 街区 城市 公园 书店 市集 河边',
}
const cues: Record<string, string> = {
  pool_seated: '浅水坐 浅水区坐 池里坐 泳池坐拍 水中坐拍',
  pool_edge: '池边吧台 池内靠池边 泳池他拍 池外拍 池边台面',
  pool_inside: '泳池里 泳池内 水中自拍 水里自拍 池内自拍 浅水',
  car_exit: '下车 开车门',
  car_inside: '车内 主驾驶 坐在车里',
  golf: '高尔夫 挥杆',
  billiards: '台球',
  study: '书房 阅读',
  entry: '门厅 玄关',
  entrance: '入口 厂门 前台',
  sample: '研发 样品',
  production: '生产 制造 工序 缝制',
  inspection: '质检 检验 检查',
  materials: '原料 配件 材料',
  loading: '交接 装车 出货',
  packing: '包装 打包 发货 仓库',
  display: '产品 展示 用品',
  garden: '泳池边 池边 庭院',
  boardwalk: '海边散步 海滨步道 海边走',
  beach: '沙滩 海滩',
  cafe: '咖啡',
  park: '公园',
  bookstore: '书店',
  market: '市集',
  riverside: '河边 河岸',
  dining: '吃饭 吃东西 用餐 餐桌',
  restaurant: '餐馆 吃饭',
  kitchen: '厨房',
  living: '客厅',
  terrace: '露台',
  saloon: '会客舱 船舱',
  deck: '甲板 海风',
  promenade: '甲板 观景',
}
const activities = ['pool_seated', 'pool_edge', 'pool_inside', 'car_exit', 'golf', 'billiards']
const weak = ['生产', '制造', '质检', '发货', '供应链']
function occurrences(text: string, word: string) {
  if (!weak.includes(word)) return text.split(word).length - 1
  return (
    text.match(
      new RegExp(
        '(?:(?<!现)在|到|回到|走进|参观|看看|展示|这里是|这是|我的|从)[^，。；！？、]{0,6}' + word,
        'gu',
      ),
    )?.length ?? 0
  )
}
function preferenceBonus(id: TourThemeId, text: string) {
  if (['yacht', 'cruise'].includes(id) && /甲板|船舱|海风|舷窗/u.test(text)) return 16
  return id === 'villa' && text.includes('高尔夫') ? 18 : 0
}
export function detectTheme(text: string, preferred: TourThemeId, previous?: TourThemeId) {
  let theme = previous ?? preferred
  let best = 0
  for (const id of Object.keys(topics) as TourThemeId[]) {
    let score = topics[id]
      .split(' ')
      .reduce((sum, word) => sum + (2 + word.length) * occurrences(text, word), 0)
    if (id === preferred) score += preferenceBonus(id, text)
    if (score > best || (score > 0 && score === best && id === preferred)) {
      best = score
      theme = id
    }
  }
  return theme
}
export function explicitArea(text: string) {
  return Object.values(cues).some((words) => words.split(' ').some((word) => text.includes(word)))
}
function suggested(areas: TourArea[], text: string) {
  let best = 0,
    choice: TourArea | undefined
  for (const [id, words] of Object.entries(cues)) {
    const area = areas.find((a) => a.id === id)
    if (!area) continue
    const score = words.split(' ').reduce((n, w) => (text.includes(w) ? n + w.length + 2 : n), 0)
    if (score && activities.includes(id)) return area
    if (score > best) {
      best = score
      choice = area
    }
  }
  return choice
}
export function pickArea(
  theme: TourThemeId,
  text: string,
  index: number,
  seen: ReadonlySet<string>,
  seed?: number,
): TourArea {
  const areas = THEMES[theme].areas
  const match = suggested(areas, text)
  if (match) return match
  if (theme === 'city') {
    const relaxed = ['park', 'cafe', 'riverside', 'bookstore']
    const key = relaxed.find((id) => !seen.has(id)) ?? relaxed[index % 4]
    return areas.find((a) => a.id === key)!
  }
  const candidates = areas.filter(
    (a) => !seen.has(a.id) && !['pool_inside', 'pool_seated', 'pool_edge', 'car_exit'].includes(a.id),
  )
  if (seed !== undefined) {
    const rank = (area: TourArea) =>
      createHash('sha256').update([seed, index, area.id].join('|')).digest('hex')
    candidates.sort((a, b) => rank(a).localeCompare(rank(b)))
  }
  return candidates[0] ?? areas[index % areas.length]!
}

const routeNames: Record<string, string> = {
  production: '生产线 生产车间 生产区',
  packing: '包装区 打包区 包装车间 成品仓库 仓库',
  inspection: '质检区 检验区',
  display: '产品展示区 展厅 展示区',
  materials: '原料区 配件区',
  sample: '样品区 研发区',
  saloon: '游艇休闲区 游艇休息区 休闲区 休息区 会客舱 休闲舱 船舱',
  upper: '上层甲板 上层休闲区 飞桥',
  deck: '甲板层 后甲板 甲板看海 甲板',
  promenade: '观景甲板 甲板',
  lounge: '休息厅 休闲区 休息区',
  entrance: '入口区 前台 入口 厂门',
  garden: '泳池边 庭院 花园 池边',
  dining: '用餐 餐桌',
  restaurant: '餐馆',
}
function mentions(areas: TourArea[], text: string) {
  const found = areas.flatMap(({ id, title }) => {
    const names = [title, ...(routeNames[id] ?? cues[id] ?? '').split(' ').filter(Boolean)]
    const spans = names
      .map((name) => ({ id, at: text.indexOf(name), size: name.length }))
      .filter((v) => v.at >= 0)
    return spans.sort(order).slice(0, 1)
  })
  let end = 0
  return found.sort(order).filter((v) => {
    if (v.at < end) return false
    end = v.at + v.size
    return true
  })
}
function order(a: { at: number; size: number }, b: { at: number; size: number }) {
  return a.at - b.at || b.size - a.size
}

export function recommendRoute(theme: TourThemeId, text: string, duration: number) {
  if (/全程留在|一直留在|只在一个场景|不换区域/u.test(text)) return null
  if (
    !/走到|走向|走进|来到|走去|再到|然后到|带你|带大家|到旁边|接着去|再去|逛|参观|接下来|继续到|转到|换到|跟我|从.+(?:到|去|往|转向)/u.test(
      text,
    )
  )
    return null
  const [first, ...others] = mentions(THEMES[theme].areas, text)
  if (!first) return null
  for (const { id } of others.reverse()) {
    const path = routeProfile(theme, first.id, id)
    if (path && duration >= path.min_seconds) return { start: first.id, end: id }
  }
  return null
}
