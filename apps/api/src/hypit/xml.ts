import { fail } from './errors.ts'

const MAX_SOURCE_CHARS = 1024 * 1024
const MAX_DEPTH = 24
const MAX_ELEMENTS = 4000
const NAME_START = /[A-Za-z_]/
const NAME_CHAR = /[A-Za-z0-9_.:-]/

type XmlAttr = {
  name: string
  value: string
  reference: boolean
}

export type XmlElement = {
  name: string
  attrs: Record<string, XmlAttr>
  children: XmlElement[]
  line: number
}

type XmlProcessing = {
  name: string
  value: string
}

export type XmlDocument = {
  processing: XmlProcessing[]
  root: XmlElement
}

type Cursor = {
  source: string
  index: number
  line: number
  elements: number
}

function touch(cursor: Cursor, count = 1): void {
  for (let step = 0; step < count; step += 1) {
    if (cursor.source[cursor.index] === '\n') cursor.line += 1
    cursor.index += 1
  }
}

function skipWhitespace(cursor: Cursor): void {
  while (cursor.index < cursor.source.length && /\s/u.test(cursor.source[cursor.index] ?? '')) touch(cursor)
}

function invalid(line: number, message: string): never {
  return fail('SVML_INVALID', `SVML 标记第 ${line} 行不合法：${message}`)
}

function readName(cursor: Cursor): string {
  if (!NAME_START.test(cursor.source[cursor.index] ?? '')) invalid(cursor.line, '缺少名称')
  let name = ''
  while (cursor.index < cursor.source.length && NAME_CHAR.test(cursor.source[cursor.index] ?? '')) {
    name += cursor.source[cursor.index]
    touch(cursor)
  }
  return name
}

