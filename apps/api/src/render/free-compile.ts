import { parse } from '@babel/parser'
import { checkFreeFragment } from './ast-free.ts'
import { renderFail } from './errors.ts'

type AstNode = {
  type: string
  [key: string]: unknown
}

type CompileState = {
  exports: Set<string>
}

function isNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { type?: unknown }).type === 'string'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nodesOf(value: unknown): AstNode[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is AstNode => isNode(item))
}

function unsupported(node: AstNode, detail: string): never {
  return renderFail('RENDER_FAILED', '自由创作片段包含不支持的语法', `${detail}:${node.type}`)
}

function emitPattern(node: AstNode): string {
  if (node.type === 'Identifier') return String(node.name)
  if (node.type === 'ObjectPattern') {
    const parts = nodesOf(node.properties).map((prop) => {
      if (prop.type === 'RestElement') return `...${emitPattern(prop.argument as AstNode)}`
      if (prop.type !== 'ObjectProperty') return unsupported(prop, 'PATTERN')
      const key = emitPropertyKey(prop)
      return prop.shorthand === true ? key : `${key}: ${emitPattern(prop.value as AstNode)}`
    })
    return `{ ${parts.join(', ')} }`
  }
  if (node.type === 'ArrayPattern') {
    const parts = nodesOf(node.elements).map((item) => {
      if (item.type === 'RestElement') return `...${emitPattern(item.argument as AstNode)}`
      if (item.type === 'AssignmentPattern') {
        return `${emitPattern(item.left as AstNode)} = ${emitExpression(item.right as AstNode)}`
      }
      return emitPattern(item)
    })
    return `[${parts.join(', ')}]`
  }
  if (node.type === 'AssignmentPattern') {
    return `${emitPattern(node.left as AstNode)} = ${emitExpression(node.right as AstNode)}`
  }
  if (node.type === 'RestElement') return `...${emitPattern(node.argument as AstNode)}`
  return unsupported(node, 'PATTERN')
}

function emitPropertyKey(node: AstNode): string {
  const key = node.key as AstNode
  if (node.computed === true) return `[${emitExpression(key)}]`
  if (key.type === 'Identifier') return String(key.name)
  if (key.type === 'StringLiteral') return JSON.stringify(String(key.value))
  if (key.type === 'NumericLiteral') return String(key.value)
  return unsupported(key, 'KEY')
}

function emitTemplate(node: AstNode): string {
  const quasis = nodesOf(node.quasis)
  const expressions = nodesOf(node.expressions)
  let out = '`'
  for (let index = 0; index < quasis.length; index += 1) {
    const quasi = quasis[index]!
    const value = isRecord(quasi.value) ? quasi.value : {}
    const raw =
      typeof value.raw === 'string' ? value.raw : typeof value.cooked === 'string' ? value.cooked : ''
    out += raw
    const expression = expressions[index]
    if (expression !== undefined) out += `\${${emitExpression(expression)}}`
  }
  return `${out}\``
}

function emitArray(node: AstNode): string {
  const elements = Array.isArray(node.elements) ? node.elements : []
  return `[${elements
    .map((element) => {
      if (element === null || element === undefined) return ''
      if (!isNode(element)) return ''
      if (element.type === 'SpreadElement') return `...${emitExpression(element.argument as AstNode)}`
      return emitExpression(element)
    })
    .join(', ')}]`
}

function emitObject(node: AstNode): string {
  const parts = nodesOf(node.properties).map((prop) => {
    if (prop.type === 'SpreadElement') return `...${emitExpression(prop.argument as AstNode)}`
    if (prop.type !== 'ObjectProperty') return unsupported(prop, 'OBJECT')
    if (prop.kind !== undefined && prop.kind !== 'init') return unsupported(prop, 'OBJECT_KIND')
    const key = emitPropertyKey(prop)
    const value = prop.value as AstNode
    if (prop.shorthand === true) return key
    return `${key}: ${emitExpression(value)}`
  })
  return `{ ${parts.join(', ')} }`
}

