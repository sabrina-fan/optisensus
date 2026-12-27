import { asRecord } from './identity-client.ts'
import type {
  AppearanceCopyRequest,
  AppearanceCopyRow,
  ReferenceCropDraft,
  ReferenceHistoryEntry,
  ReferenceRole,
  ReferenceStatus,
  ReferenceTrimDraft,
  WardrobeUsage,
} from './jm-reference-types.ts'

export const REFERENCE_ROLE_LABELS: Readonly<
  Record<Exclude<ReferenceRole, 'location' | 'scene_image'>, string>
> = {
  person: '人物',
  product: '产品',
  wardrobe: '服装',
}

export function referenceRoleLabel(role: ReferenceRole): string {
  if (role === 'scene_image') return '场景选款'
  return role === 'location' ? '场地' : REFERENCE_ROLE_LABELS[role]
}

const ACCEPT_ATTRIBUTES: Readonly<Record<ReferenceRole, string>> = {
  person: 'video/mp4',
  scene_image: 'image/png,image/jpeg,image/webp',
  wardrobe: 'image/png,image/jpeg',
  product: 'image/png,image/jpeg,video/mp4',
  location: 'image/png,image/jpeg,video/mp4',
}

export function referenceAcceptAttribute(role: ReferenceRole): string {
  return ACCEPT_ATTRIBUTES[role]
}

export function emptyReferenceCropDraft(): ReferenceCropDraft {
  return { x: '', y: '', width: '', height: '' }
}

export function emptyReferenceTrimDraft(): ReferenceTrimDraft {
  return { start: '', duration: '' }
}

const INTEGER_PATTERN = /^-?\d+$/u
const DECIMAL_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/u

function parseIntegerText(raw: string): number | undefined {
  const text = raw.trim()
  if (!INTEGER_PATTERN.test(text)) return undefined
  const value = Number(text)
  return Number.isSafeInteger(value) ? value : undefined
}

function parseDecimalText(raw: string): number | undefined {
  const text = raw.trim()
  if (!DECIMAL_PATTERN.test(text)) return undefined
  const value = Number(text)
  return Number.isFinite(value) ? value : undefined
}

export type CropDraftResult =
  | { ok: true; value: { x: number; y: number; width: number; height: number } | null }
  | { ok: false; message: string }

type CropValues = { x: number; y: number; width: number; height: number }

function parseCropTexts(texts: readonly string[]): CropValues | undefined {
  const [x, y, width, height] = texts.map(parseIntegerText)
  if (x === undefined || y === undefined || width === undefined || height === undefined) return undefined
  return { x, y, width, height }
}

function cropBoundsMessage(values: CropValues): string | undefined {
  if (values.x < 0 || values.y < 0) return '裁切区域起点不能为负数'
  if (values.width <= 0 || values.height <= 0) return '裁切区域宽高必须大于 0'
  return undefined
}

export function parseReferenceCropDraft(draft: ReferenceCropDraft): CropDraftResult {
  const texts = [draft.x.trim(), draft.y.trim(), draft.width.trim(), draft.height.trim()]
  if (texts.every((text) => text === '')) return { ok: true, value: null }
  if (texts.some((text) => text === '')) {
    return { ok: false, message: '裁切区域需要同时填写起点与宽高，留空表示使用全图' }
  }
  const values = parseCropTexts(texts)
  if (!values) return { ok: false, message: '裁切区域坐标与宽高必须为整数' }
  const message = cropBoundsMessage(values)
  if (message) return { ok: false, message }
  return { ok: true, value: values }
}

export type TrimDraftResult =
  | { ok: true; value: { start: number; duration: number } | null }
  | { ok: false; message: string }

export function parseReferenceTrimDraft(draft: ReferenceTrimDraft): TrimDraftResult {
  const startText = draft.start.trim()
  const durationText = draft.duration.trim()
  if (startText === '' && durationText === '') {
    return { ok: true, value: null }
  }
  if (durationText === '') {
    return { ok: false, message: '裁短时长必须大于 0 秒' }
  }
  const duration = parseDecimalText(durationText)
  if (duration === undefined || duration <= 0) {
    return { ok: false, message: '裁短时长必须大于 0 秒' }
  }
  const start = startText === '' ? 0 : parseDecimalText(startText)
  if (start === undefined || start < 0) {
    return { ok: false, message: '裁短起点不能为负数，必须为有效秒数' }
  }
  return { ok: true, value: { start, duration } }
}

