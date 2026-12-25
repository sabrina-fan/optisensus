import { parse } from '@babel/parser'
import { checkRenderFragment, type RenderFragmentCheck } from './ast.ts'
import { renderFail } from './errors.ts'

type AstNode = {
  type: string
  [key: string]: unknown
}

const EXTRA_BLOCKED_IDENTIFIERS: ReadonlySet<string> = new Set(
  (
    'fs fsPromises child_process spawn spawnSync exec execSync execFile execFileSync fork path os net http https ' +
    'tls dns module exports __dirname __filename Deno Bun Buffer process global globalThis require'
  ).split(' '),
)

const HOST_PATH_PATTERN =
  /(?:\/(?:etc|Users|home|root|var|private|proc|sys|bin|usr|opt|tmp)\b|[A-Za-z]:[\\/]|~\/|\.\.\/|\\\\)/iu
const MODULE_STRING_PATTERN = /(?:node:|child_process|fs\/promises|require\s*\(|import\s*\()/iu
const SHELL_STRING_PATTERN =
  /(?:\/bin\/(?:sh|bash|zsh|fish|csh)|(?:^|\s)(?:sh|bash|zsh)\s+-c|\bcurl\s+https?:\/\/|\bwget\s+|\bchmod\s+|\brm\s+-rf)/iu

function isNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { type?: unknown }).type === 'string'
  )
}

function isPropertyPosition(node: AstNode, parent: AstNode | undefined, field: string): boolean {
  if (node.type === 'JSXIdentifier') return true
  if (parent === undefined) return false
  const computed = parent.computed === true
  if (computed) return false
  return field === 'key' || field === 'property'
}

function checkString(value: unknown, parent: AstNode | undefined, field: string): void {
  if (typeof value !== 'string') return
  const computedKey =
    parent?.computed === true && field === 'property' && EXTRA_BLOCKED_IDENTIFIERS.has(value)
  if (
    computedKey ||
    HOST_PATH_PATTERN.test(value) ||
    MODULE_STRING_PATTERN.test(value) ||
    SHELL_STRING_PATTERN.test(value)
  ) {
    renderFail('RENDER_AST_REJECTED', '禁止访问宿主路径、外部模块或 Shell。', 'FREE_FORBIDDEN_STRING')
  }
}

const SKIP_CHILD_FIELDS = new Set(['loc', 'start', 'end', 'extra', 'comments'])

function checkIdentifierNode(node: AstNode, parent: AstNode | undefined, field: string): void {
  if (node.type !== 'Identifier' && node.type !== 'JSXIdentifier') return
  const name = typeof node.name === 'string' ? node.name : ''
  if (!EXTRA_BLOCKED_IDENTIFIERS.has(name)) return
  if (isPropertyPosition(node, parent, field)) return
  renderFail('RENDER_AST_REJECTED', `请移除 ${name}，只允许纯片段计算。`, `FREE_BLOCKED_IDENTIFIER:${name}`)
}

function checkLiteralNode(node: AstNode, parent: AstNode | undefined, field: string): void {
  if (node.type === 'StringLiteral' || node.type === 'JSXText') {
    checkString(node.value, parent, field)
    return
  }
  if (node.type === 'TemplateElement' && isNode(node.value)) {
    checkString(node.value.cooked ?? node.value.raw, parent, field)
  }
}

function checkChildren(value: unknown, parent: AstNode, field: string): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isNode(item)) checkNode(item, parent, field)
    }
    return
  }
  if (isNode(value)) checkNode(value, parent, field)
}

function checkNode(node: AstNode, parent: AstNode | undefined, field: string): void {
  checkIdentifierNode(node, parent, field)
  checkLiteralNode(node, parent, field)
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_CHILD_FIELDS.has(key)) continue
    checkChildren(value, node, key)
  }
}

export function checkFreeFragment(source: string): RenderFragmentCheck {
  const check = checkRenderFragment(source)
  let program: AstNode
  try {
    const parsed = parse(source, { sourceType: 'module', plugins: ['jsx', 'typescript'] })
    program = parsed.program as unknown as AstNode
  } catch {
    renderFail('RENDER_AST_REJECTED', 'TSX 片段解析失败。', 'FREE_PARSE_FAILED')
  }
  checkNode(program, undefined, '')
  return check
}
