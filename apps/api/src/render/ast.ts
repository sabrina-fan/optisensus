import { createHash } from 'node:crypto'
import { parse } from '@babel/parser'
import {
  ALLOWED_TAGS,
  ANCHOR_ATTRIBUTE_PATTERN,
  AST_LIMITS,
  BLOCKED_IDENTIFIERS,
  CONTEXTUAL_BLOCKED_IDENTIFIERS,
  DISALLOWED_NODE_TYPES,
  DRIVE_IDS,
  EXPORT_SLOTS,
  FORBIDDEN_ATTRIBUTE_PATTERN,
  FORBIDDEN_STRING_PATTERN,
  REQUIRED_EXPORTS,
  REQUIRED_IMPORT_PREFIX,
  SKIPPED_KEYS,
  type RequiredExport,
} from './ast-rules.ts'
import { isRenderError, renderFail } from './errors.ts'

export type RenderFragmentCheck = {
  fingerprint: string
  digest: string
  bytes: number
  nodes: number
  exports: readonly RequiredExport[]
}

type AstNode = {
  type: string
  [key: string]: unknown
}

type WalkContext = {
  parent: AstNode | null
  field: string
  scope: string | null
  depth: number
}

type Bucket = Record<string, number>

type WalkState = {
  tree: string[]
  names: Set<string>
  stats: Record<string, Bucket>
  nodes: number
}

