import { catalogPath, request } from './asset-catalog-transport.ts'
import type { CatalogEntry, CatalogResult, CatalogScope } from './asset-catalog-types.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import { validateReferenceInput, type ReferenceDetail, type ReferenceInput } from './reference-entry-input.ts'

export { validateReferenceInput, type ReferenceDetail, type ReferenceInput }

function hasPrefix(value: unknown, prefix: string) {
  return typeof value === 'string' && value.startsWith(prefix)
}
function parse(body: JsonRecord): ReferenceDetail | undefined {
  const item = asRecord(body.reference)
  if (!item) return
  const { id, version, mediaVersion, ...data } = item
  if (!hasPrefix(id, 'cat_') || !hasPrefix(version, 'ref_')) return
  if (
    data.pendingVerification !== true ||
    !data.scope ||
    validateReferenceInput({ ...data, requestId: 'read' })
  )
    return
  if (data.mediaEntryId && (typeof mediaVersion !== 'string' || !mediaVersion)) return
  return item as ReferenceDetail
}
export function readReference(
  scope: CatalogScope,
  id: string,
  signal: AbortSignal,
): Promise<CatalogResult<ReferenceDetail>> {
  return request(
    catalogPath(scope.workspaceId, scope.workbench) + '/' + encodeURIComponent(id) + '/reference',
    signal,
    (body) => {
      const item = parse(body)
      return item?.id === id ? item : undefined
    },
  )
}
export async function saveReference(
  scope: CatalogScope,
  input: ReferenceInput,
  signal: AbortSignal,
): Promise<CatalogResult<ReferenceDetail>> {
  const message = validateReferenceInput(input)
  if (message) return { ok: false, message }
  return request(
    catalogPath(scope.workspaceId, scope.workbench) + '/references',
    signal,
    (body) => {
      const item = parse(body)
      return item?.referenceId === input.referenceId ? item : undefined
    },
    input,
  )
}

export function localMinute(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function referenceDraft(form: FormData, intent: { for: (input: unknown) => string }): ReferenceInput {
  const field = (key: string) => {
    const value = form.get(key)
    return typeof value === 'string' ? value.trim() : ''
  }
  const date = new Date(field('collectedAt'))
  const data = {
    title: field('title'),
    sourceLabel: field('sourceLabel'),
    summary: field('summary'),
    collectedAt: Number.isFinite(date.getTime()) ? date.toISOString() : '',
    scope: form.has('share') ? ('summary' as const) : ('private' as const),
    usage: field('usage'),
    pendingVerification: true,
    ...(field('text') ? { text: field('text') } : {}),
    ...(field('sourceUrl') ? { sourceUrl: field('sourceUrl') } : {}),
    ...(field('mediaEntryId') ? { mediaEntryId: field('mediaEntryId') } : {}),
  }
  const requestId = intent.for(data)
  return { ...data, requestId, referenceId: requestId }
}
export function referenceFields(record: ReferenceDetail) {
  return [
    ['核实状态', '待核实'],
    ['来源名称', record.sourceLabel],
    ['采集时间', localMinute(new Date(record.collectedAt)).replace('T', ' ')],
    ['使用范围', record.scope === 'summary' ? '允许另行发布摘要' : '仅自己可见'],
    [
      '用途',
      record.usage === 'analysis' ? '允许主动分析' : record.usage === 'reference' ? '仅作参考' : record.usage,
    ],
    ['分析摘要', record.summary],
    ['原始文案', record.text],
    ['来源链接', record.sourceUrl],
    ['媒体版本', record.mediaVersion],
    ['资料版本', record.version],
  ].filter((pair): pair is [string, string] => !!pair[1])
}

export function canAttachMedia(item: CatalogEntry) {
  return (
    item.managed &&
    item.canPublish &&
    item.rights?.reference &&
    (item.kind === 'image' || item.kind === 'video')
  )
}
