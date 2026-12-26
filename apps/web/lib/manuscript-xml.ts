type XmlElement = {
  name: string
  local: string
  pageBreak?: boolean
  children: XmlChild[]
}

type XmlChild = XmlElement | string

class XmlParseError extends Error {
  override readonly name = 'XmlParseError'
}

function fail(): never {
  throw new XmlParseError('XML 解析失败')
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

function entityValue(entity: string): string {
  const named = NAMED_ENTITIES[entity]
  if (named !== undefined) return named
  let code: number
  if (entity.startsWith('#x')) code = Number.parseInt(entity.slice(2), 16)
  else if (entity.startsWith('#')) code = Number.parseInt(entity.slice(1), 10)
  else fail()
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) fail()
  return String.fromCodePoint(code)
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g, (_match, entity: string) =>
    entityValue(entity),
  )
}

function checkRawEntities(text: string): void {
  if (/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)/u.test(text)) fail()
}

function skipMarkup(content: string, start: number): { text?: string; end: number } {
  if (content.startsWith('<!--', start)) {
    const close = content.indexOf('-->', start + 4)
    if (close < 0) fail()
    return { end: close + 3 }
  }
  if (content.startsWith('<?', start)) {
    const close = content.indexOf('?>', start + 2)
    if (close < 0) fail()
    return { end: close + 2 }
  }
  if (content.startsWith('<![CDATA[', start)) {
    const close = content.indexOf(']]>', start + 9)
    if (close < 0) fail()
    return { text: content.slice(start + 9, close), end: close + 3 }
  }
  if (content.startsWith('<!', start)) fail()
  return { end: start }
}

function readText(content: string, start: number): { text: string; end: number } {
  const next = content.indexOf('<', start)
  const end = next < 0 ? content.length : next
  const raw = content.slice(start, end)
  checkRawEntities(raw)
  return { text: decodeEntities(raw), end }
}

const NAME_PATTERN = /[A-Za-z_][A-Za-z0-9_.:-]*/uy

function nameAt(content: string, start: number): { name: string; end: number } {
  NAME_PATTERN.lastIndex = start
  const match = NAME_PATTERN.exec(content)
  if (!match) fail()
  return { name: match[0], end: NAME_PATTERN.lastIndex }
}

function localOf(name: string): string {
  const colon = name.indexOf(':')
  return colon < 0 ? name : name.slice(colon + 1)
}

function skipWhitespace(content: string, start: number): number {
  let cursor = start
  while (cursor < content.length && /\s/u.test(content[cursor] ?? '')) cursor += 1
  return cursor
}

type OpenTag = { element: XmlElement; selfClosing: boolean; end: number }

function readAttribute(element: XmlElement, name: string, value: string): void {
  checkRawEntities(value)
  const decoded = decodeEntities(value)
  if (element.local === 'br' && localOf(name) === 'type' && decoded === 'page') element.pageBreak = true
}

function parseOpenTag(content: string, start: number): OpenTag {
  const named = nameAt(content, start + 1)
  const element: XmlElement = { name: named.name, local: localOf(named.name), children: [] }
  let cursor = named.end
  for (;;) {
    const spaced = skipWhitespace(content, cursor)
    if (content.startsWith('/>', spaced)) return { element, selfClosing: true, end: spaced + 2 }
    if (content[spaced] === '>') return { element, selfClosing: false, end: spaced + 1 }
    if (spaced === cursor) fail()
    const attr = nameAt(content, spaced)
    cursor = skipWhitespace(content, attr.end)
    if (content[cursor] !== '=') fail()
    cursor = skipWhitespace(content, cursor + 1)
    const quote = content[cursor]
    if (quote !== '"' && quote !== "'") fail()
    const close = content.indexOf(quote, cursor + 1)
    if (close < 0) fail()
    readAttribute(element, attr.name, content.slice(cursor + 1, close))
    cursor = close + 1
  }
}

type ParseState = {
  stack: XmlElement[]
  root: XmlElement | undefined
  cursor: number
}

function readTextNode(content: string, state: ParseState): void {
  const text = readText(content, state.cursor)
  const top = state.stack[state.stack.length - 1]
  if (top) top.children.push(text.text)
  else if (text.text.trim().length > 0) fail()
  state.cursor = text.end
}

function readMarkupNode(content: string, state: ParseState): boolean {
  const markup = skipMarkup(content, state.cursor)
  if (markup.end === state.cursor) return false
  const top = state.stack[state.stack.length - 1]
  if (markup.text !== undefined && top) top.children.push(markup.text)
  state.cursor = markup.end
  return true
}

function readClosingTag(content: string, state: ParseState): void {
  const closing = nameAt(content, state.cursor + 2)
  const end = skipWhitespace(content, closing.end)
  if (content[end] !== '>') fail()
  const open = state.stack.pop()
  if (!open || open.name !== closing.name) fail()
  state.cursor = end + 1
}

function readOpeningTag(content: string, state: ParseState): void {
  const tag = parseOpenTag(content, state.cursor)
  const parent = state.stack[state.stack.length - 1]
  if (parent) parent.children.push(tag.element)
  else if (state.root) fail()
  else state.root = tag.element
  if (!tag.selfClosing) state.stack.push(tag.element)
  state.cursor = tag.end
}

function parseDocument(content: string): XmlElement {
  const state: ParseState = { stack: [], root: undefined, cursor: 0 }
  while (state.cursor < content.length) {
    if (content[state.cursor] !== '<') {
      readTextNode(content, state)
      continue
    }
    if (readMarkupNode(content, state)) continue
    if (content.startsWith('</', state.cursor)) {
      readClosingTag(content, state)
      continue
    }
    readOpeningTag(content, state)
  }
  const root = state.root
  if (state.stack.length > 0 || !root) fail()
  return root
}

function textContent(element: XmlElement): string {
  let result = ''
  for (const child of element.children) {
    result += typeof child === 'string' ? child : textContent(child)
  }
  return result
}

function collectParagraphs(element: XmlElement, paragraphs: string[]): void {
  if (element.local === 'p') paragraphs.push(tTexts(element))
  for (const child of element.children) {
    if (typeof child !== 'string') collectParagraphs(child, paragraphs)
  }
}

function tTexts(element: XmlElement): string {
  let result = ''
  for (const child of element.children) {
    if (typeof child === 'string') continue
    if (child.pageBreak) result += '\n'
    else if (child.local === 't') result += textContent(child)
    else result += tTexts(child)
  }
  return result
}

export function docxParagraphs(content: string): string[] {
  const root = parseDocument(content)
  const paragraphs: string[] = []
  collectParagraphs(root, paragraphs)
  return paragraphs
}
