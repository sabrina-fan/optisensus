import { listZipEntries, readZipEntry, ZipReadError } from './zip-reader.ts'
export type TableRow = { line: number; cells: string[]; error?: string }

function nodes(root: Document | Element, name: string) {
  return Array.from(root.getElementsByTagNameNS('*', name))
}

function xml(data: Uint8Array | undefined) {
  if (!data) throw new Error('工作簿缺少必要数据，请另存为 XLSX')
  const source = new TextDecoder('utf-8', { fatal: true }).decode(data)
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/iu.test(source)) throw new Error('不支持含外部声明的工作簿')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (nodes(doc, 'parsererror').length) throw new Error('工作簿 XML 格式错误')
  return doc
}

function checkLinks(doc: Document) {
  for (const rel of nodes(doc, 'Relationship')) {
    const target = rel.getAttribute('Target')?.trim()
    const mode = rel.getAttribute('TargetMode') ?? 'Internal'
    if (mode !== 'Internal' || !target || /^(?:[a-z][a-z0-9+.-]*:|\/\/)|\\/iu.test(target))
      throw new Error('工作簿含外部关系，请先移除外部链接')
  }
}

const maxExpanded = 16_000_000
function checkedDirectory(bytes: Uint8Array) {
  const entries = listZipEntries(bytes, 256)
  let total = 0
  const seen = new Set<string>()
  for (const { name, uncompressedSize } of entries) {
    const path = name.normalize('NFC').toLowerCase()
    if (
      !path ||
      path.includes('\0') ||
      /[\\:%]|^\/|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/u.test(path) ||
      seen.has(path)
    )
      throw new Error('工作簿包含无效或重复路径')
    if (/\.bin$|^xl\/externallinks\//u.test(path)) throw new Error('请移除宏、嵌入对象和外部关系')
    seen.add(path)
    total += uncompressedSize
    if (total > maxExpanded) throw new Error('工作簿解压后不得超过 16 MB')
  }
  return entries
}

async function readBook(bytes: Uint8Array) {
  const content = new Map<string, Uint8Array>()
  let remaining = maxExpanded
  for (const { name } of checkedDirectory(bytes)) {
    const data = await readZipEntry(bytes, name, Math.min(remaining, 6_000_000))
    if (!data) throw new Error('工作簿目录不完整')
    remaining -= data.byteLength
    if (/\.rels$/iu.test(name)) checkLinks(xml(data))
    content.set(name, data)
  }
  return content
}

function firstSheet(book: Document, links: Document) {
  const sheet = nodes(book, 'sheet')[0]
  const id = sheet && Array.from(sheet.attributes).find((a) => a.localName === 'id')?.value
  const link = nodes(links, 'Relationship').find((r) => r.getAttribute('Id') === id)
  const target = link?.getAttribute('Target')?.replace(/^\/xl\//u, '')
  if (!id || !target || !/^worksheets\/[a-zA-Z0-9_-]+\.xml$/u.test(target))
    throw new Error('未找到第一张工作表，请检查文件')
  return 'xl/' + target
}

function richText(root: Element) {
  return nodes(root, 't')
    .map((t) => t.textContent)
    .join('')
}

function cellText(cell: Element, strings: string[]) {
  if (nodes(cell, 'f').length) throw new Error('不支持公式，请粘贴为纯文本')
  const type = cell.getAttribute('t')
  const value = cell.getElementsByTagNameNS('*', 'v').item(0)?.textContent
  if (type === 'inlineStr') return richText(cell)
  if (value == null) return ''
  if (['str', 'd'].includes(type ?? '')) return value
  if (type === 's' && /^\d+$/u.test(value)) {
    const text = strings[Number(value)]
    if (text !== undefined) return text
  }
  throw new Error('单元格类型错误，请使用文本，采集时间须含时区')
}

function column(cell: Element, next: number) {
  const ref = cell.getAttribute('r')
  if (!ref) return { col: '', index: next }
  const col = /^([A-Z]{1,2})\d+$/u.exec(ref)?.[1]
  if (!col) return { col: '', index: 64 }
  let position = 0
  for (const letter of col) position = position * 26 + letter.charCodeAt(0) - 64
  return { col, index: position - 1 }
}

function rowCells(row: Element, strings: string[], line: number): TableRow {
  const cells: string[] = []
  for (const cell of nodes(row, 'c')) {
    const { col, index } = column(cell, cells.length)
    if (index >= 64 || cells[index] !== undefined) return { line, cells, error: '列号重复或超过 64 列' }
    try {
      cells[index] = cellText(cell, strings)
    } catch (error) {
      return {
        line,
        cells,
        error: col + '列：' + (error instanceof Error ? error.message : '单元格错误'),
      }
    }
  }
  return { line, cells }
}

function table(sheet: Document, strings: string[], maxRows: number) {
  const rows: TableRow[] = []
  let line = 0
  let chars = 0
  for (const row of nodes(sheet, 'row')) {
    const next = Number(row.getAttribute('r') ?? line + 1)
    if (!Number.isSafeInteger(next) || next <= line) throw new Error('工作表行号无效')
    line = next
    const parsed = rowCells(row, strings, line)
    chars += parsed.cells.reduce((size, cell) => size + cell.length, 0)
    if (chars > 5_000_000) throw new Error('工作表文本过大')
    if (parsed.error || parsed.cells.some((value) => value.trim())) rows.push(parsed)
    if (rows.length > maxRows + 1) throw new Error('每次最多导入 500 条资料')
  }
  return rows
}

export async function excelRows(bytes: Uint8Array, maxRows: number) {
  try {
    const data = await readBook(bytes)
    const book = xml(data.get('xl/workbook.xml'))
    const links = xml(data.get('xl/_rels/workbook.xml.rels'))
    const sheet = xml(data.get(firstSheet(book, links)))
    const strings = nodes(sheet, 'c').some((c) => c.getAttribute('t') === 's')
      ? nodes(xml(data.get('xl/sharedStrings.xml')), 'si').map(richText)
      : []
    return table(sheet, strings, maxRows)
  } catch (error) {
    if (error instanceof ZipReadError && error.kind === 'too-large')
      throw new Error('工作簿成员数量或解压大小超限')
    if (error instanceof ZipReadError || error instanceof TypeError)
      throw new Error('无法读取工作簿，请检查文件大小与格式')
    throw error
  }
}