function emitMember(node: AstNode): string {
  const object = emitExpression(node.object as AstNode)
  const optional = node.optional === true ? '?.' : ''
  const property = node.property as AstNode
  if (node.computed === true) {
    return `(${object})${optional}[${emitExpression(property)}]`
  }
  return `(${object})${optional || '.'}${String(property.name)}`
}

function emitCall(node: AstNode): string {
  const callee = emitExpression(node.callee as AstNode)
  const optional = node.optional === true ? '?.' : ''
  const args = nodesOf(node.arguments).map((arg) => {
    if (arg.type === 'SpreadElement') return `...${emitExpression(arg.argument as AstNode)}`
    return emitExpression(arg)
  })
  return `(${callee})${optional}(${args.join(', ')})`
}

function emitArrow(node: AstNode): string {
  const params = nodesOf(node.params).map(emitPattern)
  const body = node.body as AstNode
  if (body.type === 'BlockStatement') {
    return `((${params.join(', ')}) => ${emitBlock(body)})`
  }
  return `((${params.join(', ')}) => (${emitExpression(body)}))`
}

function emitFunction(node: AstNode): string {
  const id = isNode(node.id) ? ` ${String(node.id.name)}` : ''
  const params = nodesOf(node.params).map(emitPattern)
  return `(function${id}(${params.join(', ')}) ${emitBlock(node.body as AstNode)})`
}

function emitJsxName(node: AstNode): string {
  if (node.type === 'JSXIdentifier') {
    const name = String(node.name)
    return /^[a-z]/u.test(name) ? JSON.stringify(name) : name
  }
  if (node.type === 'JSXMemberExpression') {
    return `${emitJsxName(node.object as AstNode)}.${String((node.property as AstNode).name)}`
  }
  return unsupported(node, 'JSX_NAME')
}

function emitJsxContainerValue(value: AstNode): string {
  const expression = value.expression as AstNode
  if (expression.type === 'JSXEmptyExpression') return 'null'
  return emitExpression(expression)
}

function emitJsxAttributeValue(value: unknown): string {
  if (value === null || value === undefined) return 'true'
  if (!isNode(value)) return 'true'
  if (value.type === 'StringLiteral') return JSON.stringify(String(value.value))
  if (value.type === 'JSXExpressionContainer') return emitJsxContainerValue(value)
  return emitExpression(value)
}

function emitJsxAttribute(node: AstNode): string {
  if (node.type === 'JSXSpreadAttribute') {
    return `...${emitExpression(node.argument as AstNode)}`
  }
  if (node.type !== 'JSXAttribute') return unsupported(node, 'JSX_ATTR')
  const nameNode = node.name as AstNode
  if (nameNode.type !== 'JSXIdentifier') return unsupported(nameNode, 'JSX_ATTR_NAME')
  const rawName = String(nameNode.name)
  const name = /^[A-Za-z_$][A-Za-z0-9_$-]*$/u.test(rawName) ? rawName : JSON.stringify(rawName)
  return `${name}: ${emitJsxAttributeValue(node.value)}`
}

function emitJsxChild(node: AstNode): string[] {
  if (node.type === 'JSXText') {
    const text = String(node.value).replace(/\s+/gu, ' ').trim()
    return text.length === 0 ? [] : [JSON.stringify(text)]
  }
  if (node.type === 'JSXExpressionContainer') {
    const expression = node.expression as AstNode
    if (expression.type === 'JSXEmptyExpression') return []
    return [emitExpression(expression)]
  }
  if (node.type === 'JSXSpreadChild') {
    return [`...${emitExpression(node.expression as AstNode)}`]
  }
  return [emitExpression(node)]
}

function emitChildren(node: AstNode): string {
  const children = nodesOf(node.children).flatMap(emitJsxChild)
  return children.length === 0 ? '' : `, ${children.join(', ')}`
}

function emitJsxElement(node: AstNode): string {
  if (node.type === 'JSXFragment') {
    return `__h(__Fragment, null${emitChildren(node)})`
  }
  const opening = node.openingElement as AstNode
  const name = emitJsxName(opening.name as AstNode)
  const attributes = nodesOf(opening.attributes).map(emitJsxAttribute)
  const props = attributes.length === 0 ? 'null' : `{ ${attributes.join(', ')} }`
  return `__h(${name}, ${props}${emitChildren(node)})`
}