function isNode(value: unknown): value is AstNode {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return typeof (value as { type?: unknown }).type === 'string'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function failAst(message: string, detail: string): never {
  return renderFail('RENDER_AST_REJECTED', message, detail)
}

function lineOf(node: AstNode): number {
  const loc = node.loc
  if (!isRecord(loc) || !isRecord(loc.start)) return 0
  const line = loc.start.line
  return typeof line === 'number' && line > 2 ? line - 2 : 1
}

function at(node: AstNode, message: string): string {
  return `第 ${lineOf(node)} 行：${message}`
}

function identifierName(node: AstNode): string | undefined {
  if (node.type !== 'Identifier' && node.type !== 'JSXIdentifier') return undefined
  return typeof node.name === 'string' ? node.name : undefined
}

function propertyPosition(node: AstNode, context: WalkContext): boolean {
  const computed = context.parent?.computed === true
  if (context.field === 'key' && !computed) return true
  if (context.field === 'property' && !computed) return true
  return node.type === 'JSXIdentifier'
}

function bucketFor(state: WalkState, scope: string): Bucket {
  const existing = state.stats[scope]
  if (existing !== undefined) return existing
  const created: Bucket = {}
  state.stats[scope] = created
  return created
}

function isDriveUse(node: AstNode, context: WalkContext): boolean {
  if (node.type !== 'Identifier') return false
  if (context.parent?.type === 'ObjectProperty') return false
  if (context.field === 'params' || context.field === 'id') return false
  return !propertyPosition(node, context)
}

function recordDriveUse(key: string, scope: string | null, state: WalkState): void {
  if (scope === null || !(DRIVE_IDS as readonly string[]).includes(key)) return
  const bucket = bucketFor(state, scope)
  bucket[key] = (bucket[key] ?? 0) + 1
}

function checkIdentifier(node: AstNode, context: WalkContext, scope: string | null, state: WalkState): void {
  const key = identifierName(node)
  if (key === undefined) return
  const property = propertyPosition(node, context)
  if (BLOCKED_IDENTIFIERS.has(key) || (!property && CONTEXTUAL_BLOCKED_IDENTIFIERS.has(key))) {
    failAst(at(node, `请移除 ${key}，只用本地帧计算。`), `BLOCKED_IDENTIFIER:${key}`)
  }
  if (scope !== null && isDriveUse(node, context)) recordDriveUse(key, scope, state)
}

function checkJsxOpening(node: AstNode): void {
  const name = node.name
  if (!isNode(name) || name.type !== 'JSXIdentifier' || typeof name.name !== 'string') {
    failAst(at(node, '请只使用普通排版元素与本地 SVG。'), 'JSX_TAG:unknown')
  }
  const tag = name.name
  if (/^[a-z]/u.test(tag) && !ALLOWED_TAGS.has(tag.toLowerCase())) {
    failAst(at(node, `标签不在白名单：${tag}`), `JSX_TAG:${tag}`)
  }
}

function templateHeadValue(expression: AstNode): string {
  if (expression.type !== 'TemplateLiteral' || !Array.isArray(expression.quasis)) return ''
  const first = expression.quasis[0]
  if (!isNode(first) || !isRecord(first.value)) return ''
  if (typeof first.value.cooked === 'string') return first.value.cooked
  return typeof first.value.raw === 'string' ? first.value.raw : ''
}

function anchorValue(node: AstNode): string {
  const value = node.value
  if (!isNode(value)) return ''
  if (value.type === 'StringLiteral') {
    return typeof value.value === 'string' ? value.value : ''
  }
  if (value.type !== 'JSXExpressionContainer' || !isNode(value.expression)) return ''
  return templateHeadValue(value.expression)
}

function checkJsxAttribute(node: AstNode): void {
  const nameNode = node.name
  if (!isNode(nameNode) || nameNode.type !== 'JSXIdentifier' || typeof nameNode.name !== 'string') {
    failAst(at(node, '请移除媒体地址、事件或 DOM 属性。'), 'JSX_ATTRIBUTE:invalid')
  }
  const name = nameNode.name
  if (FORBIDDEN_ATTRIBUTE_PATTERN.test(name)) {
    failAst(at(node, `请移除媒体地址、事件或 DOM 属性：${name}`), `JSX_ATTRIBUTE:${name}`)
  }
  if (ANCHOR_ATTRIBUTE_PATTERN.test(name) && !anchorValue(node).startsWith('#')) {
    failAst(at(node, '只允许本地 SVG 锚点。'), `JSX_HREF:${name}`)
  }
}

function literalValue(node: AstNode): string | undefined {
  if (node.type === 'StringLiteral') return typeof node.value === 'string' ? node.value : undefined
  if (node.type === 'TemplateElement') {
    if (!isRecord(node.value)) return undefined
    if (typeof node.value.cooked === 'string') return node.value.cooked
    return typeof node.value.raw === 'string' ? node.value.raw : undefined
  }
  if (node.type === 'JSXText') return typeof node.value === 'string' ? node.value : undefined
  return undefined
}

const LITERAL_NODE_TYPES = new Set(['StringLiteral', 'TemplateElement', 'JSXText'])

function isIndirectLiteral(context: WalkContext, value: string): boolean {
  return context.parent?.computed === true && context.field === 'property' && BLOCKED_IDENTIFIERS.has(value)
}

function checkLiteral(node: AstNode, context: WalkContext): boolean {
  if (!LITERAL_NODE_TYPES.has(node.type)) return false
  const value = literalValue(node)
  if (value === undefined) return node.type === 'JSXText'
  if (FORBIDDEN_STRING_PATTERN.test(value) || isIndirectLiteral(context, value)) {
    failAst(at(node, '禁止外部资源或间接调用。'), 'FORBIDDEN_STRING')
  }
  return node.type === 'JSXText' && value.trim().length === 0
}

function bindingName(node: unknown): string | undefined {
  if (!isNode(node)) return undefined
  if (node.type === 'Identifier') return typeof node.name === 'string' ? node.name : undefined
  return undefined
}

function exportNames(declaration: AstNode): (string | undefined)[] {
  if (declaration.type === 'VariableDeclaration' && Array.isArray(declaration.declarations)) {
    return declaration.declarations.map((item) => {
      if (!isNode(item)) return undefined
      return bindingName(item.id)
    })
  }
  return [bindingName(declaration.id)]
}

function handleExport(node: AstNode, scope: string | null, state: WalkState): string | null {
  if (node.type !== 'ExportNamedDeclaration') return scope
  if (node.source !== undefined && node.source !== null) {
    failAst(at(node, '请直接导出函数组件。'), 'EXPORT_INVALID')
  }
  const declaration = node.declaration
  if (!isNode(declaration)) failAst(at(node, '请直接导出函数组件。'), 'EXPORT_INVALID')
  const names = exportNames(declaration)
  for (const name of names) {
    if (name === undefined || !(REQUIRED_EXPORTS as readonly string[]).includes(name)) {
      failAst(at(node, `仅导出 Creative 和 CaptionArt：${String(name)}`), `EXPORT_NAME:${String(name)}`)
    }
    state.names.add(name)
  }
  return names.length === 1 && names[0] !== undefined ? names[0] : scope
}

function nextScope(node: AstNode, current: string | null, state: WalkState): string | null {
  if (node.type === 'ExportNamedDeclaration') return handleExport(node, current, state)
  if (node.type === 'VariableDeclarator') {
    const name = bindingName(node.id)
    if (name !== undefined && Object.hasOwn(state.stats, name)) return name
  }
  return current
}

function nodeTreeKey(node: AstNode, context: WalkContext): string {
  const key = identifierName(node)
  const property = propertyPosition(node, context)
  return key !== undefined && property ? key : ''
}

function walkChildren(
  node: AstNode,
  context: WalkContext,
  scope: string | null,
  state: WalkState,
  prefixEnd: number,
): void {
  for (const [key, value] of Object.entries(node)) {
    if (SKIPPED_KEYS.has(key)) continue
    const childContext: WalkContext = { parent: node, field: key, scope, depth: context.depth + 1 }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isNode(item)) walk(item, state, childContext, prefixEnd)
      }
    } else if (isNode(value)) {
      walk(value, state, childContext, prefixEnd)
    }
  }
}

