import { createHash } from 'node:crypto'
import { BookError } from './errors.ts'
import { LAYOUT_NAMES, listCreationStyles } from './creation-styles.ts'
import type {
  CreationMode,
  CreationPlan,
  CreationRankingEntry,
  CreationRequest,
  CreationResolveInput,
  CreationSourceSnapshot,
  CreationStyle,
} from './creation-types.ts'

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function stableSeed(seedSource: string): string {
  return sha256Hex(seedSource).slice(0, 16)
}

function scoreOf(seed: string, label: string): number {
  return Number.parseInt(sha256Hex(`${seed}:${label}`).slice(0, 8), 16)
}

function requestBase(request: CreationRequest, seed: string) {
  return {
    mode: request.mode,
    seed,
    request: { ...request.original },
    ...(request.brief === undefined ? {} : { brief: request.brief }),
    ...(request.styleIds === undefined ? {} : { styleIds: [...request.styleIds] }),
    ...(request.batchId === undefined ? {} : { batchId: request.batchId }),
    ...(request.batchIndex === undefined ? {} : { batchIndex: request.batchIndex }),
  }
}

function styleMapOf(styles: readonly CreationStyle[]): Map<string, CreationStyle> {
  return new Map(styles.map((style) => [style.id, style]))
}

function pickPlan(input: CreationResolveInput, styles: readonly CreationStyle[], seed: string): CreationPlan {
  const ids = input.request.styleIds
  if (ids === undefined || ids.length < 1) {
    throw new BookError('BOOK_CREATION_STYLE_INVALID', '请从可用风格中选择 1 至 30 个不同风格。')
  }
  const map = styleMapOf(styles)
  if (ids.some((id) => !map.has(id))) {
    throw new BookError('BOOK_CREATION_STYLE_INVALID', '请从可用风格中选择 1 至 30 个不同风格。')
  }
  const batch = input.request.batchIndex
  const slot =
    batch === undefined ? scoreOf(seed, `pick:${ids.join('|')}`) % ids.length : (batch - 1) % ids.length
  const style = map.get(ids[slot]!)!
  const reason =
    batch === undefined
      ? `按本次请求种子从已选 ${ids.length} 款风格中匹配：${style.name}。`
      : `批量第 ${batch} 条按选择顺序轮换指定风格：${style.name}（第 ${slot + 1}/${ids.length} 款）。`
  return { ...requestBase(input.request, seed), ...styleFields(style), reason }
}

function styleFields(style: CreationStyle) {
  return {
    styleId: style.id,
    styleName: style.name,
    layout: style.layout,
    layoutName: style.layoutName,
  }
}

function rankingPlan(
  input: CreationResolveInput,
  styles: readonly CreationStyle[],
  seed: string,
): CreationPlan {
  const ranking = styles
    .map((style) => ({ styleId: style.id, score: scoreOf(seed, `random:${style.id}`) }))
    .sort((left, right) => right.score - left.score || left.styleId.localeCompare(right.styleId))
  const used = new Set(input.batchUsed ?? [])
  const chosenId = (ranking.find((entry) => !used.has(entry.styleId)) ?? ranking[0]!).styleId
  const style = styles.find((entry) => entry.id === chosenId)!
  return {
    ...requestBase(input.request, seed),
    ...styleFields(style),
    reason: `按本次请求种子从全库 ${styles.length} 款风格中可复现随机：${style.name}。`,
    ranking: ranking.map((entry) => ({ ...entry })),
  }
}

function keywordScore(style: CreationStyle, contextText: string): number {
  if (contextText.length === 0) return 0
  const lowered = contextText.toLowerCase()
  let hits = 0
  for (const tag of style.tags) {
    if (lowered.includes(tag.toLowerCase())) hits += 1
  }
  if (lowered.includes(style.name.toLowerCase())) hits += 1
  return hits
}

function smartPlan(
  input: CreationResolveInput,
  styles: readonly CreationStyle[],
  seed: string,
): CreationPlan {
  const usedCounts = new Map<string, number>()
  for (const entry of input.history ?? []) {
    usedCounts.set(entry.styleId, (usedCounts.get(entry.styleId) ?? 0) + 1)
  }
  const batchCounts = new Map<string, number>()
  for (const styleId of input.batchUsed ?? []) {
    batchCounts.set(styleId, (batchCounts.get(styleId) ?? 0) + 1)
  }
  const contextText = input.contextText ?? ''
  const scored = styles.map((style) => {
    const keyword = keywordScore(style, contextText)
    const history = usedCounts.get(style.id) ?? 0
    const batch = batchCounts.get(style.id) ?? 0
    const score = keyword * 35 + (scoreOf(seed, `smart:${style.id}`) % 50) - history * 120 - batch * 80
    return { style, score, keyword, history, batch }
  })
  const ranking: CreationRankingEntry[] = scored
    .map((entry) => ({ styleId: entry.style.id, score: entry.score }))
    .sort((left, right) => right.score - left.score || left.styleId.localeCompare(right.styleId))
  const best = scored
    .slice()
    .sort((left, right) => right.score - left.score || left.style.id.localeCompare(right.style.id))[0]!
  const style = best.style
  const reason =
    best.keyword > 0
      ? `结合书稿关键词命中 ${best.keyword} 项、历史使用 ${best.history} 次与本次种子匹配：${style.name}。`
      : `结合历史使用 ${best.history} 次与本次种子匹配：${style.name}。`
  return { ...requestBase(input.request, seed), ...styleFields(style), reason, ranking }
}

function followPlan(input: CreationResolveInput, seed: string): CreationPlan {
  const source: CreationSourceSnapshot | undefined = input.source
  if (source === undefined) {
    throw new BookError(
      'BOOK_CREATION_SOURCE_UNAVAILABLE',
      '这条历史成片缺少可用分镜或已移除，无法延续，请重新选择本书成片。',
    )
  }
  const layout = source.layout
  return {
    ...requestBase(input.request, seed),
    styleId: source.styleId,
    styleName: source.styleName,
    layout,
    layoutName: source.layoutName || LAYOUT_NAMES[layout],
    reason: `延续《${source.title}》的版式与切镜节奏，换用新配音与书页素材。`,
    source,
  }
}

function freePlan(input: CreationResolveInput, seed: string): CreationPlan {
  return {
    ...requestBase(input.request, seed),
    styleId: `FREE-${seed.slice(0, 8).toUpperCase()}`,
    styleName: '自由画布',
    layout: 0,
    layoutName: '自由画布',
    reason: `按自由创作要求生成白名单 TSX 片段：${input.request.brief ?? ''}`,
  }
}

export function resolveCreationPlan(input: CreationResolveInput): CreationPlan {
  const styles = input.styles ?? listCreationStyles()
  const seed = stableSeed(input.seedSource)
  const mode: CreationMode = input.request.mode
  if (mode === 'pick') return pickPlan(input, styles, seed)
  if (mode === 'random') return rankingPlan(input, styles, seed)
  if (mode === 'smart') return smartPlan(input, styles, seed)
  if (mode === 'follow') return followPlan(input, seed)
  return freePlan(input, seed)
}
