import { JmError } from '../errors.ts'
import { THEMES } from './catalog-areas.ts'
import type { TourRouteProfile, TourThemeId } from './types.ts'

const LINKS: Record<string, readonly (readonly [string, string])[]> = {
  villa: [
    ['living', 'kitchen'],
    ['living', 'entry'],
    ['living', 'terrace'],
    ['terrace', 'garden'],
    ['living', 'study'],
  ],
  factory: [
    ['production', 'inspection'],
    ['production', 'packing'],
    ['inspection', 'display'],
    ['display', 'sample'],
    ['packing', 'loading'],
    ['materials', 'sample'],
  ],
  yacht: [
    ['saloon', 'deck'],
    ['saloon', 'dining'],
    ['deck', 'upper'],
    ['deck', 'bow'],
    ['deck', 'marina'],
  ],
  cruise: [
    ['lobby', 'lounge'],
    ['lounge', 'promenade'],
    ['lounge', 'dining'],
    ['cabin', 'lounge'],
    ['promenade', 'sunset'],
  ],
  coast: [
    ['boardwalk', 'view'],
    ['boardwalk', 'garden'],
    ['boardwalk', 'cafe'],
  ],
  city: [
    ['street', 'cafe'],
    ['street', 'bookstore'],
    ['park', 'riverside'],
  ],
}

const PASSAGES: Record<string, string> = {
  villa: '别墅内实际通道',
  factory: '厂房安全参观通道',
  yacht: '同一游艇安全步行通道',
  cruise: '同一游船客用通道',
  coast: '同一海滨安全步道',
  city: '同一街区人行通道',
}

const EXCLUDED = new Set(['pool_inside', 'pool_seated', 'pool_edge', 'car_inside', 'car_exit'])
const PASSAGE_NODE = '@passage'

function addLinks(network: Map<string, string[]>, theme: string, nodes: Set<string>): void {
  for (const [start, end] of LINKS[theme] ?? []) {
    if (!nodes.has(start) || !nodes.has(end)) continue
    if (!network.get(start)!.includes(end)) network.get(start)!.push(end)
    if (!network.get(end)!.includes(start)) network.get(end)!.push(start)
  }
}

function buildGraph(theme: string): Map<string, string[]> {
  const themeInfo = THEMES[theme as TourThemeId]
  const nodes = new Set((themeInfo?.areas ?? []).map((area) => area.id).filter((id) => !EXCLUDED.has(id)))
  const network = new Map<string, string[]>()
  for (const node of nodes) network.set(node, [])
  addLinks(network, theme, nodes)
  if (nodes.size === 0) return network
  const passageTargets = [...nodes].filter((node) => !(theme === 'yacht' && node === 'upper')).sort()
  network.set(PASSAGE_NODE, passageTargets)
  for (const node of nodes) {
    if (theme === 'yacht' && node === 'upper') continue
    network.get(node)!.push(PASSAGE_NODE)
  }
  return network
}

function findPath(network: Map<string, string[]>, start: string, end: string): string[] {
  if (!network.has(start) || !network.has(end) || start === end) return []
  const queue: string[][] = [[start]]
  const seen = new Set([start])
  while (queue.length > 0) {
    const route = queue.shift()!
    for (const node of network.get(route.at(-1)!) ?? []) {
      if (seen.has(node)) continue
      const candidate = [...route, node]
      if (node === end) return candidate
      if (candidate.length <= 3) {
        queue.push(candidate)
        seen.add(node)
      }
    }
  }
  return []
}

export function routeProfile(theme: string, start: string, end: string): TourRouteProfile | null {
  const route = findPath(buildGraph(theme), start, end)
  if (route.length === 0) return null
  const titles: Record<string, string> = { [PASSAGE_NODE]: PASSAGES[theme] ?? '实际通道' }
  for (const area of THEMES[theme as TourThemeId]?.areas ?? []) titles[area.id] = area.title
  const stairs = theme === 'yacht' && route.includes('upper')
  const minSeconds = Math.max(stairs ? 24 : 16, 16 + 4 * (route.length - 2))
  return {
    id: end,
    path: route,
    titles: route.map((node) => titles[node] ?? node),
    min_seconds: minSeconds,
    stairs,
    passage: PASSAGES[theme] ?? '实际通道',
    candidate: route.includes(PASSAGE_NODE),
  }
}

export function routeDestinations(theme: string, area: string): string[] {
  return (THEMES[theme as TourThemeId]?.areas ?? [])
    .map((entry) => entry.id)
    .filter((id) => routeProfile(theme, area, id) !== null)
}

export function routeOptions(theme: string, area: string): TourRouteProfile[] {
  return routeDestinations(theme, area)
    .map((end) => routeProfile(theme, area, end))
    .filter((profile): profile is TourRouteProfile => profile !== null)
}

export function validateRoute(
  theme: string,
  area: string,
  movement: string,
  endArea: string,
  seconds: number,
): string {
  if (movement !== 'stay' && movement !== 'walk') {
    throw new JmError('JM_TOUR_PLAN_INVALID', '本段活动范围无效')
  }
  if (movement === 'stay') return ''
  const info = routeProfile(theme, area, endArea)
  if (!info) {
    throw new JmError(
      'JM_TOUR_PLAN_INVALID',
      '请选择同一地点内可步行到达的区域；入水、上下车或跨地点移动请分段硬切',
    )
  }
  if (seconds < info.min_seconds) {
    throw new JmError(
      'JM_TOUR_PLAN_INVALID',
      `这条路线建议至少${info.min_seconds}秒，请选择较近终点、延长本段或留在本区域`,
    )
  }
  return endArea
}

type RouteTextInput = {
  theme: string
  area: string
  title?: string
  movement: string
  end_area?: string
  end_title?: string
}

function titleOf(theme: string, area: string): string {
  return THEMES[theme as TourThemeId]?.areas.find((entry) => entry.id === area)?.title ?? area
}

export function routeText(data: RouteTextInput): string {
  const startTitle = data.title ?? titleOf(data.theme, data.area)
  if (data.movement !== 'walk' || !data.end_area) return `${startTitle} · 区域内自然活动`
  const info = routeProfile(data.theme, data.area, data.end_area)
  if (info) return info.titles.join(' → ')
  return `${startTitle} → ${data.end_title ?? titleOf(data.theme, data.end_area)}`
}

export function routeAreasOf(input: {
  theme: string
  area: string
  movement: string
  end_area?: string
}): string[] {
  if (input.movement !== 'walk' || !input.end_area) return [input.area]
  const info = routeProfile(input.theme, input.area, input.end_area)
  if (!info) return [input.area]
  const nodes = info.path.filter((node) => node !== '@passage')
  return nodes.length > 0 ? nodes : [input.area]
}
