import type { CatalogResult } from './asset-catalog-types.ts'
import type { ReferenceInput } from './reference-entry-input.ts'
import type { PreviewRow } from './reference-batch-preview.ts'
export { readReferenceFile } from './reference-batch-file.ts'
export { previewReferences, type PreviewRow } from './reference-batch-preview.ts'

type Save = (input: ReferenceInput, signal: AbortSignal) => Promise<CatalogResult<{ id: string }>>

export async function importReferences(
  rows: readonly PreviewRow[],
  save: Save,
  signal: AbortSignal,
  progress?: (completed: number) => void,
) {
  const result: PreviewRow[] = []
  let completed = 0
  for (const row of rows) {
    if (signal.aborted || !row.input || row.savedId) {
      result.push(row)
      continue
    }
    const saved = await save(row.input, signal)
    if (saved.ok) {
      const { line, fields, input } = row
      result.push({ line, fields, input, savedId: saved.data.id })
    } else result.push({ ...row, error: saved.message })
    if (!signal.aborted) progress?.(++completed)
  }
  return result
}

export function batchStatus(rows: readonly PreviewRow[]) {
  const saved = rows.filter((row) => row.savedId).length
  const ready = rows.filter((row) => row.input && !row.savedId)
  const invalid = rows.length - ready.length - saved
  const retry = ready.some((row) => row.error)
  const action = retry ? '仅重试失败行' : '确认导入'
  const summary = [
    `共 ${rows.length} 条`,
    `已保存 ${saved} 条`,
    retry ? `待重试 ${ready.length} 条` : `可导入 ${ready.length} 条`,
    `需修正 ${invalid} 条`,
  ].join('　')
  return { summary, action, count: ready.length, invalid }
}

export function rowDetails({ fields, input }: PreviewRow) {
  const entries = [
    ['摘要', fields.summary],
    ['来源', fields.sourceLabel],
    ['采集时间', fields.collectedAt],
    ['用途', input?.usage ?? fields.usage],
    ['来源链接', fields.sourceUrl],
    ['文案', fields.text],
    ['素材编号', fields.mediaEntryId],
  ] as const
  return entries.flatMap(([label, value]) => (value ? [label + ' · ' + value] : []))
}
