import { roundHalfEven, sentences, weightedCount } from '../balanced-segments.ts'
import { THEMES } from './catalog-areas.ts'
import { outfitsAt, styleOf } from './catalog-options.ts'
import type { TourThemeId } from './types.ts'
import { routeDestinations } from './routes.ts'

export function shotSeconds(seconds: number) {
  // Only odd eighths are exact binary ties between two hundredths.
  return Number.isInteger(seconds * 8) ? roundHalfEven(seconds, 2) : Number(seconds.toFixed(2))
}

const PAIRS: Record<string, Record<string, readonly string[]>> = {
  villa: {
    living: ['kitchen', 'terrace', 'study'],
    kitchen: ['terrace', 'living'],
    entry: ['living', 'study'],
    terrace: ['garden', 'living'],
    garden: ['terrace'],
    study: ['living', 'terrace'],
    golf: ['study'],
    billiards: ['living'],
    pool_inside: ['pool_edge', 'pool_seated'],
    pool_seated: ['pool_edge'],
    pool_edge: ['pool_seated'],
  },
  factory: {
    entrance: ['production', 'sample'],
    production: ['inspection', 'packing'],
    inspection: ['display', 'packing'],
    display: ['sample', 'packing'],
    packing: ['loading', 'display'],
    materials: ['sample', 'production'],
    sample: ['display', 'production'],
    loading: ['packing', 'display'],
  },
  yacht: {
    saloon: ['deck', 'dining'],
    deck: ['bow', 'upper'],
    upper: ['deck', 'bow'],
    bow: ['deck', 'marina'],
    marina: ['deck', 'saloon'],
    dining: ['saloon', 'deck'],
  },
  cruise: {
    lobby: ['lounge', 'promenade'],
    lounge: ['promenade', 'dining'],
    promenade: ['sunset', 'lounge'],
    cabin: ['lounge', 'promenade'],
    sunset: ['lounge', 'promenade'],
    dining: ['lounge', 'promenade'],
  },
  coast: {
    car_inside: ['boardwalk', 'car_exit'],
    car_exit: ['boardwalk', 'garden'],
    boardwalk: ['beach', 'garden', 'cafe'],
    beach: ['garden', 'boardwalk'],
    cafe: ['boardwalk', 'view'],
    marina: ['boardwalk', 'view'],
    garden: ['boardwalk', 'beach'],
    view: ['cafe', 'boardwalk'],
  },
  city: {
    street: ['park', 'cafe'],
    park: ['riverside', 'cafe'],
    riverside: ['park', 'cafe'],
    cafe: ['park', 'riverside'],
    bookstore: ['cafe', 'park'],
    market: ['park', 'cafe'],
    restaurant: ['park', 'cafe'],
    parking: ['park', 'riverside'],
  },
}

const WATER = new Set(['pool_inside', 'pool_seated', 'pool_edge'])

export function shotOptions(theme: string, area: string, outfit?: string): string[] {
  const areas = new Set((THEMES[theme as TourThemeId]?.areas ?? []).map((entry) => entry.id))
  const preferred = PAIRS[theme]?.[area] ?? []
  const candidates = [...new Set([...preferred, ...routeDestinations(theme, area)])]
  return candidates.filter((key) => {
    if (!areas.has(key) || key === area || key === 'car_inside') return false
    if (WATER.has(area) !== WATER.has(key)) return false
    return outfit === undefined || outfitsAt(key).includes(outfit)
  })
}

type BoundaryState = { cost: number; ends: number[] }

type BoundaryContext = {
  prefix: number[]
  total: number
  duration: number
  count: number
}

function bestBoundary(
  states: Map<string, BoundaryState>,
  used: number,
  end: number,
  context: BoundaryContext,
): BoundaryState | null {
  let best: BoundaryState | null = null
  for (let start = used - 1; start < end; start += 1) {
    const previous = states.get(`${used - 1}:${start}`)
    if (!previous) continue
    const seconds =
      (context.duration * (context.prefix[end]! - context.prefix[start]!)) / Math.max(1, context.total)
    if (seconds < 6) continue
    const cost = previous.cost + (seconds - context.duration / context.count) ** 2
    if (!best || cost < best.cost) best = { cost, ends: [...previous.ends, end] }
  }
  return best
}

function boundaryPartition(
  weights: number[],
  prefix: number[],
  total: number,
  duration: number,
  count: number,
): number[] | null {
  const states = new Map<string, BoundaryState>()
  states.set('0:0', { cost: 0, ends: [] })
  const context = { prefix, total, duration, count }
  for (let used = 1; used <= count; used += 1) {
    for (let end = used; end <= weights.length; end += 1) {
      const best = bestBoundary(states, used, end, context)
      if (best) states.set(`${used}:${end}`, best)
    }
  }
  return states.get(`${count}:${weights.length}`)?.ends ?? null
}

function groupsFrom(parts: string[], ends: number[]): string[] {
  const groups: string[] = []
  let start = 0
  for (const end of ends) {
    groups.push(parts.slice(start, end).join(''))
    start = end
  }
  return groups
}

export function partitionText(text: string, count: number, duration: number): string[] {
  const parts = sentences(text)
  if (count <= 1 || parts.length <= 1) return [text]
  const weights = parts.map((part) => weightedCount(part))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const prefix = [0]
  for (const weight of weights) prefix.push(prefix.at(-1)! + weight)
  for (let k = Math.min(count, parts.length); k > 1; k -= 1) {
    const ends = boundaryPartition(weights, prefix, total, duration, k)
    if (ends) {
      const groups = groupsFrom(parts, ends)
      if (groups.length === k) return groups
    }
  }
  return [text]
}

export function styleLine(theme: string, style: string): string {
  const row = styleOf(theme, style)
  return `整组场景风格：${row.title}。${row.description}。`
}
