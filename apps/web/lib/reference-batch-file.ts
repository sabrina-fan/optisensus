import { asRecord } from './identity-client.ts'
import { excelRows, type TableRow } from './reference-batch-xlsx.ts'
export type SourceRow = { line: number; fields: Record<string, string>; error?: string }

const columns = new Map([
  ['标题', 'title'],
  ['摘要', 'summary'],
  ['来源', 'sourceLabel'],
  ['采集时间', 'collectedAt'],
  ['用途', 'usage'],
  ['使用范围', 'scope'],
  ['分析摘要', 'summary'],
  ['来源名称', 'sourceLabel'],
  ['原始文案', 'text'],
  ['来源链接', 'sourceUrl'],
  ['链接', 'sourceUrl'],
  ['文案', 'text'],
  ['素材编号', 'mediaEntryId'],
  ['待核实', 'pendingVerification'],
  ['范围', 'scope'],
])
for (const key of new Set(columns.values())) columns.set(key, key)
const maxRows = 500

const delimiter = (char: string | undefined) => char === ',' || char === '\n'
function csvCell(csv: string, start: number, row: TableRow) {
  let end = start
  if (csv[start] === '"') {
    end++
    while (end < csv.length) {
      if (csv[end] !== '"') end++
      else if (csv[end + 1] === '"') end += 2
      else {
        end++
        if (delimiter(csv[end])) return { end, value: csv.slice(start + 1, end - 1).replaceAll('""', '"') }
        row.error = 'CSV 引号格式错误'
        break
      }
    }
    if (end === csv.length) row.error = 'CSV 引号未闭合'
  }
  while (end < csv.length && !delimiter(csv[end])) {
    if (csv[end] === '"') row.error = 'CSV 引号格式错误'
    end++
  }
  return { end, value: csv.slice(start, end) }
}

function csvRows(text: string) {
  const rows: TableRow[] = []
  let line = 1
  let row: TableRow = { line, cells: [] }
  const csv = text.replace(/\r\n?/gu, '\n') + '\n'
  let start = 0
  while (start < csv.length) {
    if (row.cells.length >= 64) throw new Error('每行最多 64 列')
    const { end, value } = csvCell(csv, start, row)
    row.cells.push(value)
    for (let i = start; i <= end; i++) if (csv[i] === '\n') line++
    start = end + 1
    if (csv[end] === ',') continue
    if (row.cells.some((v) => v.trim()) || row.error) rows.push(row)
    if (rows.length > maxRows + 1) throw new Error('每次最多导入 500 条资料')
    row = { line, cells: [] }
  }
  return rows
}

function tableRows([header, ...rows]: TableRow[], exactWidth: boolean): SourceRow[] {
  if (!header || header.error) throw new Error(header?.error ?? '缺少表头')
  if (!rows.length) throw new Error('表头后没有资料')
  const keys = Array.from(header.cells, (name) => columns.get(name?.trim()))
  if (keys.includes(undefined)) throw new Error('表头含空列或未知字段，请按模板填写')
  if (new Set(keys).size !== keys.length) throw new Error('表头包含重复字段')
  return rows.map(({ line, cells, error }) => {
    if (error) return { line, fields: {}, error }
    if (cells.length > keys.length || (exactWidth && cells.length !== keys.length))
      return { line, fields: {}, error: '列数与表头不一致' }
    const fields: Record<string, string> = {}
    keys.forEach((key, i) => {
      const value = cells[i]?.trim()
      if (key && value) fields[key] = value
    })
    return { line, fields }
  })
}

function jsonRow(value: unknown, index: number): SourceRow {
  const line = index + 1
  const fail = (error: string) => ({ line, fields: {}, error })
  const record = asRecord(value)
  if (!record) return fail('每条资料应为 JSON 对象')
  const fields: Record<string, string> = {}
  const seen = new Set<string>()
  for (const [label, raw] of Object.entries(record)) {
    const key = columns.get(label.trim())
    if (!key) return fail('未知字段：' + label.slice(0, 40))
    if (seen.has(key)) return fail('重复字段：' + label)
    seen.add(key)
    if (key === 'pendingVerification' && typeof raw === 'boolean') fields[key] = String(raw)
    else if (typeof raw !== 'string') return fail(label + ' 应为文本')
    else if (raw.trim()) fields[key] = raw.trim()
  }
  return { line, fields }
}

function jsonRows(text: string) {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('JSON 格式错误，请检查引号、逗号和括号')
  }
  if (!Array.isArray(data)) throw new Error('请使用 JSON 对象数组')
  if (data.length > maxRows) throw new Error('每次最多导入 500 条资料')
  return data.map(jsonRow)
}

export async function readReferenceFile(file: File): Promise<SourceRow[]> {
  if (!file.size || file.size > 5_000_000) throw new Error('请选择非空且不超过 5 MB 的文件')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length !== file.size) throw new Error('文件读取不完整，请重试')
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (ext === 'xlsx') return tableRows(await excelRows(bytes, maxRows), false)
  if (ext !== 'csv' && ext !== 'json') throw new Error('请选择 CSV、XLSX 或 JSON 文件')
  const text = decode(bytes)
  const rows = ext === 'json' ? jsonRows(text) : tableRows(csvRows(text), true)
  if (!rows.length) throw new Error('文件中没有可导入的资料')
  return rows
}

function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('请将文件另存为 UTF-8')
  }
}
