import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as ts from 'typescript/unstable/ast'
import { ElementFlags, SymbolFlags, TypeFlags, type Checker, type Type } from 'typescript/unstable/sync'
import { nodes, declaration, type Route } from './api-types-routes.mts'

const jsonScalarFlags =
  TypeFlags.String |
  TypeFlags.Number |
  TypeFlags.Boolean |
  TypeFlags.Null |
  TypeFlags.StringLiteral |
  TypeFlags.NumberLiteral |
  TypeFlags.BooleanLiteral

// 只展开可证明的 JSON 结构。循环、索引签名和未知类型都不能降级成 any。
function alias(type: Type, text: string, definitions: Map<string, string>, portable: boolean) {
  if (!type.isObjectType() || !text.startsWith('{')) return text
  const base = type.getAliasSymbol()?.name
  if (!portable && (!base || !/^[A-Z]\w*$/u.test(base) || type.getAliasTypeArguments().length)) return text
  const name = portable ? 'Dto_' + createHash('sha256').update(text).digest('hex').slice(0, 16) : base
  assert(name)
  assert(!definitions.has(name) || definitions.get(name) === text, 'DTO 重名 ' + name)
  definitions.set(name, text)
  return name
}

function field(checker: Checker, p: import('typescript/unstable/sync').Symbol, print: (t: Type) => string) {
  const optional = p.flags & SymbolFlags.Optional
  const decl = p.valueDeclaration?.resolve()
  const literal =
    decl && ts.isPropertyAssignment(decl) && ts.isStringLiteral(decl.initializer)
      ? decl.initializer
      : undefined
  const value = literal ? checker.getTypeAtLocation(literal) : checker.getTypeOfSymbol(p)
  assert(value, p.name)
  const types =
    optional && value.isUnionType()
      ? value.getTypes().filter((t) => !(t.flags & TypeFlags.Undefined))
      : [value]
  assert(types.length, p.name)
  return JSON.stringify(p.name) + (optional ? '?' : '') + ':' + types.map(print).join(' | ')
}

function tuple(checker: Checker, type: Type, print: (t: Type) => string) {
  assert(type.isTypeReference())
  const target = type.getTarget()
  assert(
    target.isTupleType() && target.elementFlags.every((f) => f === ElementFlags.Required),
    '非固定长度元组',
  )
  return (
    (target.readonly ? 'readonly ' : '') + '[' + checker.getTypeArguments(type).map(print).join(',') + ']'
  )
}

function record(checker: Checker, type: Type, print: (t: Type) => string) {
  const props = checker.getPropertiesOfType(type)
  const indices = checker.getIndexInfosOfType(type)
  assert(props.length || indices.length, checker.typeToString(type))
  const rows = props.map((p) => {
    try {
      return field(checker, p, print)
    } catch (e) {
      if (e instanceof Error) throw new Error(p.name + '.' + e.message)
      throw e
    }
  })
  for (const index of indices) {
    const value = index.valueType.flags & TypeFlags.Never ? 'never' : print(index.valueType)
    rows.push((index.isReadonly ? 'readonly ' : '') + '[key:' + print(index.keyType) + ']:' + value)
  }
  return '{' + rows.join(';') + '}'
}

function portableType(checker: Checker, type: Type, print: (t: Type) => string) {
  if (type.flags & (TypeFlags.Undefined | TypeFlags.Void)) return checker.typeToString(type)
  if (checker.isTupleType(type)) return tuple(checker, type, print)
  const symbol = type.getSymbol()
  if (symbol && symbol.flags & SymbolFlags.Class) throw new Error('类实例 ' + symbol.name)
  if (symbol?.name === 'ReadonlyArray' && type.isTypeReference()) {
    const element = checker.getTypeArguments(type)[0]
    assert(element)
    return 'ReadonlyArray<' + print(element) + '>'
  }
  return undefined
}

// 仅当数组元素与字符串索引都确实回指同一联合类型时，保留递归 JSON。
function recursiveJson(checker: Checker, type: Type, definitions: Map<string, string>) {
  if (!type.isUnionType()) return undefined
  const alias = type.getAliasSymbol()?.name
  if (!alias?.match(/Json(?:Value|Object)?$/u)) return undefined
  const branches = type.getTypes()
  if (
    !branches.some(
      (t) => t.isTypeReference() && checker.isArrayType(t) && checker.getTypeArguments(t)[0]?.id === type.id,
    )
  )
    return undefined
  const name =
    'Dto_' +
    createHash('sha256')
      .update(alias + 'Json')
      .digest('hex')
      .slice(0, 16)
  const items = branches.map((t) => recursiveBranch(checker, t, type, name))
  if (items.some((item): item is undefined => item === undefined)) return undefined
  const text = items
    .filter((t): t is string => t !== undefined && !['null', 'boolean', 'number', 'string'].includes(t))
    .join(' | ')
  assert(!definitions.has(name) || definitions.get(name) === text, '递归类型同名 ' + name)
  definitions.set(name, text)
  return name
}