const COPY_MODES = new Set(['keep', 'base', 'custom', 'pool'])

export type AppearanceCopyBuildResult =
  | { ok: true; value: AppearanceCopyRequest }
  | { ok: false; message: string }

type AppearanceCopyOutfitMode = 'base' | 'custom' | 'pool'
type SelectedSegmentOutfit = { index: number; outfitMode: AppearanceCopyOutfitMode; outfitCustom: string }
type CopyRowResult = { ok: true; selection: SelectedSegmentOutfit | null } | { ok: false; message: string }

function parseCopyRow(row: AppearanceCopyRow, seen: Set<number>): CopyRowResult {
  if (!Number.isSafeInteger(row.segmentNumber) || row.segmentNumber < 2) {
    return { ok: false, message: '换装分段编号无效：仅可从第 2 段起调整服装' }
  }
  if (seen.has(row.segmentNumber)) {
    return { ok: false, message: '换装分段编号不能重复' }
  }
  seen.add(row.segmentNumber)
  if (!COPY_MODES.has(row.mode)) {
    return { ok: false, message: '换装分段服装模式不合法' }
  }
  if (row.mode === 'keep') return { ok: true, selection: null }
  const outfitMode = row.mode as AppearanceCopyOutfitMode
  if (outfitMode !== 'custom') {
    return { ok: true, selection: { index: row.segmentNumber, outfitMode, outfitCustom: '' } }
  }
  const outfitCustom = row.custom.trim()
  if (outfitCustom.length < 1 || outfitCustom.length > 1000) {
    return { ok: false, message: '自定义服装须填写1至1000字' }
  }
  return { ok: true, selection: { index: row.segmentNumber, outfitMode, outfitCustom } }
}

export function buildAppearanceCopyRequest(input: {
  name: string
  rows: readonly AppearanceCopyRow[]
}): AppearanceCopyBuildResult {
  const name = input.name.trim()
  if (name.length > 80) {
    return { ok: false, message: '换装副本名称不能为空，且不超过 80 个字符' }
  }
  const seen = new Set<number>()
  const selected: SelectedSegmentOutfit[] = []
  for (const row of input.rows) {
    const result = parseCopyRow(row, seen)
    if (!result.ok) return result
    if (result.selection) selected.push(result.selection)
  }
  selected.sort((left, right) => left.index - right.index)
  return { ok: true, value: { name: name.length === 0 ? null : name, segmentOutfits: selected } }
}

export function formatSegmentNumbers(indexes: readonly number[]): string {
  if (indexes.length === 0) return '无'
  const numbers = [...new Set(indexes)].sort((left, right) => left - right).map((index) => index + 1)
  const groups: number[][] = []
  for (const value of numbers) {
    const current = groups[groups.length - 1]
    if (current && value === (current[current.length - 1] ?? 0) + 1) current.push(value)
    else groups.push([value])
  }
  return groups.map((group) => `第 ${group.join('、')} 段`).join('，')
}

export function referenceStatusLabel(view: { status: ReferenceStatus; revision: number } | null): string {
  if (!view) return '未绑定'
  return view.status === 'removed' ? '已移除' : `已绑定 r${view.revision}`
}

export function referenceMutationNotice(
  role: ReferenceRole,
  result: { changed: boolean; replaced: boolean; taskVersion: number },
): string {
  const label = referenceRoleLabel(role)
  if (!result.changed) return `${label}参考未发生变化（v${result.taskVersion}）`
  return result.replaced
    ? `已替换${label}参考（v${result.taskVersion}）`
    : `已绑定${label}参考（v${result.taskVersion}）`
}

export function referenceRemoveNotice(role: ReferenceRole, taskVersion: number): string {
  return `已移除${referenceRoleLabel(role)}参考（v${taskVersion}）`
}

export function referenceResultSummary(result: {
  changed: boolean
  staleSegmentIndexes: readonly number[]
  unchangedSegmentIndexes: readonly number[]
}): string {
  if (!result.changed) return '未发生变化'
  return `受影响分段：${formatSegmentNumbers(result.staleSegmentIndexes)}；未受影响分段：${formatSegmentNumbers(result.unchangedSegmentIndexes)}`
}

type WardrobeStateLike = {
  enabled: boolean
  ready: boolean
  stale: boolean
  stale_reason?: string | null
  staleReason?: string | null
  source: unknown
  extraction: unknown
  usages: readonly { index: number; stale: boolean }[]
}