type ExpressionEmitter = (node: AstNode) => string
type StatementEmitter = (node: AstNode, state: CompileState | null) => string

function emitRegExpLiteral(node: AstNode): string {
  const pattern = typeof node.pattern === 'string' ? node.pattern : ''
  const flags = typeof node.flags === 'string' ? node.flags : ''
  return `/${pattern}/${flags}`
}

function emitUnaryExpression(node: AstNode): string {
  const operator = String(node.operator)
  const gap = /^[a-z]/u.test(operator) ? ' ' : ''
  return `(${operator}${gap}${emitExpression(node.argument as AstNode)})`
}

function emitUpdateExpression(node: AstNode): string {
  const operator = String(node.operator)
  const argument = emitExpression(node.argument as AstNode)
  return node.prefix === true ? `(${operator}${argument})` : `(${argument}${operator})`
}

function emitBinaryExpression(node: AstNode): string {
  const left = emitExpression(node.left as AstNode)
  const right = emitExpression(node.right as AstNode)
  return `(${left} ${String(node.operator)} ${right})`
}

function emitConditionalExpression(node: AstNode): string {
  const test = emitExpression(node.test as AstNode)
  const consequent = emitExpression(node.consequent as AstNode)
  const alternate = emitExpression(node.alternate as AstNode)
  return `(${test} ? ${consequent} : ${alternate})`
}

function emitAssignmentExpression(node: AstNode): string {
  const left = emitExpression(node.left as AstNode)
  const right = emitExpression(node.right as AstNode)
  return `(${left} ${String(node.operator)} ${right})`
}

function emitSequenceExpression(node: AstNode): string {
  return `(${nodesOf(node.expressions).map(emitExpression).join(', ')})`
}

function emitParenthesizedExpression(node: AstNode): string {
  return `(${emitExpression(node.expression as AstNode)})`
}

const EXPRESSION_EMITTERS: Record<string, ExpressionEmitter> = {
  Identifier: (node) => String(node.name),
  StringLiteral: (node) => JSON.stringify(String(node.value)),
  NumericLiteral: (node) => String(node.value),
  BooleanLiteral: (node) => String(node.value),
  NullLiteral: () => 'null',
  BigIntLiteral: (node) => `${String(node.value)}n`,
  RegExpLiteral: emitRegExpLiteral,
  TemplateLiteral: emitTemplate,
  ArrayExpression: emitArray,
  ObjectExpression: emitObject,
  MemberExpression: emitMember,
  OptionalMemberExpression: emitMember,
  CallExpression: emitCall,
  OptionalCallExpression: emitCall,
  UnaryExpression: emitUnaryExpression,
  UpdateExpression: emitUpdateExpression,
  BinaryExpression: emitBinaryExpression,
  LogicalExpression: emitBinaryExpression,
  ConditionalExpression: emitConditionalExpression,
  AssignmentExpression: emitAssignmentExpression,
  SequenceExpression: emitSequenceExpression,
  ArrowFunctionExpression: emitArrow,
  FunctionExpression: emitFunction,
  ParenthesizedExpression: emitParenthesizedExpression,
  TSAsExpression: emitParenthesizedExpression,
  TSSatisfiesExpression: emitParenthesizedExpression,
  TSNonNullExpression: emitParenthesizedExpression,
  TSTypeAssertion: emitParenthesizedExpression,
  JSXElement: emitJsxElement,
  JSXFragment: emitJsxElement,
}

function emitExpression(node: AstNode): string {
  const emitter = EXPRESSION_EMITTERS[node.type]
  if (emitter === undefined) return unsupported(node, 'EXPRESSION')
  return emitter(node)
}