function jsonScalar(checker: Checker, item: Type) {
  if (!(item.flags & jsonScalarFlags)) return undefined
  const scalar = checker.typeToString(item)
  return scalar === 'undefined' ? 'never' : scalar
}

function jsonContainer(checker: Checker, item: Type, root: Type, name: string) {
  if (
    item.isTypeReference() &&
    checker.isArrayType(item) &&
    checker.getTypeArguments(item)[0]?.id === root.id
  )
    return 'Array<' + name + '>'
  const indexes = checker.getIndexInfosOfType(item)
  const index = indexes[0]
  if (
    indexes.length === 1 &&
    index &&
    index.valueType.id === root.id &&
    !checker.getPropertiesOfType(item).length
  )
    return '{[key:' + checker.typeToString(index.keyType) + ']:' + name + '}'
  return undefined
}

function recursiveBranch(checker: Checker, item: Type, root: Type, name: string) {
  return jsonScalar(checker, item) ?? jsonContainer(checker, item, root, name)
}

export function schema(checker: Checker, definitions: Map<string, string>, portable = false) {
  const cache = new Map<number, string>()
  const failed = new Map<number, Error>()
  const pending = new Set<number>()
  function print(type: Type | undefined): string {
    assert(type, '缺少类型')
    const cached = cache.get(type.id)
    if (cached) return cached
    const error = failed.get(type.id)
    if (error) throw error
    assert(!pending.has(type.id), '循环 DTO')
    pending.add(type.id)
    try {
      const text = alias(type, render(type), definitions, portable)
      cache.set(type.id, text)
      return text
    } catch (cause) {
      if (cause instanceof Error) failed.set(type.id, cause)
      throw cause
    } finally {
      pending.delete(type.id)
    }
  }
  function render(type: Type): string {
    if (type.flags & jsonScalarFlags) return checker.typeToString(type)
    if (type.isUnionType())
      return (
        (portable ? recursiveJson(checker, type, definitions) : undefined) ??
        type.getTypes().map(print).join(' | ')
      )
    if (portable) {
      const special = portableType(checker, type, print)
      if (special) return special
    }
    if (type.isTypeReference() && checker.isArrayType(type)) {
      assert(!checker.isTupleType(type))
      return 'Array<' + print(checker.getTypeArguments(type)[0]) + '>'
    }
    assert(type.isObjectType() || type.isIntersectionType(), checker.typeToString(type))
    return record(checker, type, print)
  }
  return print
}

function service(checker: Checker, node: ts.Node) {
  const calls = nodes(node, ts.isCallExpression).filter((c) =>
    /^this\.\w+\.\w+$/u.test(c.expression.getText()),
  )
  assert(calls.length === 1 && calls[0], node.getText())
  const method = declaration(checker, calls[0].expression)
  assert(ts.isMethodDeclaration(method))
  return method
}

function parsed(checker: Checker, method: ts.MethodDeclaration) {
  const input = nodes(method, ts.isVariableDeclaration).find((v) => v.name.getText() === 'input')
  assert(
    input?.initializer && /parse\w+Body\(body\)/u.test(input.initializer.getText()),
    method.name.getText(),
  )
  return checker.getTypeAtLocation(input.name)
}

// 设置接口将单字段对象解析为标量。键来自 exactRecord 白名单，值来自守卫的解析结果。
function settings(checker: Checker, method: ts.MethodDeclaration, print: ReturnType<typeof schema>) {
  const call = nodes(method, ts.isCallExpression).find(
    (c) => c.expression.getText() === 'this.applySettingsUpdate',
  )
  assert(call)
  const update = declaration(checker, call.expression)
  const name = nodes(update, ts.isVariableDeclaration).find((v) =>
    v.initializer?.getText().includes('parseWorkspaceSettingsBody('),
  )
  assert(name)
  const parser = nodes(name, ts.isCallExpression).find(
    (c) => c.expression.getText() === 'parseWorkspaceSettingsBody',
  )
  assert(parser)
  const keys = nodes(declaration(checker, parser.expression), ts.isCallExpression).find(
    (c) => c.expression.getText() === 'exactRecord',
  )?.arguments[1]
  assert(keys && ts.isArrayLiteralExpression(keys) && keys.elements.length === 1)
  return '{' + keys.elements[0]?.getText() + ':' + print(checker.getTypeAtLocation(name.name)) + '}'
}

export function contract(checker: Checker, route: Route, definitions: Map<string, string>) {
  const method = service(checker, route.node)
  const print = schema(checker, definitions)
  const bodies = nodes(method, ts.isPropertyAssignment).filter(
    (p) => p.name.getText() === 'body' && ts.isObjectLiteralExpression(p.initializer),
  )
  const body = bodies[0]?.initializer
  assert(body && bodies.length === 1, route.handler)
  const response = print(checker.getTypeAtLocation(body))
  if (route.route.startsWith('GET ')) return '{response:' + response + '}'
  const request =
    route.handler === 'AdminConsoleController.updateSettings'
      ? settings(checker, method, print)
      : print(parsed(checker, method))
  return '{request:' + request + ';response:' + response + '}'
}