function staleReasonOf(state: WardrobeStateLike): string | null {
  if (state.stale_reason !== undefined) return state.stale_reason
  return state.staleReason ?? null
}

export function wardrobeStatusLabel(state: WardrobeStateLike): string {
  if (!state.enabled) return '未绑定首段视频'
  if (state.source === null || (!state.stale && !state.ready)) return '待提取首段上衣'
  if (state.stale && staleReasonOf(state) === 'first_segment_changed' && state.extraction === null) {
    return '首段视频已更换，待重新提取'
  }
  if (state.stale) return '需重算受影响分段'
  return '已就绪'
}

export function wardrobeStaleText(state: WardrobeStateLike): string | null {
  if (!state.enabled) return null
  if (state.source === null || (!state.stale && !state.ready)) return null
  if (state.stale && staleReasonOf(state) === 'first_segment_changed' && state.extraction === null) {
    return '首段视频已更换，待重新提取'
  }
  const staleIndexes = state.usages.filter((usage) => usage.stale).map((usage) => usage.index)
  if (staleIndexes.length > 0) return `需重算受影响分段：${formatSegmentNumbers(staleIndexes)}`
  return null
}

export function wardrobeNotice(input: { cacheHit: boolean; taskVersion: number }): string {
  return input.cacheHit
    ? `已命中首段上衣参考缓存（v${input.taskVersion}）`
    : `已提取首段上衣参考（v${input.taskVersion}）`
}

export function appearanceCopyNotice(input: { version: number }): string {
  return `已复制换装任务（v${input.version}）`
}

export function segmentOutfitLabel(mode: string, custom: string): string {
  if (mode === 'pool') return '服装池'
  if (mode === 'custom') return `自定义：${custom}`
  return '基础服装'
}

export function wardrobeUsageText(usage: WardrobeUsage): string {
  const same = usage.sameOutfit ? '同服装' : '不同服装'
  const uses = usage.usesFirstSegmentWardrobe ? '复用首段上衣参考' : '不复用首段上衣参考'
  const outfit = segmentOutfitLabel(usage.outfitMode, usage.outfitCustom)
  const stale = usage.stale ? ' · 需重算' : ''
  return `第 ${usage.index + 1} 段 · ${same} · ${uses} · ${outfit}${stale}`
}

export function segmentOutfitOf(segment: unknown): { outfitMode: string; outfitCustom: string } {
  const record = asRecord(segment)
  const tour = record ? asRecord(record.tour) : undefined
  const mode =
    tour && typeof tour.outfit_mode === 'string' && tour.outfit_mode.length > 0 ? tour.outfit_mode : 'base'
  const custom = tour && typeof tour.outfit_custom === 'string' ? tour.outfit_custom : ''
  return { outfitMode: mode, outfitCustom: custom }
}

export function referenceHistoryLabel(
  entry: Pick<
    ReferenceHistoryEntry,
    'event' | 'revision' | 'previousRevision' | 'sourceTaskId' | 'sourceRevision'
  >,
): string {
  if (entry.event === 'replaced') return `已替换（原 r${entry.previousRevision ?? '-'}）`
  if (entry.event === 'removed') return `已移除 r${entry.revision}`
  if (entry.event === 'copied_from') {
    return `复制自任务 ${entry.sourceTaskId ?? '-'} r${entry.sourceRevision ?? '-'}`
  }
  return `已绑定 r${entry.revision}`
}

export function appearanceRelationLabel(relation: string): string {
  return relation === 'copied_without_charge' ? '复制不计费（copied_without_charge）' : relation
}

export function promptHistoryReasonLabel(reason: string): string {
  if (reason === 'edit') return '自定义修改'
  if (reason === 'reset') return '恢复自动提示词'
  return reason
}

export function referenceReconfirmPendingText(staleSegmentIndexes: readonly number[]): string {
  if (staleSegmentIndexes.length === 0) return '所有未冻结分段均已确认当前参考'
  return `待重新确认分段：${formatSegmentNumbers(staleSegmentIndexes)}`
}

export function referenceReconfirmNotice(result: {
  changed: boolean
  taskVersion: number
  confirmedSegmentIndexes: readonly number[]
}): string {
  if (!result.changed) return `参考确认无需更新（v${result.taskVersion}）`
  return `已重新确认受影响分段：${formatSegmentNumbers(result.confirmedSegmentIndexes)}（v${result.taskVersion}）`
}