function assertWalkBudget(depth: number, state: WalkState): void {
  if (depth > AST_LIMITS.maxDepth) {
    failAst('代码过于复杂，请精简层级。', 'COMPLEXITY:depth')
  }
  state.nodes += 1
  if (state.nodes > AST_LIMITS.maxNodes) {
    failAst('代码过于复杂，请精简层级。', 'COMPLEXITY:nodes')
  }
}

function assertImportPrefix(node: AstNode, prefixEnd: number): void {
  if (typeof node.end === 'number' && node.end > prefixEnd) {
    failAst(at(node, '请删除自行添加的 import。'), 'EXTRA_IMPORT')
  }
}

function assertAllowedNode(node: AstNode): void {
  if (DISALLOWED_NODE_TYPES.has(node.type) || node.async === true || node.generator === true) {
    failAst(at(node, `请使用纯 JSX 与帧计算，移除 ${node.type}。`), `BLOCKED_NODE:${node.type}`)
  }
}

function checkJsxNode(node: AstNode): void {
  if (node.type === 'JSXOpeningElement') checkJsxOpening(node)
  if (node.type === 'JSXAttribute') checkJsxAttribute(node)
}

function recordTree(node: AstNode, state: WalkState, context: WalkContext): void {
  const operator = typeof node.operator === 'string' ? node.operator : ''
  state.tree.push('(', node.type, operator, nodeTreeKey(node, context))
}

function walk(node: AstNode, state: WalkState, context: WalkContext, prefixEnd: number): void {
  assertWalkBudget(context.depth, state)
  if (node.type === 'ImportDeclaration') {
    assertImportPrefix(node, prefixEnd)
    return
  }
  assertAllowedNode(node)
  const scope = nextScope(node, context.scope, state)
  checkIdentifier(node, context, scope, state)
  checkJsxNode(node)
  if (checkLiteral(node, context)) return
  recordTree(node, state, context)
  walkChildren(node, context, scope, state, prefixEnd)
  state.tree.push(')')
}

function verifyExports(state: WalkState): readonly RequiredExport[] {
  for (const name of REQUIRED_EXPORTS) {
    if (!state.names.has(name)) failAst(`缺少具名导出 ${name}。`, `MISSING_EXPORT:${name}`)
    const bucket = state.stats[name] ?? {}
    if (!bucket.f && !bucket.t) failAst(`${name} 必须用传入的 f 或 t 驱动动画。`, `MISSING_DRIVER:${name}`)
    const slot = EXPORT_SLOTS[name]
    if (!bucket[slot]) failAst(`${name} 必须渲染 {${slot}}。`, `MISSING_SLOT:${slot}`)
  }
  return REQUIRED_EXPORTS
}

function parseSource(code: string): AstNode {
  try {
    const parsed = parse(code, { sourceType: 'module', plugins: ['jsx', 'typescript'] }) as unknown as {
      program?: unknown
    }
    if (!isNode(parsed.program)) failAst('TSX 片段解析失败', 'PARSE_FAILED:no-program')
    return parsed.program
  } catch (error) {
    if (isRenderError(error)) throw error
    const message = error instanceof Error ? error.message : String(error)
    return failAst('TSX 片段解析失败', `PARSE_FAILED:${message.slice(0, 120)}`)
  }
}

export function checkRenderFragment(source: string): RenderFragmentCheck {
  if (typeof source !== 'string' || source.trim().length === 0) {
    failAst('TSX 片段不能为空。', 'SOURCE_EMPTY')
  }
  const bytes = Buffer.byteLength(source, 'utf8')
  if (bytes > AST_LIMITS.maxBytes) failAst('TSX 片段超过大小上限。', 'SOURCE_TOO_LARGE')
  const code = source.replace(/\r\n?/gu, '\n')
  if (!code.startsWith(REQUIRED_IMPORT_PREFIX)) {
    failAst('必须使用 Studio 提供的导入。', 'IMPORT_PREFIX')
  }
  const program = parseSource(code)
  const state: WalkState = { tree: [], names: new Set(), stats: {}, nodes: 0 }
  walk(program, state, { parent: null, field: '', scope: null, depth: 0 }, REQUIRED_IMPORT_PREFIX.length)
  const exports = verifyExports(state)
  return {
    fingerprint: createHash('sha256').update(state.tree.join('|')).digest('hex'),
    digest: createHash('sha256').update(source).digest('hex'),
    bytes,
    nodes: state.nodes,
    exports,
  }
}
