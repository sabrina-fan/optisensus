import { createHash } from 'node:crypto'
import { BookError } from './errors.ts'
import { LAYOUT_NAMES, listCreationStyles } from './creation-styles.ts'
import type {
  CreationMode,
  CreationPlan,
  CreationRequest,
  CreationResolveInput,
  CreationSourceSnapshot,
  CreationStyle,
  CreationStyleUse,
} from './creation-types.ts'

const styleHistoryLimit = 40
const layoutHistoryLimit = 8
const smartSeedRange = 50
const randomSeedRange = 2 ** 32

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
    batch === undefined
      ? matchPicked(
          input,
          ids.map((id) => map.get(id)!),
          seed,
        )
      : (batch - 1) % ids.length
  const style = map.get(ids[slot]!)!
  const reason =
    batch === undefined
      ? `结合历史使用和书稿内容从已选 ${ids.length} 款风格中匹配：${style.name}。`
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

function matchPicked(input: CreationResolveInput, styles: CreationStyle[], seed: string) {
  const ranked = styles.map((style, index) => ({
    index,
    used: input.history?.filter((row) => row.styleId === style.id).length ?? 0,
    fit: keywordScore(style, input.contextText ?? ''),
    tie: scoreOf(seed, style.id),
  }))
  return ranked.sort((a, b) => a.used - b.used || b.fit - a.fit || b.tie - a.tie)[0]!.index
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

function usageCounts(
  catalog: ReadonlyMap<string, CreationStyle>,
  uses: readonly (string | CreationStyleUse)[],
  layoutWindow = uses.length,
) {
  const layouts = new Map<string, number>()
  const styles = new Map<string, number>()
  for (const [index, use] of uses.entries()) {
    const { styleId, layoutName } = typeof use === 'string' ? { styleId: use, layoutName: undefined } : use
    styles.set(styleId, (styles.get(styleId) ?? 0) + 1)
    if (index >= layoutWindow) continue
    const name = layoutName ?? catalog.get(styleId)?.layoutName
    if (name) layouts.set(name, (layouts.get(name) ?? 0) + 1)
  }
  return { layouts, styles }
}

// 保留两种模式既有的种子与分值单位，按随机项的跨度折算版式偏好。
function automaticScore(style: CreationStyle, smart: boolean, text: string, random: number, recent: number) {
  const pointsPerRange = 4.2
  const repetition = recent * 2.3
  if (!smart)
    return { keyword: 0, score: random - Math.round((repetition * randomSeedRange) / pointsPerRange) }
  const keyword = keywordScore(style, text)
  const topic = style.layoutName === '成本小票' && /成本|差价|进货价/u.test(text) ? 14 : 0
  const nativePenalty = style.id.startsWith('BOOK-') ? 2 : 0
  const preference = topic - nativePenalty - repetition
  const score =
    keyword * 35 + (random % smartSeedRange) + Math.round((preference * smartSeedRange) / pointsPerRange)
  return { keyword, score }
}

function rankedPlan(
  input: CreationResolveInput,
  styles: readonly CreationStyle[],
  seed: string,
): CreationPlan {
  const catalog = styleMapOf(styles)
  const previous = usageCounts(catalog, input.history ?? [], layoutHistoryLimit)
  const current = usageCounts(catalog, input.batchUsed ?? [])
  const smart = input.request.mode === 'smart'
  const contextText = input.contextText ?? ''
  const scored = styles.map((style) => {
    const history = previous.styles.get(style.id) ?? 0
    const batch = current.styles.get(style.id) ?? 0
    const layoutUses = current.layouts.get(style.layoutName) ?? 0
    const recent = previous.layouts.get(style.layoutName) ?? 0
    const random = scoreOf(seed, `${input.request.mode}:${style.id}`)
    return { style, ...automaticScore(style, smart, contextText, random, recent), history, batch, layoutUses }
  })
  scored.sort(
    (a, b) =>
      a.layoutUses - b.layoutUses ||
      a.batch - b.batch ||
      Number(a.history > 0) - Number(b.history > 0) ||
      b.score - a.score ||
      a.history - b.history ||
      a.style.id.localeCompare(b.style.id),
  )
  const ranking = scored.map(({ style, score }) => ({ styleId: style.id, score }))
  const best = scored[0]!
  const style = best.style
  const reason = !smart
    ? `从全库 ${styles.length} 款可复现随机，优先本批少用版式和风格：${style.name}。`
    : best.keyword > 0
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
  const selection = { ...input, history: input.history?.slice(0, styleHistoryLimit) ?? [] }
  if (mode === 'pick') return pickPlan(selection, styles, seed)
  if (mode === 'random' || mode === 'smart') return rankedPlan(selection, styles, seed)
  if (mode === 'follow') return followPlan(input, seed)
  return freePlan(input, seed)
}
