import assert from 'node:assert/strict'
import * as ts from 'typescript/unstable/ast'
import { SymbolFlags, TypeFlags, type Checker, type Type } from 'typescript/unstable/sync'
import { nodes, declaration, type Route } from './api-types-routes.mts'

// 只展开可证明的 JSON 结构。循环、索引签名和未知类型都不能降级成 any。
function schema(checker: Checker, definitions: Map<string, string>) {
  const cache = new Map<number, string>()
  const pending = new Set<number>()
  function print(type: Type | undefined): string {
    assert(type)
    const cached = cache.get(type.id)
    if (cached) return cached
    assert(!pending.has(type.id), '循环 DTO')
    pending.add(type.id)
    let text = render(type)
    const name = type.isObjectType() ? type.getAliasSymbol()?.name : undefined
    if (name && /^[A-Z]\w*$/u.test(name) && !type.getAliasTypeArguments().length) {
      assert(!definitions.has(name) || definitions.get(name) === text, 'DTO 重名 ' + name)
      definitions.set(name, text)
      text = name
    }
    pending.delete(type.id)
    cache.set(type.id, text)
    return text
  }
  function render(type: Type): string {
    if (
      type.flags &
      (TypeFlags.String |
        TypeFlags.Number |
        TypeFlags.Boolean |
        TypeFlags.Null |
        TypeFlags.StringLiteral |
        TypeFlags.NumberLiteral |
        TypeFlags.BooleanLiteral)
    )
      return checker.typeToString(type)
    if (type.isUnionType()) return type.getTypes().map(print).join(' | ')
    if (type.isTypeReference() && checker.isArrayType(type)) {
      assert(!checker.isTupleType(type))
      return 'Array<' + print(checker.getTypeArguments(type)[0]) + '>'
    }
    assert(type.isObjectType() || type.isIntersectionType(), checker.typeToString(type))
    const props = checker.getPropertiesOfType(type)
    assert(props.length && !checker.getIndexInfosOfType(type).length, checker.typeToString(type))
    return (
      '{' +
      props
        .map((p) => {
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
          assert(types.length)
          return JSON.stringify(p.name) + (optional ? '?' : '') + ':' + types.map(print).join(' | ')
        })
        .join(';') +
      '}'
    )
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