function emitVariable(node: AstNode, state: CompileState): string {
  const kind = String(node.kind)
  const parts = nodesOf(node.declarations).map((item) => {
    if (item.type !== 'VariableDeclarator') return unsupported(item, 'DECLARATOR')
    if (isNode(item.id) && item.id.type === 'Identifier') state.exports.add(String(item.id.name))
    const pattern = emitPattern(item.id as AstNode)
    if (item.init === null || item.init === undefined) return pattern
    return `${pattern} = ${emitExpression(item.init as AstNode)}`
  })
  return `${kind} ${parts.join(', ')};`
}

function emitBlock(node: AstNode): string {
  const statements = nodesOf(node.body).map((statement) => emitStatement(statement, null))
  return `{\n${statements.join('\n')}\n}`
}

function emitFunctionDeclaration(node: AstNode, state: CompileState | null): string {
  const id = node.id as AstNode
  if (state !== null && id.type === 'Identifier') state.exports.add(String(id.name))
  const params = nodesOf(node.params).map(emitPattern)
  return `function ${String(id.name)}(${params.join(', ')}) ${emitBlock(node.body as AstNode)}`
}

function emitExpressionStatement(node: AstNode): string {
  const inner = node.expression as AstNode
  if (inner.type === 'StringLiteral') return `${JSON.stringify(inner.value)};`
  return `${emitExpression(inner)};`
}

function emitVariableDeclaration(node: AstNode, state: CompileState | null): string {
  if (state === null) return emitVariable(node, { exports: new Set() })
  return emitVariable(node, state)
}

function emitReturnStatement(node: AstNode): string {
  if (node.argument === null || node.argument === undefined) return 'return;'
  return `return ${emitExpression(node.argument as AstNode)};`
}

function emitIfStatement(node: AstNode, state: CompileState | null): string {
  const test = emitExpression(node.test as AstNode)
  const consequent = emitStatement(node.consequent as AstNode, state)
  if (node.alternate === null || node.alternate === undefined) {
    return `if (${test}) ${consequent}`
  }
  const alternate = emitStatement(node.alternate as AstNode, state)
  return `if (${test}) ${consequent} else ${alternate}`
}

function emitExportNamed(node: AstNode, state: CompileState | null): string {
  const declaration = node.declaration
  if (!isNode(declaration)) return unsupported(node, 'EXPORT')
  return emitStatement(declaration, state)
}

const STATEMENT_EMITTERS: Record<string, StatementEmitter> = {
  ImportDeclaration: () => '',
  EmptyStatement: () => ';',
  ExpressionStatement: emitExpressionStatement,
  VariableDeclaration: emitVariableDeclaration,
  FunctionDeclaration: emitFunctionDeclaration,
  ReturnStatement: emitReturnStatement,
  BlockStatement: (node) => emitBlock(node),
  IfStatement: emitIfStatement,
  ThrowStatement: (node) => `throw ${emitExpression(node.argument as AstNode)};`,
  ExportNamedDeclaration: emitExportNamed,
}

function emitStatement(node: AstNode, state: CompileState | null): string {
  const emitter = STATEMENT_EMITTERS[node.type]
  if (emitter === undefined) return unsupported(node, 'STATEMENT')
  return emitter(node, state)
}

function parseProgram(source: string): AstNode {
  try {
    const parsed = parse(source, {
      sourceType: 'module',
      plugins: ['jsx', 'typescript'],
    }) as unknown as { program?: unknown }
    if (!isNode(parsed.program)) return renderFail('RENDER_FAILED', 'TSX 片段解析失败', 'COMPILE:parse')
    return parsed.program
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return renderFail('RENDER_FAILED', 'TSX 片段解析失败', `COMPILE:${message.slice(0, 120)}`)
  }
}

export function compileFreeFragment(source: string): string {
  checkFreeFragment(source)
  const program = parseProgram(source)
  const state: CompileState = { exports: new Set() }
  const statements = nodesOf(program.body).map((statement) => emitStatement(statement, state))
  const marker =
    'window.__FRAGMENT_EXPORTS__ = { Creative: typeof Creative === "function" ? Creative : null, ' +
    'CaptionArt: typeof CaptionArt === "function" ? CaptionArt : null };'
  return `${statements.join('\n')}\n${marker}`
}
