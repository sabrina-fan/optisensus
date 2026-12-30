import { request, catalogPath } from './asset-catalog-transport.ts'
import type { CatalogScope, CatalogResult } from './asset-catalog-types.ts'
import type { ReferenceDetail } from './reference-entry-client.ts'
import { asRecord } from './identity-client.ts'
import type { ModelCapability } from './model-settings-types.ts'
import { sha256HexOf } from './upload-stream.ts'
import { draftBasePath, type DraftSaveInput } from './draft-model.ts'

export type Analysis = {
  state: string
  suggestion: string
  fee: string | null
  source: Pick<
    ReferenceDetail,
    'id' | 'version' | 'sourceLabel' | 'pendingVerification' | 'collectedAt' | 'mediaVersion'
  >
}
type Ticket = Pick<ModelCapability, 'modelId' | 'configVersion' | 'profileKey'> & {
  requestId: string
  projectId: string
  goal: string
  version: string
  confirmFee: true
}
export type Receipt = Ticket & { contentHash: string }
export type Order = Ticket & { content: string }
export type Selection = { reference: ReferenceDetail; profiles: ModelCapability[]; receipt?: Receipt }
export const goals = { topic: '选题', copy: '文案', storyboard: '分镜' }
const key = (id: string) => 'reference-analysis/' + id
function parseReceipt(item: Record<string, unknown>, version: string): Receipt | undefined {
  const { profileKey, modelId, configVersion, requestId, projectId, goal, contentHash } = item
  if (typeof profileKey !== 'string' || typeof modelId !== 'string' || typeof configVersion !== 'number')
    return
  if (typeof projectId !== 'string' || typeof requestId !== 'string' || typeof contentHash !== 'string')
    return
  if (typeof goal !== 'string' || !Object.hasOwn(goals, goal)) return
  return {
    profileKey,
    modelId,
    configVersion,
    requestId,
    projectId,
    goal,
    contentHash,
    version,
    confirmFee: true,
  }
}
function receiptFor(reference: ReferenceDetail): Receipt | undefined {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(key(reference.id)) ?? 'null')
    const item = asRecord(raw)
    if (!item || item.version !== reference.version || item.confirmFee !== true) return
    return parseReceipt(item, reference.version)
  } catch {
    return
  }
}
export function prepareSelection(
  result: CatalogResult<ReferenceDetail>,
  models: ModelCapability[],
): CatalogResult<Selection> {
  if (!result.ok) return result
  const reference = result.data
  if (reference.usage !== 'analysis' || (!reference.text && !reference.mediaEntryId))
    return { ok: false, message: '需要已授权分析的正文、图片或视频。链接仅作记录。' }
  const receipt = receiptFor(reference)
  const profiles = models.filter(
    (p) =>
      p.available &&
      p.authorization.authorized &&
      p.capabilities.includes('text.generate') &&
      (!reference.mediaEntryId || p.capabilities.includes('vision.analyze')),
  )
  if (!profiles.length && !receipt)
    return { ok: false, message: '没有可用于此资料的模型，请检查模型授权后重试。' }
  return { ok: true, data: { reference, profiles, ...(receipt ? { receipt } : {}) } }
}
function field(form: FormData, name: string) {
  const value = form.get(name)
  return typeof value === 'string' ? value.trim() : ''
}
export function makeOrder(selection: Selection, form: FormData): Order {
  const model = selection.profiles.find((p) => p.profileKey === form.get('profile'))
  if (!model || !form.has('confirmFee')) throw new Error('请确认模型及费用')
  const { modelId, configVersion, profileKey } = model
  return {
    modelId,
    configVersion,
    profileKey,
    version: selection.reference.version,
    projectId: field(form, 'project'),
    goal: field(form, 'goal'),
    content: field(form, 'content'),
    requestId: crypto.randomUUID(),
    confirmFee: true,
  }
}
function validSource(value: unknown, id: string, version: string) {
  const source = asRecord(value)
  return (
    source?.id === id &&
    source.version === version &&
    typeof source.sourceLabel === 'string' &&
    source.pendingVerification === true
  )
}
function parse(value: unknown, id: string, version: string) {
  const item = asRecord(value)
  if (!item || !validSource(item.source, id, version)) return
  if (
    typeof item.state !== 'string' ||
    typeof item.suggestion !== 'string' ||
    (item.fee !== null && typeof item.fee !== 'string')
  )
    return
  return item as Analysis
}
export function remember(id: string, order: Order) {
  const { content, ...ticket } = order
  const receipt = { ...ticket, contentHash: sha256HexOf(new TextEncoder().encode(content)) }
  try {
    sessionStorage.setItem(key(id), JSON.stringify(receipt))
  } catch {
    /* 当前页仍可查单 */
  }
  return receipt
}
export function forget(id: string) {
  try {
    sessionStorage.removeItem(key(id))
  } catch {
    /* 浏览器已禁止存储 */
  }
}
export function analyzeReference(
  scope: CatalogScope,
  id: string,
  order: Order | Receipt,
  signal: AbortSignal,
) {
  const mode = 'content' in order ? 'submit' : 'lookup'
  return request(
    catalogPath(scope.workspaceId, scope.workbench) + '/' + encodeURIComponent(id) + '/analysis',
    signal,
    (b) => parse(b.analysis, id, order.version),
    { ...order, mode },
  )
}
export function advice(item: Analysis) {
  const { sourceLabel, version, mediaVersion } = item.source
  return [
    item.suggestion,
    '',
    '参考来源　' + sourceLabel + ' · 待核实',
    '资料版本　' + version,
    ...(mediaVersion ? ['媒体版本　' + mediaVersion] : []),
  ].join('\n')
}
export function draftArgs(scope: CatalogScope, projectId: string, title: string, text: string) {
  return [
    draftBasePath(scope.workspaceId, scope.workbench, projectId),
    {
      title: '创作建议 · ' + title.slice(0, 40),
      text,
      references: [],
    },
  ] satisfies [string, DraftSaveInput]
}
export function historyLink(scope: CatalogScope, projectId: string) {
  return '/asset-catalog/analyze?' + new URLSearchParams({ ...scope, draftProjectId: projectId })
}
export function notice(result: CatalogResult<Analysis>) {
  if (!result.ok) return result.message + '。可查原单确认状态。'
  const { state, suggestion, fee } = result.data
  if (state === 'missing') return '暂未查到原单。请稍后再查，避免重复提交。'
  if (suggestion) return '建议已生成 · ' + (fee === null ? '费用待对账' : '费用 ¥' + fee)
  if (['failed', 'cancelled', 'succeeded'].includes(state)) return '未生成有效建议，请检查资料与模型。'
  return '结果尚未确定，请稍后查原单。'
}
