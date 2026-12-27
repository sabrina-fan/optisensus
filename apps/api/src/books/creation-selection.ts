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

function batchUsage(styles: readonly CreationStyle[], used: readonly string[]) {
  const map = styleMapOf(styles)
  const layoutCounts = new Map<string, number>()
  const batchCounts = new Map<string, number>()
  for (const styleId of used) {
    const name = map.get(styleId)?.layoutName
    if (name) layoutCounts.set(name, (layoutCounts.get(name) ?? 0) + 1)
    batchCounts.set(styleId, (batchCounts.get(styleId) ?? 0) + 1)
  }
  return { layoutCounts, batchCounts }
}

function rankedPlan(
  input: CreationResolveInput,
  styles: readonly CreationStyle[],
  seed: string,
): CreationPlan {
  const usedCounts = new Map<string, number>()
  for (const entry of input.history ?? []) {
    usedCounts.set(entry.styleId, (usedCounts.get(entry.styleId) ?? 0) + 1)
  }
  const smart = input.request.mode === 'smart'
  const { layoutCounts, batchCounts } = batchUsage(styles, input.batchUsed ?? [])
  const contextText = input.contextText ?? ''
  const scored = styles.map((style) => {
    const keyword = smart ? keywordScore(style, contextText) : 0
    const history = usedCounts.get(style.id) ?? 0
    const batch = batchCounts.get(style.id) ?? 0
    const layoutUses = layoutCounts.get(style.layoutName) ?? 0
    const random = scoreOf(seed, `${input.request.mode}:${style.id}`)
    const score = smart ? keyword * 35 + (random % 50) - history * 120 : random
    return { style, score, keyword, history, batch, layoutUses }
  })
  scored.sort(
    (a, b) =>
      a.layoutUses - b.layoutUses ||
      a.batch - b.batch ||
      b.score - a.score ||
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
  if (mode === 'pick') return pickPlan(input, styles, seed)
  if (mode === 'random' || mode === 'smart') return rankedPlan(input, styles, seed)
  if (mode === 'follow') return followPlan(input, seed)
  return freePlan(input, seed)
}
