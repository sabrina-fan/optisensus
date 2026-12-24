export type MarkupCode = 'SVML_INVALID' | 'SVML_UNSUPPORTED'

type MiniAttr = {
  value: string
  reference: boolean
}

export type MiniElement = {
  name: string
  attrs: Record<string, MiniAttr>
  children: MiniElement[]
}

export class PreviewMarkupError extends Error {
  readonly code: MarkupCode

  constructor(code: MarkupCode, message: string) {
    super(message)
    this.code = code
  }
}

export function markupFail(code: MarkupCode, message: string): never {
  throw new PreviewMarkupError(code, message)
}

const TAG_PATTERN = /<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/gu
const ATTR_PATTERN = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/gu
const MAX_SOURCE_CHARS = 1024 * 1024

function parseAttrs(raw: string): Record<string, MiniAttr> {
  const attrs: Record<string, MiniAttr> = {}
  for (const match of raw.matchAll(ATTR_PATTERN)) {
    const name = match[1]
    if (name === undefined) continue
    const refValue = match[4]
    if (refValue !== undefined) {
      attrs[name] = { value: refValue, reference: true }
      continue
    }
    attrs[name] = { value: match[2] ?? match[3] ?? '', reference: false }
  }
  return attrs
}

function openElement(stack: readonly MiniElement[], match: RegExpMatchArray): void {
  const name = match[2]
  if (name === undefined) return
  const parent = stack.at(-1)
  if (parent === undefined) return markupFail('SVML_INVALID', 'SVML 标记结构不合法')
  const element: MiniElement = { name, attrs: parseAttrs(match[3] ?? ''), children: [] }
  parent.children.push(element)
  if (match[4] !== '/') (stack as MiniElement[]).push(element)
}

function closeElement(stack: MiniElement[], name: string): void {
  if (stack.length <= 1) return markupFail('SVML_INVALID', `结束标签不匹配：</${name}>`)
  const current = stack.pop()
  if (current?.name !== name) return markupFail('SVML_INVALID', `结束标签不匹配：</${name}>`)
}

function validateRoot(root: MiniElement, stack: readonly MiniElement[], matched: number): MiniElement {
  if (matched === 0) return markupFail('SVML_INVALID', 'SVML 标记为空')
  if (stack.length !== 1) return markupFail('SVML_INVALID', 'SVML 标记未闭合')
  const rootElement = root.children[0]
  if (rootElement === undefined || root.children.length !== 1) {
    return markupFail('SVML_INVALID', 'SVML 必须只有一个根元素')
  }
  return rootElement
}

export function parseMiniXml(source: string): MiniElement {
  if (source.length > MAX_SOURCE_CHARS) return markupFail('SVML_INVALID', 'SVML 文件超过大小上限')
  const cleaned = source.replace(/<!--[\s\S]*?-->/gu, '')
  const root: MiniElement = { name: '#root', attrs: {}, children: [] }
  const stack: MiniElement[] = [root]
  let matched = 0
  for (const match of cleaned.matchAll(TAG_PATTERN)) {
    const name = match[2]
    if (name === undefined) continue
    matched += 1
    if (match[1] === '/') closeElement(stack, name)
    else openElement(stack, match)
  }
  return validateRoot(root, stack, matched)
}

export function attrText(element: MiniElement, name: string): string {
  const attr = element.attrs[name]
  if (attr === undefined) return markupFail('SVML_INVALID', `<${element.name}> 缺少属性 ${name}`)
  return attr.value
}

export function attrTextOptional(element: MiniElement, name: string): string | undefined {
  return element.attrs[name]?.value
}

export function attrRef(element: MiniElement, name: string): string {
  const attr = element.attrs[name]
  if (attr === undefined || !attr.reference) {
    return markupFail('SVML_INVALID', `<${element.name}> 需要引用属性 ${name}`)
  }
  return attr.value
}

export function attrRefOptional(element: MiniElement, name: string): string | undefined {
  const attr = element.attrs[name]
  if (attr === undefined) return undefined
  if (!attr.reference) return markupFail('SVML_INVALID', `<${element.name}> 属性 ${name} 必须是引用`)
  return attr.value
}

export function elementsNamed(parent: MiniElement, name: string): MiniElement[] {
  return parent.children.filter((child) => child.name === name)
}

export function requireSingleElement(parent: MiniElement, name: string, label: string): MiniElement {
  const found = elementsNamed(parent, name)
  if (found.length !== 1) return markupFail('SVML_INVALID', `SVML 必须且只能声明一个 ${label}`)
  const first = found[0]
  if (first === undefined) return markupFail('SVML_INVALID', `SVML 必须且只能声明一个 ${label}`)
  return first
}

export function countReferenceAttrs(element: MiniElement): number {
  let count = 0
  for (const attr of Object.values(element.attrs)) if (attr.reference) count += 1
  for (const child of element.children) count += countReferenceAttrs(child)
  return count
}

export function splitPreviewRef(ref: string): { base: string; port: string | undefined } {
  const dot = ref.indexOf('.')
  if (dot < 0) return { base: ref, port: undefined }
  return { base: ref.slice(0, dot), port: ref.slice(dot + 1) }
}