function decodeEntities(raw: string): string {
  return raw
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

function readQuoted(cursor: Cursor): string {
  const quote = cursor.source[cursor.index] ?? '"'
  touch(cursor)
  let raw = ''
  while (cursor.index < cursor.source.length && cursor.source[cursor.index] !== quote) {
    raw += cursor.source[cursor.index]
    touch(cursor)
  }
  if (cursor.source[cursor.index] !== quote) invalid(cursor.line, '属性引号未闭合')
  touch(cursor)
  return decodeEntities(raw)
}

function readBraceValue(cursor: Cursor, line: number): string {
  touch(cursor)
  let raw = ''
  while (cursor.index < cursor.source.length && cursor.source[cursor.index] !== '}') {
    raw += cursor.source[cursor.index]
    touch(cursor)
  }
  if (cursor.source[cursor.index] !== '}') invalid(line, '引用花括号未闭合')
  touch(cursor)
  if (!/^[A-Za-z_][\w.:-]*$/u.test(raw)) invalid(line, `引用表达式不合法：${raw}`)
  return raw
}

function readBareValue(cursor: Cursor, line: number): { value: string; reference: boolean } {
  const first = cursor.source[cursor.index]
  if (first === '{') return { value: readBraceValue(cursor, line), reference: true }
  let raw = ''
  while (cursor.index < cursor.source.length && !/[\s/>]/u.test(cursor.source[cursor.index] ?? '')) {
    raw += cursor.source[cursor.index]
    touch(cursor)
  }
  if (raw.length === 0) invalid(line, '属性缺少值')
  return { value: raw, reference: false }
}

function readAttrValue(cursor: Cursor, line: number): { value: string; reference: boolean } {
  const first = cursor.source[cursor.index]
  if (first === '"' || first === "'") return { value: readQuoted(cursor), reference: false }
  return readBareValue(cursor, line)
}

function readAttrs(cursor: Cursor, attrs: Record<string, XmlAttr>): void {
  while (cursor.index < cursor.source.length) {
    skipWhitespace(cursor)
    const next = cursor.source[cursor.index]
    if (next === '>' || next === '/' || next === undefined) return
    const line = cursor.line
    const name = readName(cursor)
    skipWhitespace(cursor)
    if (cursor.source[cursor.index] !== '=') invalid(line, `属性 ${name} 缺少等号`)
    touch(cursor)
    skipWhitespace(cursor)
    if (attrs[name] !== undefined) invalid(line, `重复属性 ${name}`)
    const parsed = readAttrValue(cursor, line)
    attrs[name] = { name, value: parsed.value, reference: parsed.reference }
  }
  invalid(cursor.line, '开始标签未闭合')
}

function skipComment(cursor: Cursor): void {
  const startLine = cursor.line
  const end = cursor.source.indexOf('-->', cursor.index + 4)
  if (end < 0) invalid(startLine, '注释未闭合')
  touch(cursor, end + 3 - cursor.index)
}

function skipProcessing(cursor: Cursor, processing: XmlProcessing[]): void {
  const startLine = cursor.line
  const end = cursor.source.indexOf('?>', cursor.index + 2)
  if (end < 0) invalid(startLine, '处理指令未闭合')
  const body = cursor.source.slice(cursor.index + 2, end).trim()
  const gap = body.search(/\s/u)
  const name = gap < 0 ? body : body.slice(0, gap)
  const value = gap < 0 ? '' : body.slice(gap).trim()
  if (name.length === 0) invalid(startLine, '处理指令缺少名称')
  processing.push({ name, value })
  touch(cursor, end + 2 - cursor.index)
}

function closingTag(cursor: Cursor, expected: string): void {
  const line = cursor.line
  if (!cursor.source.startsWith('</', cursor.index)) invalid(line, '缺少结束标签')
  touch(cursor, 2)
  const name = readName(cursor)
  if (name !== expected) invalid(line, `结束标签 </${name}> 与 <${expected}> 不匹配`)
  skipWhitespace(cursor)
  if (cursor.source[cursor.index] !== '>') invalid(line, '结束标签未闭合')
  touch(cursor)
}

function parseElement(cursor: Cursor, depth: number): XmlElement {
  if (depth > MAX_DEPTH) invalid(cursor.line, '嵌套层级过深')
  cursor.elements += 1
  if (cursor.elements > MAX_ELEMENTS) invalid(cursor.line, '元素数量过多')
  const line = cursor.line
  if (cursor.source[cursor.index] !== '<') invalid(line, '缺少开始标签')
  touch(cursor)
  const name = readName(cursor)
  const attrs: Record<string, XmlAttr> = {}
  readAttrs(cursor, attrs)
  skipWhitespace(cursor)
  if (cursor.source[cursor.index] === '/') {
    touch(cursor)
    if (cursor.source[cursor.index] !== '>') invalid(line, '自闭合标签未闭合')
    touch(cursor)
    return { name, attrs, children: [], line }
  }
  if (cursor.source[cursor.index] !== '>') invalid(line, '开始标签未闭合')
  touch(cursor)
  const children = parseChildren(cursor, depth)
  closingTag(cursor, name)
  return { name, attrs, children, line }
}

function parseChildren(cursor: Cursor, depth: number): XmlElement[] {
  const children: XmlElement[] = []
  while (cursor.index < cursor.source.length) {
    if (cursor.source.startsWith('<!--', cursor.index)) {
      skipComment(cursor)
      continue
    }
    if (cursor.source.startsWith('</', cursor.index)) return children
    if (cursor.source[cursor.index] === '<') {
      children.push(parseElement(cursor, depth + 1))
      continue
    }
    touch(cursor)
  }
  invalid(cursor.line, '元素未闭合')
}

export function parseXml(source: string): XmlDocument {
  if (source.length > MAX_SOURCE_CHARS) invalid(1, '源文件超过大小上限')
  const cursor: Cursor = { source, index: 0, line: 1, elements: 0 }
  const processing: XmlProcessing[] = []
  let root: XmlElement | undefined
  while (cursor.index < source.length) {
    skipWhitespace(cursor)
    if (cursor.index >= source.length) break
    if (source.startsWith('<?', cursor.index)) {
      skipProcessing(cursor, processing)
      continue
    }
    if (source.startsWith('<!--', cursor.index)) {
      skipComment(cursor)
      continue
    }
    if (root !== undefined) invalid(cursor.line, '只允许一个根元素')
    root = parseElement(cursor, 0)
  }
  if (root === undefined) invalid(cursor.line, '缺少根元素')
  return { processing, root }
}

export function attrText(element: XmlElement, name: string): string | undefined {
  return element.attrs[name]?.value
}

export function attrRequired(element: XmlElement, name: string): string {
  const attr = element.attrs[name]
  if (attr === undefined) invalid(element.line, `<${element.name}> 缺少属性 ${name}`)
  return attr.value
}

export function attrRef(element: XmlElement, name: string): string {
  const attr = element.attrs[name]
  if (attr === undefined) invalid(element.line, `<${element.name}> 缺少引用属性 ${name}`)
  if (!attr.reference) invalid(element.line, `<${element.name}> 属性 ${name} 必须是引用`)
  return attr.value
}

export function attrRefOptional(element: XmlElement, name: string): string | undefined {
  const attr = element.attrs[name]
  if (attr === undefined) return undefined
  if (!attr.reference) invalid(element.line, `<${element.name}> 属性 ${name} 必须是引用`)
  return attr.value
}

export function attrOptionalNumber(element: XmlElement, name: string, min: number, max: number): number {
  const raw = attrText(element, name)
  if (raw === undefined) fail('SVML_INVALID', `<${element.name}> 缺少属性 ${name}`)
  const value = Number(raw)
  if (!Number.isFinite(value) || value < min || value > max) {
    fail('SVML_INVALID', `<${element.name}> 属性 ${name} 超出范围：${raw}`)
  }
  return value
}

export function attrRangePercent(element: XmlElement, name: string): number {
  const raw = attrRequired(element, name)
  const match = /^(\d+(?:\.\d+)?)%$/u.exec(raw)
  const value = Number(match?.[1])
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    fail('SVML_INVALID', `<${element.name}> 百分比属性 ${name} 不合法：${raw}`)
  }
  return value
}
