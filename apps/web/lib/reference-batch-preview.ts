import type { CatalogScope } from './asset-catalog-types.ts'
import type { SourceRow } from './reference-batch-file.ts'
import { validateReferenceInput, type ReferenceInput } from './reference-entry-input.ts'
import { sha256HexOf } from './upload-stream.ts'

export type PreviewRow = SourceRow & {
  input?: ReferenceInput
  savedId?: string
}

function privateInput(fields: SourceRow['fields'], api: CatalogScope): ReferenceInput {
  const { title, summary, sourceLabel, collectedAt, usage, sourceUrl, text, mediaEntryId } = fields
  const values = {
    title: title ?? '',
    summary: summary ?? '',
    sourceLabel: sourceLabel ?? '',
    collectedAt: collectedAt ?? '',
    usage: usage ?? 'reference',
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(text ? { text } : {}),
    ...(mediaEntryId ? { mediaEntryId } : {}),
  }
  // 按规范化后的内容标识同一资料，不依赖文件名、格式和行号。服务端按账号核验重放。
  const time = Date.parse(values.collectedAt)
  const identity = [api.workspaceId, api.workbench, { ...values, collectedAt: time }]
  const key = sha256HexOf(new TextEncoder().encode(JSON.stringify(identity)))
  return {
    ...values,
    scope: 'private',
    pendingVerification: true,
    requestId: 'batch:' + key,
    referenceId: 'ref:' + key,
  }
}

function missingFields(input: ReferenceInput) {
  const required = [
    ['title', '标题'],
    ['summary', '摘要'],
    ['sourceLabel', '来源'],
    ['collectedAt', '采集时间'],
  ] as const
  const missing = required.flatMap(([key, label]) => (input[key] ? [] : [label]))
  return missing.length ? '缺少' + missing.join('、') : null
}

export function previewReferences(
  rows: SourceRow[],
  api: CatalogScope,
  saved = new Map<string, string>(),
): PreviewRow[] {
  const seen = new Map<string, number>()
  return rows.map((row) => {
    if (row.error) return row
    const { scope, pendingVerification } = row.fields
    if (scope && !['private', '仅自己可见', '私有'].includes(scope))
      return { ...row, error: '批量导入仅支持私有资料' }
    if (pendingVerification && !['true', '是', '待核实'].includes(pendingVerification))
      return { ...row, error: '手动登记须标记为待核实' }
    const input = privateInput(row.fields, api)
    const error = missingFields(input) ?? validateReferenceInput(input)
    if (error) return { ...row, error }
    const other = seen.get(input.requestId)
    if (other) return { ...row, error: '与第 ' + other + ' 行重复' }
    seen.set(input.requestId, row.line)
    const savedId = saved.get(input.requestId)
    return savedId ? { ...row, input, savedId } : { ...row, input }
  })
}
