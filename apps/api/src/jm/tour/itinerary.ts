import { THEMES, THEME_ORDER } from './catalog-areas.ts'
import { routeProfile } from './routes.ts'
import type { TourArea, TourThemeId } from './types.ts'

const THEME_WORDS: Record<TourThemeId, readonly string[]> = {
  villa: ['别墅', '客厅', '庭院', '厨房', '露台', '泳池', '书房'],
  yacht: ['游艇', '会客舱', '甲板', '船首', '飞桥'],
  cruise: ['游轮', '游船', '邮轮', '客舱', '迎宾大厅'],
  factory: ['工厂', '生产区', '生产车间', '生产线', '检验', '包装', '打包', '原料', '样品'],
  coast: ['海边', '海滨', '沙滩', '海岸', '海景', '海边步道'],
  city: ['公园', '街巷', '咖啡', '书店', '市集', '餐馆', '河岸', '滨水'],
}

const AREA_WORDS: Record<string, readonly string[]> = {
  living: ['客厅', '沙发'],
  garden: ['庭院', '花园', '泳池边', '绿地'],
  kitchen: ['厨房', '餐区', '做饭'],
  terrace: ['露台', '户外家具'],
  pool_inside: ['泳池内', '浅水区', '水中'],
  pool_seated: ['浅水座位', '池中坐'],
  pool_edge: ['池边他拍', '靠池边'],
  golf: ['高尔夫'],
  billiards: ['台球'],
  study: ['书房', '阅读角'],
  entry: ['门厅', '玄关'],
  marina: ['码头', '登艇'],
  saloon: ['会客舱', '游艇休闲区'],
  deck: ['后甲板', '甲板'],
  upper: ['上层', '飞桥', '上层甲板'],
  bow: ['船首'],
  dining: ['餐桌', '餐饮区', '餐厅'],
  lobby: ['迎宾大厅', '大厅'],
  lounge: ['休闲厅', '休息厅'],
  promenade: ['观景甲板'],
  cabin: ['客舱'],
  sunset: ['船尾', '观景平台'],
  production: ['生产区', '生产车间', '生产线'],
  inspection: ['检验区', '质检区', '检验'],
  display: ['展示区', '展厅', '展示'],
  packing: ['包装区', '打包区', '包装', '仓库'],
  entrance: ['入口', '门厅'],
  materials: ['原料区', '配件区', '原料'],
  sample: ['样品区', '研发桌', '样品'],
  loading: ['发货区', '发货', '装货'],
  car_inside: ['车内', '主驾驶'],
  car_exit: ['下车', '车外'],
  boardwalk: ['步道', '散步'],
  beach: ['沙滩'],
  cafe: ['咖啡'],
  view: ['海景座', '观景座位', '长椅'],
  park: ['公园', '草地', '树荫'],
  riverside: ['河岸', '滨水'],
  street: ['街巷', '街道'],
  bookstore: ['书店'],
  market: ['市集'],
  restaurant: ['餐馆'],
  parking: ['停车'],
}

const MOVING_WORDS = [
  '走到',
  '走向',
  '走进',
  '来到',
  '走去',
  '再到',
  '带你',
  '带大家',
  '接着去',
  '再去',
  '逛',
  '参观',
  '接下来',
  '转到',
  '换到',
  '跟我',
]

const SPECIAL_AVOID = new Set(['pool_inside', 'pool_seated', 'pool_edge', 'car_inside', 'car_exit'])

function hitsOf(text: string, words: readonly string[]): number {
  return words.reduce((sum, word) => sum + (text.includes(word) ? 1 : 0), 0)
}

export function detectTheme(text: string, preferred: TourThemeId, previous?: TourThemeId): TourThemeId {
  let best: TourThemeId = preferred
  let score = 0
  for (const theme of THEME_ORDER) {
    const count = hitsOf(text, THEME_WORDS[theme])
    if (count > score) {
      best = theme
      score = count
    }
  }
  if (score > 0) return best
  return previous ?? preferred
}

function areaMatches(text: string, area: TourArea): boolean {
  if (text.includes(area.title)) return true
  return (AREA_WORDS[area.id] ?? []).some((word) => text.includes(word))
}

export function pickArea(
  theme: TourThemeId,
  text: string,
  index: number,
  seen: ReadonlySet<string>,
): TourArea {
  const areas = THEMES[theme].areas
  const matched = areas.find((area) => areaMatches(text, area))
  if (matched) return matched
  const safe = areas.filter((area) => !SPECIAL_AVOID.has(area.id))
  const pool = safe.length > 0 ? safe : areas
  const unseen = pool.filter((area) => !seen.has(area.id))
  const candidates = unseen.length > 0 ? unseen : pool
  return candidates[index % candidates.length] ?? areas[0]!
}

export type RecommendedRoute = { start: string; end: string }

export function recommendRoute(theme: TourThemeId, text: string, duration: number): RecommendedRoute | null {
  if (!MOVING_WORDS.some((word) => text.includes(word)) && !/从.+?(?:到|去|往|转向)/u.test(text)) {
    return null
  }
  if (['全程留在', '一直留在', '只在一个场景', '不换区域'].some((word) => text.includes(word))) {
    return null
  }
  const located = THEMES[theme].areas
    .map((area) => {
      const position = areaMatches(text, area) ? text.indexOf(area.title) : findWordIndex(text, area.id)
      return { area, position }
    })
    .filter((entry) => entry.position >= 0)
    .sort((left, right) => left.position - right.position)
  const first = located[0]
  if (!first) return null
  const rest = located.slice(1)
  if (rest.length === 0) return null
  for (const candidate of [...rest].reverse()) {
    const profile = routeProfile(theme, first.area.id, candidate.area.id)
    if (profile && duration >= profile.min_seconds) {
      return { start: first.area.id, end: candidate.area.id }
    }
  }
  return null
}

function findWordIndex(text: string, areaId: string): number {
  let found = -1
  for (const word of AREA_WORDS[areaId] ?? []) {
    const at = text.indexOf(word)
    if (at >= 0 && (found < 0 || at < found)) found = at
  }
  return found
}
