import { attrText, parseXml } from './xml.ts'
import { fail } from './errors.ts'

export type RecipeSheet = {
  format: 'hypit.recipe@1'
  version: 1
  entries: Record<string, Record<string, string>>
}

const SAFE_DECLARATION = /^[a-z][a-z0-9-]*$/u
const SAFE_VALUE = /^[#A-Za-z0-9.%\s(),-]+$/u
const BLOCK = /([A-Za-z][\w-]*(?:\.[\w-]+)*)\s*\{([^}]*)\}/gu

function stripComments(body: string): string {
  return body.replace(/\/\*[\s\S]*?\*\//gu, ' ')
}

function parseDeclarations(body: string, name: string): Record<string, string> {
  const entries: Record<string, string> = {}
  for (const part of body.split(';')) {
    const trimmed = part.trim()
    if (trimmed.length === 0) continue
    const colon = trimmed.indexOf(':')
    if (colon <= 0) fail('SVML_INVALID', `SVS 配方 ${name} 声明不合法：${trimmed}`)
    const key = trimmed.slice(0, colon).trim()
    const value = trimmed.slice(colon + 1).trim()
    if (!SAFE_DECLARATION.test(key) || value.length === 0 || !SAFE_VALUE.test(value)) {
      fail('SVML_INVALID', `SVS 配方 ${name} 声明不合法：${trimmed}`)
    }
    entries[key] = value
  }
  return entries
}

function parseSheetBody(body: string): Record<string, Record<string, string>> {
  const entries: Record<string, Record<string, string>> = {}
  let matched = 0
  for (const match of body.matchAll(BLOCK)) {
    const name = match[1] ?? ''
    const content = match[2] ?? ''
    if (entries[name] !== undefined) fail('SVML_INVALID', `SVS 配方重复：${name}`)
    entries[name] = parseDeclarations(content, name)
    matched += 1
  }
  const leftover = body.replace(BLOCK, ' ').trim()
  if (leftover.length > 0 || matched === 0) {
    fail('SVML_INVALID', 'SVS 配方表包含无法解析的内容')
  }
  return entries
}

export function parseRecipeSheet(source: string): RecipeSheet {
  const document = parseXml(source)
  const using = document.processing.find((entry) => entry.name === 'svml')
  if (using === undefined || using.value !== 'using="@hypit/recipe@1"') {
    fail('SVML_INVALID', 'SVS 缺少 @hypit/recipe@1 头部')
  }
  if (document.root.name !== 'sheet' || document.root.children.length > 0) {
    fail('SVML_INVALID', 'SVS 根元素必须是 <sheet>')
  }
  const versionText = attrText(document.root, 'version')
  if (versionText !== '1') fail('SVML_INVALID', 'SVS <sheet> 版本必须为 1')
  const body = source.slice(source.indexOf('>', source.indexOf('<sheet')) + 1, source.lastIndexOf('</sheet>'))
  return {
    format: 'hypit.recipe@1',
    version: 1,
    entries: parseSheetBody(stripComments(body)),
  }
}

export function recipeEntry(sheet: RecipeSheet, name: string): Record<string, string> {
  const entry = sheet.entries[name]
  if (entry === undefined) fail('SVML_INVALID', `缺少 SVS 配方：${name}`)
  return entry
}
